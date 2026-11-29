/**
 * Public contract of the embeddable map (`mountMap` in mount.ts). The app keeps its own copy of these types in
 * `src/map/contract.ts`; names and shapes are the same. Additions on this side are optional and marked "engine
 * addition".
 */

/**
 * fogged = probably exists, nothing generated, rendered under fog; known = material uploaded / outline exists,
 * building visible but not yet generated; generated = content exists, clickable; done = completed by the current user.
 */
export type LevelStatus = "fogged" | "known" | "generated" | "done";

export interface MapTopic {
  id: string;
  title: string;
  kind: "topic" | "exercise";
  status: LevelStatus;
  progress?: { reading: number; answered: number; total: number; firstTry: number; done: boolean };
}

/** island == study group == course */
export interface MapIsland { id: string; title: string; topics: MapTopic[] }

/** The same person may appear once per island with the same `id`; a member is identified by (islandId, id). */
export interface MapMember {
  id: string; name: string; avatarUrl?: string; islandId: string; topicId: string | null; completedTopicIds: string[];
  /** Reading percent (1..100) per topic ID, only for topics the member started. Absent when the backend has none. The engine ignores it. */
  reading?: Record<string, number>;
}

export interface MapInput { islands: MapIsland[]; members: MapMember[]; selectedIslandId?: string; interactive?: boolean; seed?: number }

export type MapEvent =
  | { type: "islandSelect"; islandId: string }
  | { type: "topicOpen"; islandId: string; topicId: string }
  /** `islandId` (engine addition): the island of the pin, since one member id can stand on several islands. */
  | { type: "memberHover"; memberId: string | null; islandId?: string }
  | { type: "memberSelect"; memberId: string; islandId?: string }
  /** Reserved: the engine never emits it; use `islandAtPoint` from the host's drag handlers. */
  | { type: "islandDragOver"; islandId: string | null }
  | { type: "ready" }
  /** Engine addition: a topic that is not fogged was tapped, whatever its status (e.g. to offer "Generate"). */
  | { type: "topicSelect"; islandId: string; topicId: string; status: LevelStatus }
  /**
   * Engine addition: an `update` could not be applied. The map keeps showing the last state it applied and later
   * updates still run, so sending the input again (or a newer one) retries it.
   */
  | { type: "error"; message: string }
  /** Engine addition: a community dashboard's ship was clicked, tapped or activated with the keyboard. */
  | { type: "shipSelect"; shipId: string; dashboardId: string };

/**
 * Engine addition: a community-published dashboard, shown as a ship sailing around the island whose title equals
 * `course` (case-insensitive, trimmed). No matching island means no ship. Ships are set when the map mounts.
 */
export interface CommunityShip {
  dashboardId: string;
  title: string;
  /** Review status shown in the tooltip, e.g. "vetted". */
  status: string;
  course: string;
}

export interface MapHandle {
  /**
   * Diff against the current state: add/remove topics and islands, change status (unfog/fog), progress, members.
   * A status or progress change never rebuilds anything; adding or removing a topic rebuilds that one island.
   */
  update(input: MapInput): void;
  flyToIsland(islandId: string): void;
  flyToTopic(islandId: string, topicId: string): void;
  /** `islandId` (engine addition) picks the pin when the member is on several islands; without it the first match. */
  flyToMember(memberId: string, islandId?: string): void;
  frameAll(): void;
  /** Island under a client point, for HTML5 drag & drop targeting from the host. */
  islandAtPoint(clientX: number, clientY: number): string | null;
  /** Highlight an island (it rises a little) while a file is dragged over it; null clears it. */
  setDragTarget(islandId: string | null): void;
  /**
   * Screen position of a member pin, a topic or an island, in CSS pixels relative to the map element, so the host
   * can anchor tooltips and tags. For a member, `islandId` picks the pin (first match without it). Null when unknown.
   */
  projectToScreen(kind: "member" | "topic" | "island", id: string, islandId?: string): { x: number; y: number; visible: boolean } | null;
  on(cb: (e: MapEvent) => void): () => void;
  /** Disposes GPU resources, listeners, the frame loop, audio and the DOM it added. Mounting again afterwards works. */
  destroy(): void;
  /** Engine addition: resolves when the last `update` has been applied (island rebuilds are asynchronous). */
  settled?(): Promise<void>;
  /** Engine addition: current zoom ratio, 0 = closest, 1 = the whole map. */
  getZoom(): number;
  /** Engine addition: `cb(dt)` runs once per rendered frame (dt in seconds) until the returned function is called. */
  onFrame(cb: (dt: number) => void): () => void;
  /** Engine addition (transitions): resolves when the entrance (reveal or rise) has finished. */
  entered?(): Promise<void>;
  /**
   * Engine addition (transitions): the islands dip a little under the sea with a small camera drift (true, a page
   * covers the map) or come back (false). Rapid repeats take over smoothly. Resolves when the motion ends.
   */
  dip?(down: boolean): Promise<void>;
  /**
   * Engine addition (transitions): the topic's building ducks and pops out of the ground, its tile bounces and the
   * trees and grass around it grow back in. Instant under reduced motion. Resolves when the animation ends.
   */
  celebrateTopic?(islandId: string, topicId: string): Promise<void>;
}

/** Engine addition: optional third argument of `mountMap`. Everything is off or automatic by default. */
export interface MountOptions {
  /** Ambient sound and music, starting on the first gesture, with a mute button (default false). */
  audio?: boolean;
  /** Bind Enter (open the hovered topic) and Escape (close the topic card) on the window (default false). */
  keyboard?: boolean;
  /** Zoom buttons in the top right corner (default true). */
  controls?: boolean;
  /** Show the built-in topic card on tap; its button emits `topicOpen`. Without it a tap on a generated or done topic emits `topicOpen` directly (default true). */
  levelCard?: boolean;
  /** Skip camera easing, springs and the reveal animation (default: the `prefers-reduced-motion` media query). */
  reducedMotion?: boolean;
  /**
   * First appearance (default "reveal"): the loading ring and a circular reveal, or "rise": the islands surface from
   * the sea tile by tile and their trees and houses grow in (used after the landing scene). Reduced motion shows
   * the map at once either way.
   */
  entrance?: "reveal" | "rise";
  /**
   * Cancel a mount that is still building: everything built so far is freed at once (renderer, canvas, frame loop)
   * and the promise rejects with an AbortError. No effect once the promise has resolved; use `destroy()` then.
   */
  signal?: AbortSignal;
  /** Community dashboards to show as ships (see `CommunityShip`). Read once, at mount. */
  community?: CommunityShip[];
}
