import type { Hex } from "../../core/hex";

/* Level contract: same shapes as the study prototype's Island/Level/LevelProgress so the map stays a drop-in view. */
export type LevelKind = "topic" | "exercise";

export interface Level {
  id: string;
  kind: LevelKind;
  title: string;
  summary: string;
  plannedMin: number;
  /** Level ids that should be finished first; drives the roads. */
  requires: string[];
  /** Course (island) this level belongs to. */
  course?: string;
}

export interface Island {
  id: string;
  title: string;
  subtitle: string;
  levels: Level[];
}

export interface LevelProgress {
  reading: number;
  answered: number;
  total: number;
  firstTry: number;
  done: boolean;
}
export type ProgressByLevel = Record<string, LevelProgress>;

/** Visual state of a level building. */
export type LevelState = "locked" | "available" | "learning" | "done";

export type Biome = "forest" | "meadow" | "rocky" | "bare" | "pines" | "sand" | "snow";

export interface Tile {
  index: number;
  hex: Hex;
  /** World position of the tile centre (top face centre is at y = height). */
  x: number;
  z: number;
  /** Elevation step 1..MAX_STEP. */
  step: number;
  height: number;
  biome: Biome;
  /** True when a neighbour is water (coast tile). */
  coast: boolean;
  landmass: number;
  levelId?: string;
  /** Hex steps to the nearest water (0 = coast tile). */
  shore?: number;
  /** Slot of this tile in the hover-lift texture when it differs from `index` (tiles of the merged map). */
  liftIndex?: number;
}

/** A road is an ordered list of tile indices; the road simply sits on top of each tile. */
export interface RoadPath {
  from: string;
  to: string;
  tiles: number[];
}

export interface ShipNote {
  id: string;
  author: string;
  text: string;
  /** ISO timestamp. */
  at: string;
  /** Present on a community dashboard's ship: it orbits an island and opens the dashboard instead of showing a note. */
  community?: {
    dashboardId: string;
    title: string;
    status: string;
    /** Centre and radius of the island to sail around, on the ground (`outline`: distance from the centre to the land at evenly spaced angles, so a long island is circled closely). */
    orbit: { x: number; z: number; radius: number; outline?: number[] };
  };
}

export interface MapData {
  tiles: Tile[];
  byKey: Map<string, number>;
  island: Island;
  /** One entry per course island, in landmass order. */
  courses?: { id: string; title: string; levelIds: string[]; /** Banner anchor: middle of the island's levels. */ at?: { x: number; z: number; top: number } }[];
  progress: ProgressByLevel;
  /** Levels that can be opened now. */
  available: Set<string>;
  levelTile: Map<string, number>;
  roads: RoadPath[];
  ships: ShipNote[];
  /** Levels whose area is not generated yet (hidden in mist, no marker, not openable). */
  fogged?: Set<string>;
  /** Parts of the map that are not generated yet; they are drawn in mist. */
  fogZones: { x: number; z: number; radius: number; veil?: boolean; peak?: number; core?: number }[];
  /** World-space bounds of land, with margin. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export const levelState = (m: MapData, id: string): LevelState => {
  const p = m.progress[id];
  if (p?.done) return "done";
  if (!m.available.has(id)) return "locked";
  return p && (p.reading > 0 || p.answered > 0) ? "learning" : "available";
};
