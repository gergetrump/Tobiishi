/* Pure translation from backend responses to the map contract. No I/O here, so it can be checked in isolation. */
import type { LevelStatus, MapInput, MapIsland, MapMember, MapTopic } from "./contract";
import type { MaterialSummary, StudyGroup } from "./api";

/* Backend response shapes (backend/app/routes/groups.py, materials.py). */
/** `open_join`: the group is listed in Discover for everyone. Absent on an older backend (counts as closed). */
export type BackendGroup = { id: string; name: string; owner_sub: string; open_join?: boolean };
/** `lesson` is the seeded or generated lesson object; it is null or absent while the topic has none. */
export type BackendTopic = { id: string; name: string; lesson?: unknown };
export type BackendConfiguration = { name: string; description: string; topics: BackendTopic[]; revision: number };
export type BackendMember = {
  id: string;
  display_name: string | null;
  picture: string | null;
  is_owner: boolean;
  last_topic_id?: string | null;
};
export type BackendMaterial = {
  id: string; filename: string; kind: MaterialSummary["kind"]; status: string; can_delete: boolean; created_at?: string;
};

/** Everything loaded for one group, as fetched by the real client. */
export interface GroupSnapshot {
  group: BackendGroup;
  configuration: BackendConfiguration;
  members: BackendMember[];
  /** Completed topic IDs per member ID (from `/members/{sub}/progress`). A missing entry counts as none. */
  completedByMember: Record<string, string[]>;
  /** Reading percent per topic ID per member ID (`reading` of the same response). Missing on an older backend: none. */
  readingByMember?: Record<string, Record<string, number>>;
}

/** The `reading` object of a progress response as clean `{ topicId: 1..100 }`; anything else is dropped. */
export function cleanReading(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [topicId, percent] of Object.entries(value)) {
    if (typeof percent !== "number" || !Number.isFinite(percent)) continue;
    const rounded = Math.min(100, Math.round(percent));
    if (rounded > 0) out[topicId] = rounded;
  }
  return out;
}

/** The engine's progress object for a chapter that is partly read (0..100). Reading only: no questions are counted. */
export function readingProgress(percent: number): NonNullable<MapTopic["progress"]> {
  return { reading: Math.max(0, Math.min(100, percent)) / 100, answered: 0, total: 0, firstTry: 0, done: false };
}

/** Reading percent of a topic for the map: 100 when completed, else the stored percent (0 when untouched). */
export function chapterPercent(topic: MapTopic, member: Pick<MapMember, "reading"> | undefined): number {
  if (topic.status === "done") return 100;
  return member?.reading?.[topic.id] ?? 0;
}

/**
 * Applies a new reading percent of the current user to a loaded map without a reload (the server keeps the maximum,
 * so does this). Returns the same object when nothing changes.
 */
export function withReading(input: MapInput, userId: string, islandId: string, topicId: string, percent: number): MapInput {
  const value = Math.min(100, Math.round(percent));
  const member = input.members.find(item => item.islandId === islandId && item.id === userId);
  if (!member || value <= (member.reading?.[topicId] ?? 0)) return input;
  return {
    ...input,
    members: input.members.map(item => item === member ? { ...item, reading: { ...item.reading, [topicId]: value } } : item),
    islands: input.islands.map(island => island.id !== islandId ? island : {
      ...island,
      topics: island.topics.map(topic => topic.id === topicId && topic.status === "generated"
        ? { ...topic, progress: readingProgress(value) } : topic),
    }),
  };
}

export const fallbackMemberName = "Study group member";

export function toStudyGroup(group: BackendGroup): StudyGroup {
  return { id: group.id, name: group.name, ownerId: group.owner_sub, openJoin: group.open_join === true };
}

export function toMaterialSummary(material: BackendMaterial): MaterialSummary {
  return { id: material.id, filename: material.filename, kind: material.kind, status: material.status, canDelete: material.can_delete };
}

/** Only JPEG data URLs are shown, matching the backend filter and the existing avatar components. */
export function avatarUrl(picture: string | null | undefined): string | undefined {
  return picture?.startsWith("data:image/jpeg;base64,") ? picture : undefined;
}

/**
 * Status of a topic as the backend reports it:
 * - `done`: the current user completed the topic.
 * - `generated`: the configuration topic has a lesson (`lesson` is neither absent nor null).
 * - `fogged`: everything else. The backend has no "known" state, so the real client never produces one.
 */
export function deriveTopicStatus(topic: BackendTopic, completedByMe: ReadonlySet<string>): LevelStatus {
  if (completedByMe.has(topic.id)) return "done";
  return topic.lesson != null ? "generated" : "fogged";
}

export function toMapIsland(snapshot: GroupSnapshot, currentUserId: string): MapIsland {
  const completedByMe = new Set(snapshot.completedByMember[currentUserId] ?? []);
  const myReading = snapshot.readingByMember?.[currentUserId] ?? {};
  const topics: MapTopic[] = snapshot.configuration.topics.map(topic => {
    const status = deriveTopicStatus(topic, completedByMe);
    const percent = myReading[topic.id] ?? 0;
    return {
      id: topic.id,
      title: topic.name,
      // The backend has no exercise levels yet; every configured topic is a lecture topic.
      kind: "topic",
      status,
      // A done chapter has no partial state; a chapter that is not generated cannot be read.
      ...(status === "generated" && percent > 0 ? { progress: readingProgress(percent) } : {}),
    };
  });
  return { id: snapshot.group.id, title: snapshot.configuration.name || snapshot.group.name, topics };
}

export function toMapMember(islandId: string, member: BackendMember, topicIds: ReadonlySet<string>,
  completedTopicIds: readonly string[], reading: Readonly<Record<string, number>> = {}): MapMember {
  const topicId = member.last_topic_id && topicIds.has(member.last_topic_id) ? member.last_topic_id : null;
  const known = Object.entries(reading).filter(([id]) => topicIds.has(id));
  return {
    ...(known.length ? { reading: Object.fromEntries(known) } : {}),
    id: member.id,
    name: member.display_name?.trim() || fallbackMemberName,
    avatarUrl: avatarUrl(member.picture),
    islandId,
    topicId,
    completedTopicIds: completedTopicIds.filter(id => topicIds.has(id)),
  };
}

/** Islands keep the backend's group order (by name, then ID). A member of several groups appears once per island. */
export function buildMapInput(snapshots: readonly GroupSnapshot[], currentUserId: string,
  options: Pick<MapInput, "selectedIslandId" | "interactive" | "seed"> = {}): MapInput {
  const islands = snapshots.map(snapshot => toMapIsland(snapshot, currentUserId));
  const members = snapshots.flatMap(snapshot => {
    const topicIds = new Set(snapshot.configuration.topics.map(topic => topic.id));
    return snapshot.members.map(member =>
      toMapMember(snapshot.group.id, member, topicIds, snapshot.completedByMember[member.id] ?? [],
        snapshot.readingByMember?.[member.id]));
  });
  return { ...options, islands, members };
}
