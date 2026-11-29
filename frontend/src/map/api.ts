/* Everything the map screens and panels read or change goes through `MapApi` (get one from `createMapApi()` in ./index).
 * Authentication stays in the app (Amplify); the real client only uses the authenticated `api()` helper. */
import type { MaterialKind, UploadProgress } from "../api/groupMaterials";
import type { Topic } from "../features/groups/GroupConfiguration";
import type { CommunityDashboard } from "./community";
import type { MapInput } from "./contract";

export type { MapInput, MapIsland, MapMember, MapTopic, LevelStatus } from "./contract";
export type { CommunityDashboard } from "./community";
export type { MaterialKind, UploadProgress } from "../api/groupMaterials";

/** A study group as listed for the signed-in user. One group is one course and one island. */
export interface StudyGroup {
  id: string;
  name: string;
  ownerId: string;
  /** Listed in Discover for everyone (`open_join`). False when the backend does not report it. */
  openJoin: boolean;
}

export interface MaterialSummary {
  id: string;
  filename: string;
  kind: MaterialKind;
  /** Backend processing job status, passed through unchanged (for example `queued`). */
  status: string;
  canDelete: boolean;
}

/** The private profile document, reduced to the fields onboarding edits. `document` keeps every other field. */
export interface MapProfile {
  revision: number;
  displayName: string;
  /** JPEG data URL (`data:image/jpeg;base64,…`) or an empty string. */
  picture: string;
  document: Record<string, unknown>;
}

export type GenerationJobStatus = "queued" | "running" | "succeeded" | "failed";

export interface GenerationJob {
  id: string;
  islandId: string;
  topicId: string;
  status: GenerationJobStatus;
  /** 0..1 when known. */
  progress?: number;
  error?: string;
}

/** A study group anyone signed in may join (`GET /api/groups/public`). */
export interface PublicGroup {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  /** True when the signed-in user is already a member. */
  joined: boolean;
}

/** The public-group endpoints are not deployed (404/501): show "no public groups available yet", not an error. */
export class PublicGroupsUnavailable extends Error {
  constructor() {
    super("Public study groups are not available yet.");
    this.name = "PublicGroupsUnavailable";
  }
}

/** The backend has no owner controls (delete, open or close) yet: the route answered 404, 405 or 501. Show "Not available on this server yet". */
export class OwnerControlsUnavailable extends Error {
  constructor() {
    super("Not available on this server yet.");
    this.name = "OwnerControlsUnavailable";
  }
}

export function isOwnerControlsUnavailable(error: unknown): error is OwnerControlsUnavailable {
  return error instanceof OwnerControlsUnavailable || (error as Error | undefined)?.name === "OwnerControlsUnavailable";
}

/** The lesson of one topic as the reader needs it: the group's name and the topic with its `lesson` object. */
export interface TopicLessonData { groupName: string; topic: Topic }

/** A capability the UI may offer but the backend does not provide yet. Render it as "not available yet". */
export class NotImplementedInBackend extends Error {
  readonly feature: string;
  readonly proposedEndpoint?: string;
  constructor(feature: string, proposedEndpoint?: string) {
    super(`${feature} is not available yet.`);
    this.name = "NotImplementedInBackend";
    this.feature = feature;
    this.proposedEndpoint = proposedEndpoint;
  }
}

export function isNotImplementedInBackend(error: unknown): error is NotImplementedInBackend {
  return error instanceof NotImplementedInBackend || (error as Error | undefined)?.name === "NotImplementedInBackend";
}

export interface MapApi {
  /** "mock" or "real", for a visible badge while demoing. */
  readonly mode: "mock" | "real";
  /** Cognito subject of the signed-in user (the mock returns its own user). */
  currentUserId(): Promise<string>;

  /** Every island of the signed-in user with topics, statuses, members and their progress. */
  loadMap(): Promise<MapInput>;
  /** Called with a fresh `MapInput` after a change made through this API (upload, completion, generation, joins). */
  subscribe(listener: (input: MapInput) => void): () => void;

  listMaterials(islandId: string): Promise<MaterialSummary[]>;
  /** Uploads one PDF (≤ 50 MiB). `kind` defaults to `lecture`; reuse `requestId` to retry the same file safely. */
  uploadMaterial(islandId: string, file: File, onProgress?: (progress: UploadProgress) => void,
    options?: { kind?: MaterialKind; requestId?: string }): Promise<MaterialSummary>;

  /** Starts generating a topic's content. The real client rejects with `NotImplementedInBackend` for now. */
  requestGeneration(islandId: string, topicId: string): Promise<GenerationJob>;
  getGenerationJob(jobId: string): Promise<GenerationJob>;
  /** Loads the topic with its lesson (from the group configuration). Rejects when the topic has no lesson. */
  getTopicLesson(islandId: string, topicId: string): Promise<TopicLessonData>;
  /** Records the signed-in user's completion of a topic. */
  markComplete(islandId: string, topicId: string): Promise<void>;
  /**
   * Reports how much of a chapter the signed-in user has read (0..100, the server keeps the maximum). The map state is
   * updated at once (subscribers are notified) and the request is best effort: an older backend (404/405/501) is
   * ignored silently; a throttled one (429/503) or a network failure rejects, so the caller retries later.
   * `keepalive` lets the request outlive the page (flush on close).
   */
  setReadingProgress(islandId: string, topicId: string, percent: number, options?: { keepalive?: boolean }): Promise<void>;

  getProfile(): Promise<MapProfile>;
  /** Saves with the revision from the last read; a stale revision rejects (HTTP 409 in the real backend).
   * Pass the whole profile from `getProfile()` with edited fields, so unrelated fields in `document` (e.g. bio) survive. */
  putProfile(profile: MapProfile): Promise<MapProfile>;

  listGroups(): Promise<StudyGroup[]>;
  createGroup(name: string): Promise<StudyGroup>;
  /** Groups anyone may join. Rejects with `PublicGroupsUnavailable` when the backend does not have them yet. */
  listPublicGroups(): Promise<PublicGroup[]>;
  /** Joins a public group (204). Rejects when it is not joinable. Reload the map afterwards (subscribers are notified). */
  joinPublicGroup(groupId: string): Promise<void>;
  /** Leaves a study group (204). Rejects for the owner ("Owners can't leave", HTTP 409) and for non-members (404). Reloads the map. */
  leaveGroup(groupId: string): Promise<void>;
  /** Deletes a study group with its topics, progress, notes and memberships (204; owner only: 403 for a member, 404 otherwise).
   * Rejects with `OwnerControlsUnavailable` on an older backend. Reloads the map (subscribers are notified). */
  deleteGroup(groupId: string): Promise<void>;
  /** Opens or closes a group in Discover for everyone (204; owner only, same errors). Existing members stay.
   * Rejects with `OwnerControlsUnavailable` on an older backend. */
  setGroupOpen(groupId: string, open: boolean): Promise<void>;
  /** Community dashboards from the static manifest. Never rejects: any failure resolves to an empty list (no ships). */
  listCommunityDashboards(): Promise<CommunityDashboard[]>;
  /** Accepts an invite-link token (the `invite` value from the link's `#invite=` hash). */
  acceptInvite(token: string): Promise<StudyGroup>;
}
