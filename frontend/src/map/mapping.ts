/* Pure translation from backend responses to the map contract. No I/O here, so it can be checked in isolation. */
import type { LevelStatus, MapInput, MapIsland, MapMember, MapTopic } from "./contract";
import type { MaterialSummary, StudyGroup } from "./api";

/* Backend response shapes (backend/app/routes/groups.py, materials.py). */
export type BackendGroup = { id: string; name: string; owner_sub: string };
export type BackendTopic = { id: string; name: string };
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
  /** Lecture materials in the group, or 0 when the list could not be read. */
  lectureMaterialCount: number;
}

export const fallbackMemberName = "Study group member";

export function toStudyGroup(group: BackendGroup): StudyGroup {
  return { id: group.id, name: group.name, ownerId: group.owner_sub };
}

export function toMaterialSummary(material: BackendMaterial): MaterialSummary {
  return { id: material.id, filename: material.filename, kind: material.kind, status: material.status, canDelete: material.can_delete };
}

/** Only JPEG data URLs are shown, matching the backend filter and the existing avatar components. */
export function avatarUrl(picture: string | null | undefined): string | undefined {
  return picture?.startsWith("data:image/jpeg;base64,") ? picture : undefined;
}

/**
 * PLACEHOLDER until the backend stores a per-topic status (see docs/map-contract.md, "Proposed backend extensions").
 * Deterministic from data the backend has today:
 * - `done`: the current user completed the topic.
 * - `generated`: someone in the group completed it, or it is the first topic (the island always has a way in).
 * - `known`: its position is below the number of lecture PDFs in the group (lecture N is assumed to cover topic N).
 * - `fogged`: everything else.
 */
export function deriveTopicStatus(index: number, topicId: string, completedByMe: ReadonlySet<string>,
  completedByAnyone: ReadonlySet<string>, lectureMaterialCount: number): LevelStatus {
  if (completedByMe.has(topicId)) return "done";
  if (index === 0 || completedByAnyone.has(topicId)) return "generated";
  if (index < lectureMaterialCount) return "known";
  return "fogged";
}

export function toMapIsland(snapshot: GroupSnapshot, currentUserId: string): MapIsland {
  const completedByMe = new Set(snapshot.completedByMember[currentUserId] ?? []);
  const completedByAnyone = new Set(Object.values(snapshot.completedByMember).flat());
  const topics: MapTopic[] = snapshot.configuration.topics.map((topic, index) => ({
    id: topic.id,
    title: topic.name,
    // The backend has no exercise levels yet; every configured topic is a lecture topic.
    kind: "topic",
    status: deriveTopicStatus(index, topic.id, completedByMe, completedByAnyone, snapshot.lectureMaterialCount),
  }));
  return { id: snapshot.group.id, title: snapshot.configuration.name || snapshot.group.name, topics };
}

export function toMapMember(islandId: string, member: BackendMember, topicIds: ReadonlySet<string>,
  completedTopicIds: readonly string[]): MapMember {
  const topicId = member.last_topic_id && topicIds.has(member.last_topic_id) ? member.last_topic_id : null;
  return {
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
      toMapMember(snapshot.group.id, member, topicIds, snapshot.completedByMember[member.id] ?? []));
  });
  return { ...options, islands, members };
}
