/* MapApi over the existing backend routes. Not exercised against a live backend yet (see docs/map-contract.md). */
import { api } from "../api/client";
import { uploadGroupMaterial } from "../api/groupMaterials";
import type { MapInput } from "./contract";
import { NotImplementedInBackend, type GenerationJob, type MapApi, type MapProfile, type MaterialSummary, type StudyGroup } from "./api";
import {
  buildMapInput, toMaterialSummary, toStudyGroup,
  type BackendConfiguration, type BackendGroup, type BackendMaterial, type BackendMember, type GroupSnapshot,
} from "./mapping";

export interface RealMapApiDeps {
  /** Authenticated request helper; defaults to `api()` from src/api/client.ts (Amplify session tokens). */
  request?: typeof api;
  /** Cognito subject of the signed-in user; defaults to `GET /api/me`. The app can pass the claim it already has. */
  getSubject?: () => Promise<string>;
}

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
      const page: MemberPage = await request<MemberPage>(`/groups/${groupId}/members${query}`);
      members.push(...page.members);
      cursor = page.next_cursor;
    } while (cursor);
    return members;
  }

  async function snapshot(group: BackendGroup): Promise<GroupSnapshot> {
    const [configuration, members, lectureMaterialCount] = await Promise.all([
      request<BackendConfiguration>(`/groups/${group.id}/configuration`),
      allMembers(group.id),
      // Only feeds the "known" placeholder status; a failure must not hide the island.
      request<BackendMaterial[]>(`/groups/${group.id}/materials`)
        .then(materials => materials.filter(material => material.kind === "lecture").length)
        .catch(() => 0),
    ]);
    // One request per member: the backend has no batched progress endpoint.
    const progress = await Promise.all(members.map(member =>
      request<{ completed_topic_ids: string[] }>(`/groups/${group.id}/members/${member.id}/progress`)
        .then(result => [member.id, result.completed_topic_ids] as const)));
    return { group, configuration, members, completedByMember: Object.fromEntries(progress), lectureMaterialCount };
  }

  async function fetchMap(): Promise<MapInput> {
    const [me, groups] = await Promise.all([currentUserId(), request<BackendGroup[]>("/groups")]);
    return buildMapInput(await Promise.all(groups.map(snapshot)), me);
  }

  // Loads run in parallel (a first load, two uploads, a completion). The one that started last is the newest, so an
  // older load that resolves after a newer one is stale: it never replaces the newer snapshot.
  let started = 0;
  let applied = 0;
  let latest: MapInput | undefined;

  async function load(): Promise<{ input: MapInput; fresh: boolean }> {
    const sequence = ++started;
    const input = await fetchMap();
    if (sequence < applied && latest) return { input: latest, fresh: false };
    applied = sequence;
    latest = input;
    return { input, fresh: true };
  }

  const loadMap = () => load().then(result => result.input);

  /** Reload and notify after a change; failures here never fail the change itself. */
  function changed() {
    if (!listeners.size) return;
    load().then(({ input, fresh }) => { if (fresh) listeners.forEach(listener => listener(input)); }).catch(() => undefined);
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

    async markComplete(islandId, topicId) {
      await request(`/groups/${islandId}/topics/${topicId}/completion`, "PUT");
      changed();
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

    async acceptInvite(token) {
      // This route verifies the invited email, so it takes the Cognito ID token (as in Groups.tsx).
      const group = toStudyGroup(await request<BackendGroup>("/invites/accept", "POST", { token: token.trim() }, "id"));
      changed();
      return group;
    },
  };
}
