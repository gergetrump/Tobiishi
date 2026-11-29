import { createNoise2D } from "simplex-noise";
import { DIRS, disk, key, neighbors, toPixel, type Hex } from "../../core/hex";
import { rng } from "../../core/rng";
import { HEX_SIZE, MAX_STEP, STEP_HEIGHT } from "../constants";
import type {
  Biome, Island, Level, MapData, ProgressByLevel, RoadPath, ShipNote, Tile,
} from "./types";

/** Hand-authored example: a seeded archipelago plus a small course with topic and exercise levels. */

const RADIUS = 18;
const SEED = 13;

const L = (
  id: string, kind: Level["kind"], title: string, requires: string[], plannedMin: number, summary: string,
): Level => ({ id, kind, title, requires, plannedMin, summary });

/** Level groups, one per landmass (largest landmass first). Levels are placed in order next to their prerequisite. */
const GROUPS: Level[][] = [
  [
    L("vec", "topic", "Vectors & Spaces", [], 25, "Linear combinations, span and basis."),
    L("mat", "topic", "Matrices as Maps", ["vec"], 30, "Matrices as linear maps, composition and inverses."),
    L("mat-x", "exercise", "Practice: Linear Maps", ["mat"], 20, "Compose, invert and interpret small matrices."),
    L("eig", "topic", "Eigenvalues", ["mat"], 35, "Eigenvectors, diagonalisation and what they mean."),
    L("eig-x", "exercise", "Practice: Eigenpairs", ["eig"], 25, "Find and use eigenpairs by hand."),
    L("svd", "topic", "Singular Values", ["eig"], 35, "SVD and low-rank approximation."),
    L("svd-x", "exercise", "Practice: Compression", ["svd"], 25, "Approximate matrices with few singular values."),
    L("pca", "topic", "Principal Components", ["svd"], 30, "PCA as an SVD of centred data."),
  ],
  [
    L("prob", "topic", "Probability Basics", [], 25, "Events, conditional probability, independence."),
    L("prob-x", "exercise", "Practice: Counting", ["prob"], 20, "Counting and conditional probability drills."),
    L("bayes", "topic", "Bayes' Rule", ["prob"], 30, "Updating beliefs from evidence."),
    L("bayes-x", "exercise", "Practice: Diagnosis", ["bayes"], 25, "Posterior probabilities in applied settings."),
  ],
  [
    L("gd", "topic", "Gradient Descent", [], 30, "Following the gradient downhill."),
    L("gd-x", "exercise", "Practice: Step Sizes", ["gd"], 20, "Pick learning rates and read loss curves."),
  ],
];

const PROGRESS: ProgressByLevel = {
  vec: { reading: 1, answered: 8, total: 8, firstTry: 7, done: true },
  mat: { reading: 1, answered: 10, total: 10, firstTry: 8, done: true },
  "mat-x": { reading: 1, answered: 6, total: 6, firstTry: 4, done: true },
  eig: { reading: 0.55, answered: 2, total: 9, firstTry: 2, done: false },
  prob: { reading: 1, answered: 7, total: 7, firstTry: 7, done: true },
  "prob-x": { reading: 0.2, answered: 1, total: 6, firstTry: 1, done: false },
};

export const NOTES: ShipNote[] = [
  { id: "n1", author: "Mara", text: "Drew the eigenvector picture on a napkin and it finally clicked.", at: "2026-11-24T09:12:00Z" },
  { id: "n2", author: "Jonas", text: "Anyone up for the SVD exercises on Thursday evening?", at: "2026-11-25T17:40:00Z" },
  { id: "n3", author: "Lea", text: "Tip: say the conditional probability out loud as 'given that'. Saves me every time.", at: "2026-11-25T20:05:00Z" },
  { id: "n4", author: "Sam", text: "I keep mixing up rows and columns. Writing the shapes next to each matrix helps.", at: "2026-11-26T08:31:00Z" },
  { id: "n5", author: "Ines", text: "Gradient descent exercise 3 has a trap: the step size is too big. Plot the loss.", at: "2026-11-26T12:00:00Z" },
  { id: "n6", author: "Tobi", text: "Finished the Bayes level. The diagnosis one is surprisingly fun.", at: "2026-11-27T15:22:00Z" },
  { id: "n7", author: "Yuki", text: "Study group at the library, 3rd floor, 14:00. Bring snacks.", at: "2026-11-27T18:45:00Z" },
  { id: "n8", author: "Priya", text: "PCA is just SVD of centred data. Whoever told me that first: thank you.", at: "2026-11-28T07:10:00Z" },
];

export const exampleIsland: Island = {
  id: "linear-algebra",
  title: "Linear Algebra & Learning",
  subtitle: "Example archipelago",
  levels: GROUPS.flat(),
};

function fbm(n: (x: number, y: number) => number, x: number, y: number) {
  return n(x, y) * 0.65 + n(x * 2.1 + 17, y * 2.1 - 9) * 0.35;
}

export function buildExampleMap(): MapData {
  const rand = rng(SEED);
  const noiseA = createNoise2D(rng(SEED));
  const noiseB = createNoise2D(rng(SEED + 1));

  // 1. land mask: noise blob with radial falloff, small specks removed
  const landScore = new Map<string, number>();
  for (const h of disk({ q: 0, r: 0 }, RADIUS)) {
    const p = toPixel(h, HEX_SIZE);
    const radial = Math.hypot(p.x, p.y) / (RADIUS * HEX_SIZE * 1.6);
    const v = fbm(noiseA, p.x * 0.032, p.y * 0.032) * 1.0 + 0.5 - radial * 0.9;
    if (v > 0.2) landScore.set(key(h), v);
  }
  const hexOf = (k: string): Hex => {
    const [q, r] = k.split(",").map(Number);
    return { q, r };
  };

  // 2. landmasses by flood fill, drop tiny ones
  const comp = new Map<string, number>();
  const sizes: number[] = [];
  for (const k of landScore.keys()) {
    if (comp.has(k)) continue;
    const id = sizes.length;
    const stack = [k];
    comp.set(k, id);
    let n = 0;
    while (stack.length) {
      const cur = stack.pop()!;
      n++;
      for (const nb of neighbors(hexOf(cur))) {
        const nk = key(nb);
        if (landScore.has(nk) && !comp.has(nk)) { comp.set(nk, id); stack.push(nk); }
      }
    }
    sizes.push(n);
  }
  const order = sizes.map((s, i) => [s, i] as const).sort((a, b) => b[0] - a[0]).filter(([s]) => s >= 6);
  const remap = new Map(order.map(([, old], rank) => [old, rank]));

  // 3. tiles
  const tiles: Tile[] = [];
  const byKey = new Map<string, number>();
  for (const [k, score] of landScore) {
    const lm = remap.get(comp.get(k)!);
    if (lm === undefined) continue;
    const h = hexOf(k);
    const p = toPixel(h, HEX_SIZE);
    const steps = 1 + Math.floor(Math.min(0.999, Math.max(0, (score - 0.2) * 1.1 + noiseB(p.x * 0.18, p.y * 0.18) * 0.18)) * MAX_STEP);
    const t = fbm(noiseB, p.x * 0.12 + 40, p.y * 0.12);
    const biome: Biome = steps >= 3 && t > 0.1 ? "pines" : t > 0.25 ? "forest" : t < -0.3 ? "rocky" : t < -0.1 ? "bare" : "meadow";
    byKey.set(k, tiles.length);
    tiles.push({ index: tiles.length, hex: h, x: p.x, z: p.y, step: steps, height: steps * STEP_HEIGHT, biome, coast: false, landmass: lm });
  }
  for (const t of tiles) t.coast = neighbors(t.hex).some((nb) => !byKey.has(key(nb)));

  // 4. place levels next to their prerequisite, then roads along land-only shortest paths
  const levelTile = new Map<string, number>();
  const taken = new Set<number>();
  const levelsById = new Map(exampleIsland.levels.map((l) => [l.id, l]));
  const tileHexDist = (a: Tile, b: Tile) =>
    (Math.abs(a.hex.q - b.hex.q) + Math.abs(a.hex.q + a.hex.r - b.hex.q - b.hex.r) + Math.abs(a.hex.r - b.hex.r)) / 2;

  GROUPS.forEach((group, gi) => {
    const land = tiles.filter((t) => t.landmass === gi);
    if (!land.length) return;
    const cx = land.reduce((s, t) => s + t.x, 0) / land.length;
    const cz = land.reduce((s, t) => s + t.z, 0) / land.length;
    for (const lvl of group) {
      const anchor = lvl.requires.length ? tiles[levelTile.get(lvl.requires[0])!] : undefined;
      const scored = land
        .filter((t) => !taken.has(t.index) && !t.coast)
        .filter((t) => [...taken].every((o) => tileHexDist(t, tiles[o]) >= 2))
        .map((t) => {
          const want = anchor ? Math.abs(tileHexDist(t, anchor) - 3) : Math.hypot(t.x - cx, t.z - cz) * 0.5 - 8;
          return { t, s: want + rand() * 1.2 };
        })
        .sort((a, b) => a.s - b.s);
      const pick = (scored[0] ?? { t: land.find((t) => !taken.has(t.index))! }).t;
      levelTile.set(lvl.id, pick.index);
      taken.add(pick.index);
      pick.levelId = lvl.id;
      pick.biome = "bare";
    }
  });

  const roads: RoadPath[] = [];
  for (const lvl of exampleIsland.levels) {
    const to = levelTile.get(lvl.id);
    if (to === undefined) continue;
    for (const req of lvl.requires) {
      const from = levelTile.get(req);
      if (from === undefined || tiles[from].landmass !== tiles[to].landmass) continue;
      const path = landPath(tiles, byKey, from, to, new Set([...taken].filter((i) => i !== from && i !== to)));
      if (path) roads.push({ from: req, to: lvl.id, tiles: path });
    }
  }

  // 5. keep decor off road tiles: roads occupy the tile centre line, so mark those bare-ish
  for (const r of roads) for (const i of r.tiles) if (tiles[i].biome === "forest" || tiles[i].biome === "pines") tiles[i].biome = "meadow";

  // 6. availability
  const available = new Set<string>();
  for (const lvl of exampleIsland.levels)
    if (lvl.requires.every((r) => PROGRESS[r]?.done)) available.add(lvl.id);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const t of tiles) { minX = Math.min(minX, t.x); maxX = Math.max(maxX, t.x); minZ = Math.min(minZ, t.z); maxZ = Math.max(maxZ, t.z); }
  const m = HEX_SIZE * 4;
  void levelsById;
  // Ungenerated areas: mist over the two largest landmasses that carry no level yet (stand-ins for future courses)
  const fogZones: MapData["fogZones"] = [];
  const levelLandmasses = new Set([...levelTile.values()].map((i) => tiles[i].landmass));
  const spare = [...new Set(tiles.map((t) => t.landmass))].filter((lm) => !levelLandmasses.has(lm));
  spare.sort((a, b) => tiles.filter((t) => t.landmass === b).length - tiles.filter((t) => t.landmass === a).length);
  for (const lm of spare.slice(0, 2)) {
    const land = tiles.filter((t) => t.landmass === lm);
    const cx = land.reduce((s, t) => s + t.x, 0) / land.length;
    const cz = land.reduce((s, t) => s + t.z, 0) / land.length;
    const r = Math.max(...land.map((t) => Math.hypot(t.x - cx, t.z - cz))) + 9;
    fogZones.push({ x: cx, z: cz, radius: r, peak: 0.95, core: 0.35 });
  }

  // Half of an island is still being generated: thick mist over its eastern half, thinner over the ground
  const half = tiles.filter((t) => t.landmass === 1);
  if (half.length) {
    const xs = half.map((t) => t.x), zs = half.map((t) => t.z);
    const halfWidth = (Math.max(...xs) - Math.min(...xs)) / 2;
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
    const cz = (Math.max(...zs) + Math.min(...zs)) / 2;
    fogZones.push({ x: cx + halfWidth * 0.55, z: cz, radius: Math.max(halfWidth * 1.05, 9), peak: 0.9, core: 0.3 });
  }

  return {
    tiles, byKey, island: exampleIsland, progress: PROGRESS, available, levelTile, roads, ships: NOTES,
    fogZones,
    bounds: { minX: minX - m, maxX: maxX + m, minZ: minZ - m, maxZ: maxZ + m },
  };
}

/** Breadth-first shortest path over land tiles, avoiding `blocked` tile indices. */
function landPath(tiles: Tile[], byKey: Map<string, number>, from: number, to: number, blocked: Set<number>): number[] | null {
  const prev = new Map<number, number>([[from, -1]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === to) break;
    for (const d of DIRS) {
      const nb = byKey.get(key({ q: tiles[cur].hex.q + d.q, r: tiles[cur].hex.r + d.r }));
      if (nb === undefined || prev.has(nb) || blocked.has(nb)) continue;
      prev.set(nb, cur);
      queue.push(nb);
    }
  }
  if (!prev.has(to)) return null;
  const out: number[] = [];
  for (let c = to; c !== -1; c = prev.get(c)!) out.push(c);
  return out.reverse();
}
