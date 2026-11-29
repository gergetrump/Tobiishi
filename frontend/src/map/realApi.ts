/* MapApi over the existing backend routes. Not exercised against a live backend yet (see docs/map-contract.md). */
import { api, ApiError } from "../api/client";
import { uploadGroupMaterial } from "../api/groupMaterials";
import { fetchCommunityManifest } from "./community";
import type { MapInput } from "./contract";
import { NotImplementedInBackend, OwnerControlsUnavailable, PublicGroupsUnavailable, type GenerationJob, type MapApi, type PublicGroup, type MapProfile, type MaterialSummary, type StudyGroup } from "./api";
import type { Topic } from "../features/groups/GroupConfiguration";
import {
  buildMapInput, cleanReading, toMaterialSummary, toStudyGroup, withReading,
  type BackendConfiguration, type BackendGroup, type BackendMaterial, type BackendMember, type GroupSnapshot,
} from "./mapping";

export interface RealMapApiDeps {
  /** Authenticated request helper; defaults to `api()` from src/api/client.ts (Amplify session tokens). */
  request?: typeof api;
  /** Cognito subject of the signed-in user; defaults to `GET /api/me`. The app can pass the claim it already has. */
  getSubject?: () => Promise<string>;
  /** Called when part of the map could not be loaded (a group or a member's progress); defaults to `console.warn`. */
  onWarning?: (message: string, error: unknown) => void;
}

/** At most this many map-loading requests at once. The API behind it is throttled (a few requests per second), so keep this low. */
const MAX_PARALLEL_READS = 3;

/** Wraps `request` so that no more than `limit` calls run at the same time; the rest wait in order. */
export function limitConcurrency(request: typeof api, limit: number): typeof api {
  let running = 0;
  const waiting: (() => void)[] = [];
  const release = () => { running--; waiting.shift()?.(); };
  return (async (...args: Parameters<typeof api>) => {
    if (running >= limit) await new Promise<void>(resolve => waiting.push(resolve));
    running++;
    try { return await request(...args); } finally { release(); }
  }) as typeof api;
}

type BackendPublicGroup = { id: string; name: string; description: string | null; member_count: number; joined: boolean };
type MemberPage = { members: BackendMember[]; next_cursor: string | null };
type ProfileResponse = { revision: number; document: Record<string, unknown> };

const profilePath = "/me/documents/profile";

function profileFrom(response: ProfileResponse): MapProfile {
  const field = (value: unknown) => typeof value === "string" ? value : "";
  return {
    revision: response.revision,
    displayName: field(response.document.displayName),
    picture: field(response.document.picture),
    document: response.document,
  };
}

export function createRealMapApi(deps: RealMapApiDeps = {}): MapApi {
  const request = deps.request ?? api;
  const read = limitConcurrency(request, MAX_PARALLEL_READS);
  const warn = deps.onWarning ?? ((message: string, error: unknown) => console.warn(message, error));
  let subject: Promise<string> | undefined;
  const listeners = new Set<(input: MapInput) => void>();

  function currentUserId() {
    subject ??= (deps.getSubject ?? (() => request<{ sub: string }>("/me").then(me => me.sub)))()
      .catch(error => { subject = undefined; throw error; });
    return subject;
  }

  async function allMembers(groupId: string) {
    const members: BackendMember[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor ? `?after=${encodeURIComponent(cursor)}` : "";
      const page: MemberPage = await read<MemberPage>(`/groups/${groupId}/members${query}`);
      members.push(...page.members);
      cursor = page.next_cursor;
    } while (cursor);
    return members;
  }

  async function snapshot(group: BackendGroup): Promise<GroupSnapshot> {
    const [configuration, members] = await Promise.all([
      read<BackendConfiguration>(`/groups/${group.id}/configuration`),
      // Without the member list the island still shows, just without people.
      allMembers(group.id).catch(error => { warn(`Could not load the members of group ${group.id}.`, error); return []; }),
    ]);
    // One request per member: the backend has no batched progress endpoint. A member who left in the meantime (404)
    // or a failed call counts as no completions.
    // The same response carries `reading` (percent per topic); an older backend omits it.
    const progress = await Promise.all(members.map(member =>
      read<{ completed_topic_ids: string[]; reading?: unknown }>(`/groups/${group.id}/members/${member.id}/progress`)
        .then(result => [member.id, result.completed_topic_ids, cleanReading(result.reading)] as const)
        .catch(error => { warn(`Could not load the progress of member ${member.id}.`, error); return [member.id, [] as string[], {} as Record<string, number>] as const; })));
    return {
      group, configuration, members,
      completedByMember: Object.fromEntries(progress.map(([id, completed]) => [id, completed])),
      readingByMember: Object.fromEntries(progress.map(([id, , reading]) => [id, reading])),
    };
  }

  async function fetchMap(): Promise<MapInput> {
    const [me, groups] = await Promise.all([currentUserId(), request<BackendGroup[]>("/groups")]);
    // A group that fails to load is left out (with a warning) instead of taking the whole map down; if every group
    // fails the load fails, so the user sees the error and can retry rather than an empty map.
    const results = await Promise.allSettled(groups.map(snapshot));
    const snapshots: GroupSnapshot[] = [];
    results.forEach((result, index) => {
      if (result.status === "fulfilled") snapshots.push(result.value);
      else warn(`Could not load study group ${groups[index].id}.`, result.reason);
    });
    if (groups.length > 0 && snapshots.length === 0) {
      const first = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
      throw first?.reason instanceof Error ? first.reason : new Error("Could not load your study groups.");
    }
    return buildMapInput(snapshots, me);
  }

  // Loads run in parallel (a first load, two uploads, a completion). The one that started last is the newest, so an
  // older load that resolves after a newer one is stale: it never replaces the newer snapshot.
  let started = 0;
  let applied = 0;
  let latest: MapInput | undefined;
  /** The reading route answered 404/405/501 (an older backend): no further requests this session. */
  let readingUnavailable = false;

  async function load(): Promise<{ input: MapInput; fresh: boolean }> {
    const sequence = ++started;
    const input = await fetchMap();
    if (sequence < applied && latest) return { input: latest, fresh: false };
    applied = sequence;
    latest = input;
    return { input, fresh: true };
  }

  /** The public list is requested by the map's Discover mode and the Discover page: share one in-flight or recent
   * result for a short while. A failure is dropped at once, so "Try again" asks the server again. */
  let publicGroups: { at: number; result: Promise<PublicGroup[]> } | undefined;
  const publicGroupsTtlMs = 30_000;

  const loadMap = () => load().then(result => result.input);

  /** Reload and notify after a change; failures here never fail the change itself. */
  function changed() {
    publicGroups = undefined; // a join, leave or create changes the public list's counts and flags
    if (!listeners.size) return;
    load().then(({ input, fresh }) => { if (fresh) listeners.forEach(listener => listener(input)); }).catch(() => undefined);
  }

  /** Owner-only write. 404, 405 and 501 mean the route is missing on an older backend; 403 means the user is no owner. */
  async function ownerRequest(path: string, method: string, body?: unknown) {
    try {
      await request(path, method, body);
    } catch (error) {
      if (error instanceof ApiError && [404, 405, 501].includes(error.status)) throw new OwnerControlsUnavailable();
      if (error instanceof ApiError && error.status === 403) throw new Error("Only the owner of this study group can do this.");
      throw error;
    }
  }

  return {
    mode: "real",
    currentUserId,
    loadMap,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    async listMaterials(islandId): Promise<MaterialSummary[]> {
      return (await request<BackendMaterial[]>(`/groups/${islandId}/materials`)).map(toMaterialSummary);
    },

    async uploadMaterial(islandId, file, onProgress, options = {}) {
      const kind = options.kind ?? "lecture";
      const id = await uploadGroupMaterial(islandId, file, kind, options.requestId ?? crypto.randomUUID(),
        progress => onProgress?.(progress), request);
      // The completion route returns only the ID; read the explorer row for status and permissions.
      const row = (await request<BackendMaterial[]>(`/groups/${islandId}/materials`)).find(material => material.id === id);
      changed();
      return row ? toMaterialSummary(row) : { id, filename: file.name, kind, status: "queued", canDelete: true };
    },

    async requestGeneration(): Promise<GenerationJob> {
      throw new NotImplementedInBackend("Topic generation", "POST /api/groups/{group_id}/topics/{topic_id}/generate");
    },

    async getGenerationJob(): Promise<GenerationJob> {
      throw new NotImplementedInBackend("Topic generation", "GET /api/groups/{group_id}/generation-jobs/{job_id}");
    },

    async getTopicLesson(islandId, topicId) {
      const configuration = await request<{ name: string; topics: Topic[] }>(`/groups/${islandId}/configuration`);
      const topic = configuration.topics.find(item => item.id === topicId);
      if (!topic?.lesson) throw new Error("This topic has no lesson yet.");
      return { groupName: configuration.name, topic };
    },

    async markComplete(islandId, topicId) {
      await request(`/groups/${islandId}/topics/${topicId}/completion`, "PUT");
      changed();
    },

    async setReadingProgress(islandId, topicId, percent, options = {}) {
      const value = Math.max(0, Math.min(100, Math.round(percent)));
      if (!Number.isFinite(value) || value <= 0) return;
      // The map reflects it at once; the server answer only matters for the next reload.
      const me = await currentUserId().catch(() => undefined);
      if (me && latest) {
        const next = withReading(latest, me, islandId, topicId, value);
        if (next !== latest) { latest = next; listeners.forEach(listener => listener(next)); }
      }
      if (readingUnavailable) return;
      try {
        await request(`/groups/${islandId}/topics/${topicId}/reading`, "PUT", { percent: value }, "access", undefined, { keepalive: options.keepalive });
      } catch (error) {
        // An older backend has no such route: stop asking and show nothing. Anything else (429/503, network) is the caller's to retry.
        if (error instanceof ApiError && [404, 405, 501].includes(error.status)) { readingUnavailable = true; return; }
        throw error;
      }
    },

    async getProfile() {
      return profileFrom(await request<ProfileResponse>(profilePath));
    },

    async putProfile(profile) {
      const document = { ...profile.document, displayName: profile.displayName.trim(), picture: profile.picture };
      return profileFrom(await request<ProfileResponse>(profilePath, "PUT", { revision: profile.revision, document }));
    },

    async listGroups(): Promise<StudyGroup[]> {
      return (await request<BackendGroup[]>("/groups")).map(toStudyGroup);
    },

    async createGroup(name) {
      const group = toStudyGroup(await request<BackendGroup>("/groups", "POST", { name: name.trim() }));
      changed();
      return group;
    },

    listPublicGroups(): Promise<PublicGroup[]> {
      if (publicGroups && Date.now() - publicGroups.at < publicGroupsTtlMs) return publicGroups.result;
      const result = (async (): Promise<PublicGroup[]> => {
        try {
          const rows = await request<BackendPublicGroup[]>("/groups/public");
          return rows.map(row => ({
            id: row.id, name: row.name, description: row.description?.trim() || null,
            memberCount: row.member_count, joined: row.joined,
          }));
        } catch (error) {
          if (error instanceof ApiError && (error.status === 404 || error.status === 501)) throw new PublicGroupsUnavailable();
          throw error;
        }
      })();
      const entry = { at: Date.now(), result };
      publicGroups = entry;
      result.catch(() => { if (publicGroups === entry) publicGroups = undefined; });
      return result;
    },

    async joinPublicGroup(groupId) {
      await request(`/groups/${encodeURIComponent(groupId)}/join`, "POST");
      changed();
    },

    async leaveGroup(groupId) {
      try {
        await request(`/groups/${encodeURIComponent(groupId)}/leave`, "POST");
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) throw new Error("Owners can't leave their study group.");
        if (error instanceof ApiError && error.status === 404) throw new Error("You are not a member of this study group.");
        throw error;
      }
      changed();
    },

    async deleteGroup(groupId) {
      await ownerRequest(`/groups/${encodeURIComponent(groupId)}`, "DELETE");
      changed();
    },

    async setGroupOpen(groupId, open) {
      await ownerRequest(`/groups/${encodeURIComponent(groupId)}/open`, "PUT", { open });
    },

    listCommunityDashboards: () => fetchCommunityManifest(),

    async acceptInvite(token) {
      // This route verifies the invited email, so it takes the Cognito ID token (as in Groups.tsx).
      const group = toStudyGroup(await request<BackendGroup>("/invites/accept", "POST", { token: token.trim() }, "id"));
      changed();
      return group;
    },
  };
}
