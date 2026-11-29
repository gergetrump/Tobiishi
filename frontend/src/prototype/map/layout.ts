import type { Island, Level } from "../api";

export interface PlacedLevel {
  level: Level;
  x: number;
  y: number;
}

export interface MapLayout {
  width: number;
  height: number;
  placed: PlacedLevel[];
  /** Pairs (from, to): `to` requires `from`. */
  paths: Array<{ from: PlacedLevel; to: PlacedLevel }>;
}

const COL = 270;
const ROW = 190;
const PAD_X = 150;
const PAD_Y = 130;

/* Columns follow prerequisite depth, rows follow display order. A renderer with its own art direction can ignore this
   and position levels however it likes: MapView only needs a position per level id. */
export function layoutIsland(island: Island): MapLayout {
  const byId = new Map(island.levels.map((l) => [l.id, l]));
  const depth = new Map<string, number>();
  const depthOf = (l: Level): number => {
    const known = depth.get(l.id);
    if (known !== undefined) return known;
    depth.set(l.id, 0); // guards against cycles
    const d = l.requires.length ? 1 + Math.max(...l.requires.map((id) => (byId.get(id) ? depthOf(byId.get(id)!) : -1))) : 0;
    depth.set(l.id, d);
    return d;
  };
  island.levels.forEach(depthOf);

  const columns = new Map<number, Level[]>();
  for (const l of island.levels) columns.set(depth.get(l.id)!, [...(columns.get(depth.get(l.id)!) ?? []), l]);
  const maxDepth = Math.max(0, ...columns.keys());
  const maxRows = Math.max(1, ...[...columns.values()].map((c) => c.length));
  const height = PAD_Y * 2 + (maxRows - 1) * ROW;

  const placed: PlacedLevel[] = [];
  for (const [d, levels] of columns) {
    levels.forEach((level, i) => {
      placed.push({ level, x: PAD_X + d * COL, y: height / 2 + (i - (levels.length - 1) / 2) * ROW });
    });
  }
  const at = new Map(placed.map((p) => [p.level.id, p]));
  const paths = placed.flatMap((to) => to.level.requires.flatMap((id) => (at.has(id) ? [{ from: at.get(id)!, to }] : [])));
  return { width: PAD_X * 2 + maxDepth * COL, height, placed, paths };
}
