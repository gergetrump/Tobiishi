/* Everything the map screens and panels read or change goes through `MapApi` (get one from `createMapApi()` in ./index).
 * Authentication stays in the app (Amplify); the real client only uses the authenticated `api()` helper. */
import type { MaterialKind, UploadProgress } from "../api/groupMaterials";
import type { MapInput } from "./contract";

export type { MapInput, MapIsland, MapMember, MapTopic, LevelStatus } from "./contract";
export type { MaterialKind, UploadProgress } from "../api/groupMaterials";

/** A study group as listed for the signed-in user. One group is one course and one island. */
export interface StudyGroup { id: string; name: string; ownerId: string }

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
  /** Records the signed-in user's completion of a topic. */
  markComplete(islandId: string, topicId: string): Promise<void>;

  getProfile(): Promise<MapProfile>;
  /** Saves with the revision from the last read; a stale revision rejects (HTTP 409 in the real backend).
   * Pass the whole profile from `getProfile()` with edited fields, so unrelated fields in `document` (e.g. bio) survive. */
  putProfile(profile: MapProfile): Promise<MapProfile>;

  listGroups(): Promise<StudyGroup[]>;
  createGroup(name: string): Promise<StudyGroup>;
  /** Accepts an invite-link token (the `invite` value from the link's `#invite=` hash). */
  acceptInvite(token: string): Promise<StudyGroup>;
}
