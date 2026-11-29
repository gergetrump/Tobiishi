import { createNoise2D } from "simplex-noise";
import { DIRS, distance, fromPixel, key, neighbors, toPixel, type Hex } from "../../core/hex";
import { rng } from "../../core/rng";
import { HEX_SIZE, MAX_STEP, STEP_HEIGHT } from "../constants";
import { NOTES } from "./exampleMap";
import type { Biome, Island, Level, LevelProgress, MapData, ProgressByLevel, RoadPath, Tile } from "./types";

/**
 * Map generator, after docs/hexmap-generation-research.md.
 * Per course: level graph layout (left to right, front/back depth, exercises branching off) -> landmass grown around
 * that graph -> integer elevation -> smooth temperature/moisture -> biome table -> roads (A*).
 * Then the islands are arranged as an archipelago (clusters with gaps and an outlier).
 * Everything is derived from `seed`, so the same inputs give the same map.
 */

export interface GenParams {
  seed: number;
  /** Number of courses = islands. */
  courses: number;
  /** Per course, percent (0..100) of the lecture items finished. Missing entries count as 0. */
  progressPct: number[];
  /** Percent (0..100) of each course's later chapters that are not generated yet (hidden in mist). */
  fogPct?: number;
}

/* ---------- course content ---------- */

const COURSES: { title: string; topics: string[] }[] = [
  { title: "Linear Algebra", topics: ["Vectors & Spaces", "Matrices as Maps", "Determinants", "Eigenvalues", "Orthogonality", "Singular Values", "Principal Components", "Least Squares"] },
  { title: "Probability", topics: ["Events & Counting", "Conditional Probability", "Bayes' Rule", "Random Variables", "Expectation", "Common Distributions", "Limit Theorems"] },
  { title: "Optimisation", topics: ["Convex Sets", "Gradient Descent", "Step Sizes", "Momentum", "Constraints", "Duality"] },
  { title: "Algorithms", topics: ["Complexity", "Sorting", "Divide & Conquer", "Graph Search", "Shortest Paths", "Dynamic Programming", "Flows", "NP-Hardness", "Approximation"] },
  { title: "Databases", topics: ["Relational Model", "SQL", "Normal Forms", "Indexes", "Transactions", "Query Plans"] },
  { title: "Computer Graphics", topics: ["Transforms", "Rasterisation", "Shading", "Textures", "Ray Tracing", "Animation", "Geometry"] },
  { title: "Networks", topics: ["Link Layer", "Routing", "Transport", "Congestion", "Application Layer"] },
  { title: "Security", topics: ["Threat Models", "Symmetric Crypto", "Public Keys", "Protocols", "Web Attacks", "Malware", "Privacy"] },
];

function buildCourse(index: number, rand: () => number): { id: string; title: string; levels: Level[] } {
  const base = COURSES[index % COURSES.length];
  const round = Math.floor(index / COURSES.length);
  const id = `c${index}`;
  const title = round ? `${base.title} ${"I".repeat(round + 1)}` : base.title;
  const count = Math.min(base.topics.length, 4 + Math.floor(rand() * (base.topics.length - 3)));
  const levels: Level[] = [];
  for (let i = 0; i < count; i++) {
    const lid = `${id}-l${i}`;
    levels.push({
      id: lid, kind: "topic", title: base.topics[i], course: id,
      summary: `${base.topics[i]} (${title}).`, plannedMin: 25 + Math.floor(rand() * 15),
      requires: i ? [`${id}-l${i - 1}`] : [],
    });
    // optional exercise material augmenting lecture i; it is a side branch, later lectures do not need it
    if (rand() < 0.55) {
      levels.push({
        id: `${id}-x${i}`, kind: "exercise", title: `Practice: ${base.topics[i]}`, course: id,
        summary: `Optional exercises for ${base.topics[i]}.`, plannedMin: 15 + Math.floor(rand() * 15), requires: [lid],
      });
    }
  }
  return { id, title, levels };
}

/** Progress from a percentage: lectures fill in order (the next one partly), exercises lag one lecture behind. */
function progressFor(levels: Level[], pct: number): ProgressByLevel {
  const lectures = levels.filter((l) => l.kind === "topic");
  const x = (Math.max(0, Math.min(100, pct)) / 100) * lectures.length;
  const out: ProgressByLevel = {};
  const mk = (frac: number, total: number): LevelProgress => {
    const f = Math.max(0, Math.min(1, frac));
    const answered = Math.round(f * total);
    return { reading: f, answered, total, firstTry: Math.round(answered * 0.8), done: f >= 1 };
  };
  lectures.forEach((l, i) => { out[l.id] = mk(x - i, 8); });
  for (const l of levels) {
    if (l.kind !== "exercise") continue;
    const i = lectures.findIndex((t) => t.id === l.requires[0]);
    out[l.id] = mk(x - i - 1, 6);
  }
  return out;
}

/** Progress of every level for the given per-course percentages (used to update progress without regenerating). */
export function progressForMap(map: MapData, progressPct: number[]): ProgressByLevel {
  const out: ProgressByLevel = {};
  map.courses?.forEach((c, i) => {
    const levels = map.island.levels.filter((l) => c.levelIds.includes(l.id));
    Object.assign(out, progressFor(levels, progressPct[i] ?? 0));
  });
  return out;
}

/* ---------- geometry helpers (distances in hex widths) ---------- */

const SZ = 1 / Math.sqrt(3);
type P = { x: number; y: number };
const P = (h: Hex): P => toPixel(h, SZ);
const H = (p: P): Hex => fromPixel(p.x, p.y, SZ);
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

function segDist(p: P, a: P, b: P) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/* ---------- one island ---------- */

interface LocalTile { hex: Hex; step: number; biome: Biome; levelId?: string; coast: boolean; shore: number }
interface Island1 {
  tiles: Map<string, LocalTile>;
  anchors: Map<string, Hex>;
  roads: { from: string; to: string; hexes: Hex[] }[];
  /** Level circles for archipelago spacing: centre in hex-width space and radius. */
  circles: { c: P; r: number }[];
}

const STEP_U = 3.8;
/** Direction of the right of the screen on the ground (camera yaw 45 degrees, see View.theta), in hex-width space. */
const SCREEN_RIGHT = -Math.PI / 4;
const R_COAST = 2.9;
const WATER_T = 0.4;

function generateIsland(levels: Level[], seed: number, T0: number): Island1 {
  const rand = rng(seed);
  const nA = createNoise2D(rng(seed + 11)), nB = createNoise2D(rng(seed + 23)), nE = createNoise2D(rng(seed + 37));
  const nT = createNoise2D(rng(seed + 51)), nM = createNoise2D(rng(seed + 67)), nJ = createNoise2D(rng(seed + 83));
  const fbm = (n: (x: number, y: number) => number, x: number, y: number) => (n(x, y) * 0.65 + n(x * 2.1 + 17, y * 2.1 - 9) * 0.35) * 0.5 + 0.5;

  /* 1. layout in graph space: lectures along u with a meandering v, exercises beside their lecture */
  const pos = new Map<string, P>();
  const lectures = levels.filter((l) => l.kind === "topic");
  // Each course walks in its own direction: it trends towards the right of the screen but curves, and may climb,
  // drop or double back a little (heading is pulled back to the course's own base direction at every step).
  const base = SCREEN_RIGHT + (rand() * 2 - 1) * 0.95;
  let h = base;
  let cur: P = { x: 0, y: 0 };
  const heading = new Map<string, number>();
  lectures.forEach((l, i) => {
    if (i > 0) {
      h += (base - h) * 0.3 + (rand() * 2 - 1) * 0.7;
      cur = { x: cur.x + Math.cos(h) * STEP_U, y: cur.y + Math.sin(h) * STEP_U };
    }
    pos.set(l.id, { ...cur });
    heading.set(l.id, h);
  });
  let side = rand() < 0.5 ? 1 : -1;
  for (const l of levels) {
    if (l.kind !== "exercise") continue;
    const parent = l.requires[0];
    const pp = pos.get(parent)!, hh = heading.get(parent)!;
    side = -side;
    const off = side * (2.4 + rand() * 0.6);
    pos.set(l.id, { x: pp.x + Math.cos(hh) * 0.5 + Math.cos(hh + Math.PI / 2) * off, y: pp.y + Math.sin(hh) * 0.5 + Math.sin(hh + Math.PI / 2) * off });
  }
  // snap to hexes, keeping at least 2 hexes between levels
  const anchors = new Map<string, Hex>();
  const taken: Hex[] = [];
  for (const l of levels) {
    const want = H(pos.get(l.id)!);
    let best = want, bestD = Infinity;
    for (let rad = 0; rad < 4 && bestD === Infinity; rad++) {
      for (let dq = -rad; dq <= rad; dq++) for (let dr = -rad; dr <= rad; dr++) {
        const h = { q: want.q + dq, r: want.r + dr };
        if (distance(h, want) !== rad || taken.some((o) => distance(o, h) < 2)) continue;
        if (rad < bestD) { best = h; bestD = rad; }
      }
    }
    anchors.set(l.id, best);
    taken.push(best);
    pos.set(l.id, P(best));
  }

  const edges: [P, P][] = [];
  for (const l of levels) for (const r of l.requires) edges.push([pos.get(r)!, pos.get(l.id)!]);

  /* 2. landmass around the skeleton */
  const pts = [...pos.values()];
  const pad = R_COAST + 5;
  const minX = Math.min(...pts.map((p) => p.x)) - pad, maxX = Math.max(...pts.map((p) => p.x)) + pad;
  const minY = Math.min(...pts.map((p) => p.y)) - pad, maxY = Math.max(...pts.map((p) => p.y)) + pad;
  const e0 = new Map<string, number>();
  const hexes = new Map<string, Hex>();
  for (let r = Math.floor(minY / 0.866) - 1; r <= Math.ceil(maxY / 0.866) + 1; r++) {
    for (let q = Math.floor(minX - maxY / 1.7320508) - 2; q <= Math.ceil(maxX - minY / 1.7320508) + 2; q++) {
      const h = { q, r };
      const p = P(h);
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const w = { x: p.x + 1.6 * (nA(p.x * 0.12, p.y * 0.12)), y: p.y + 1.6 * (nB(p.x * 0.12, p.y * 0.12)) };
      let ds = Infinity;
      for (const [a, b] of edges) ds = Math.min(ds, segDist(w, a, b));
      for (const a of pts) ds = Math.min(ds, Math.hypot(w.x - a.x, w.y - a.y));
      const m = 1 - clamp(ds / R_COAST);
      e0.set(key(h), 0.55 * m + 0.45 * fbm(nE, p.x * 0.1, p.y * 0.1));
      hexes.set(key(h), h);
    }
  }
  const land = new Set<string>();
  for (const [k, e] of e0) if (e > WATER_T) land.add(k);
  // force land along every road corridor and around every level
  const force = (h: Hex) => { const k = key(h); land.add(k); if (!e0.has(k)) e0.set(k, WATER_T + 0.05); hexes.set(k, h); };
  for (const h of anchors.values()) { force(h); neighbors(h).forEach(force); }
  for (const [a, b] of edges) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 3);
    for (let i = 0; i <= n; i++) force(H({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
  }
  const hexOf = (k: string) => hexes.get(k)!;
  // fill one-tile bays
  for (const [k, h] of hexes) if (!land.has(k) && neighbors(h).filter((n) => land.has(key(n))).length >= 5) land.add(k);
  // keep the component of the first level
  const root = key(anchors.get(levels[0].id)!);
  const keep = new Set<string>([root]);
  const stack = [root];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const n of neighbors(hexOf(cur))) { const nk = key(n); if (land.has(nk) && !keep.has(nk)) { keep.add(nk); stack.push(nk); } }
  }

  /* 3. elevation in integer steps, neighbours differ by at most one */
  const step = new Map<string, number>();
  for (const k of keep) {
    const hc = clamp((e0.get(k)! - WATER_T) / (1 - WATER_T));
    step.set(k, 1 + Math.round(Math.pow(hc, 1.25) * 3.3 * (MAX_STEP - 1)));
  }
  const protectedK = new Set<string>();
  for (const h of anchors.values()) {
    const a = Math.min(2, step.get(key(h))!);
    for (const c of [h, ...neighbors(h)]) if (keep.has(key(c))) { step.set(key(c), a); protectedK.add(key(c)); }
  }
  for (let it = 0; it < 30; it++) {
    let changed = false;
    for (const k of keep) {
      for (const n of neighbors(hexOf(k))) {
        const nk = key(n);
        if (!keep.has(nk) || k > nk) continue;
        const a = step.get(k)!, b = step.get(nk)!;
        if (Math.abs(a - b) <= 1) continue;
        const [hi, lo] = a > b ? [k, nk] : [nk, k];
        if (!protectedK.has(hi)) step.set(hi, step.get(lo)! + 1);
        else if (!protectedK.has(lo)) step.set(lo, step.get(hi)! - 1);
        changed = true;
      }
    }
    if (!changed) break;
  }

  /* 4. climate: smooth temperature and moisture fields */
  const distCoast = new Map<string, number>();
  let frontier: string[] = [];
  for (const k of keep) if (neighbors(hexOf(k)).some((n) => !keep.has(key(n)))) { distCoast.set(k, 0); frontier.push(k); }
  while (frontier.length) {
    const next: string[] = [];
    for (const k of frontier) for (const n of neighbors(hexOf(k))) {
      const nk = key(n);
      if (keep.has(nk) && !distCoast.has(nk)) { distCoast.set(nk, distCoast.get(k)! + 1); next.push(nk); }
    }
    frontier = next;
  }
  const ys = [...keep].map((k) => P(hexOf(k)).y);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  const climate = (k: string) => {
    const p = P(hexOf(k));
    const vn = (p.y - yMin) / Math.max(1, yMax - yMin);
    const T = clamp(T0 + 0.3 * (vn - 0.5) - 0.07 * (step.get(k)! - 1) + 0.28 * nT(p.x * 0.07, p.y * 0.07) + 0.04 * nJ(p.x * 3, p.y * 3));
    const M = clamp(0.5 * fbm(nM, p.x * 0.09, p.y * 0.09) + 0.3 * (1 - clamp(distCoast.get(k)! / 6)) + 0.2 * smooth(-0.6, 0.6, nM(p.x * 0.03 + 9, p.y * 0.03)) + 0.04 * nJ(p.x * 3 + 5, p.y * 3));
    return { T, M };
  };

  /* 5. biome table */
  const biomeOf = (k: string): Biome => {
    const { T, M } = climate(k);
    const s = step.get(k)!;
    const coast = distCoast.get(k) === 0;
    if (T < 0.14) return s >= 3 && M < 0.4 ? "rocky" : "snow";
    if (s >= 4 || (s >= 3 && M < 0.35)) return "rocky";
    if (coast && s === 1 && T >= 0.45) return "sand";
    if (T < 0.32) return M < 0.4 ? "bare" : "pines";
    if (T < 0.6) return M < 0.33 ? "meadow" : s >= 3 ? "pines" : M < 0.6 ? (M < 0.45 ? "meadow" : "forest") : "forest";
    return M < 0.3 ? "sand" : M < 0.5 ? "meadow" : "forest";
  };
  let biome = new Map<string, Biome>();
  for (const k of keep) biome.set(k, biomeOf(k));
  // one majority-filter pass: no single-tile specks
  const filtered = new Map(biome);
  for (const k of keep) {
    const counts = new Map<Biome, number>();
    for (const n of neighbors(hexOf(k))) { const b = biome.get(key(n)); if (b) counts.set(b, (counts.get(b) ?? 0) + 1); }
    const own = biome.get(k)!;
    let top = own, topN = counts.get(own) ?? 0;
    for (const [b, n] of counts) if (n > topN + 1) { top = b; topN = n; }
    filtered.set(k, top);
  }
  biome = filtered;
  for (const l of levels) biome.set(key(anchors.get(l.id)!), "bare");

  /* 6. roads: cheapest path over land, steps of at most one, existing road is cheap */
  const roadTiles = new Set<string>();
  const roads: Island1["roads"] = [];
  const anchorKeys = new Set([...anchors.values()].map(key));
  for (const l of levels) {
    for (const req of l.requires) {
      const path = route(anchors.get(req)!, anchors.get(l.id)!);
      if (!path) continue;
      path.forEach((h) => roadTiles.add(key(h)));
      roads.push({ from: req, to: l.id, hexes: path });
    }
  }
  function route(from: Hex, to: Hex): Hex[] | null {
    const dist = new Map<string, number>([[key(from), 0]]);
    const prev = new Map<string, string>();
    const open = new Set<string>([key(from)]);
    const goal = key(to);
    while (open.size) {
      let cur = "", best = Infinity;
      for (const k of open) { const d = dist.get(k)! + distance(hexOf(k), to) * 0.5; if (d < best) { best = d; cur = k; } }
      if (cur === goal) break;
      open.delete(cur);
      for (const n of neighbors(hexOf(cur))) {
        const nk = key(n);
        if (!keep.has(nk)) continue;
        const dh = Math.abs(step.get(nk)! - step.get(cur)!);
        if (dh > 1) continue;
        let c = (roadTiles.has(nk) ? 0.3 : 1) + 2.5 * dh;
        if (anchorKeys.has(nk) && nk !== goal) c += 6;
        const nd = dist.get(cur)! + c;
        if (nd < (dist.get(nk) ?? Infinity)) { dist.set(nk, nd); prev.set(nk, cur); open.add(nk); }
      }
    }
    if (!prev.has(goal)) return null;
    const out: Hex[] = [];
    for (let c: string | undefined = goal; c !== undefined; c = prev.get(c)) out.push(hexOf(c));
    return out.reverse();
  }
  for (const k of roadTiles) if (!anchorKeys.has(k) && (biome.get(k) === "forest" || biome.get(k) === "pines")) biome.set(k, "meadow");

  const tiles = new Map<string, LocalTile>();
  for (const k of keep) tiles.set(k, { hex: hexOf(k), step: step.get(k)!, biome: biome.get(k)!, coast: distCoast.get(k) === 0, shore: distCoast.get(k)! });
  for (const l of levels) tiles.get(key(anchors.get(l.id)!))!.levelId = l.id;
  return { tiles, anchors, roads, circles: pts.map((c) => ({ c, r: R_COAST + 1.2 })) };
}

/* ---------- archipelago ---------- */

interface Placed { isl: Island1; dq: number; dr: number; T0: number }

function arrange(isles: Island1[], seed: number): { dq: number; dr: number }[] {
  const n = isles.length;
  const rand = rng(seed + 999);
  const K = Math.max(1, Math.ceil(n / 3));
  const spread = 15 * Math.sqrt(K);
  const centres = Array.from({ length: K }, (_, i) => {
    const a = i * 2.39996 + rand() * 0.4, rad = K === 1 ? 0 : spread * Math.sqrt((i + 0.5) / K);
    // spread wider across the screen than up and down, then turn into ground coordinates
    const sx = Math.cos(a) * rad * 1.5, sy = Math.sin(a) * rad * 0.75;
    return { x: (sx + sy) * Math.SQRT1_2, y: (sy - sx) * Math.SQRT1_2 };
  });
  const cluster = isles.map((_, i) => i % K);
  const outlier = n >= 5 ? n - 1 : -1;
  const off: P[] = isles.map((_, i) => ({ x: centres[cluster[i]].x + (rand() * 2 - 1) * 8, y: centres[cluster[i]].y + (rand() * 2 - 1) * 8 }));
  // island centres in own space so offsets act on their middle
  const mid = isles.map((s) => ({ x: s.circles.reduce((a, c) => a + c.c.x, 0) / s.circles.length, y: s.circles.reduce((a, c) => a + c.c.y, 0) / s.circles.length }));
  const gapBetween = (i: number, j: number) => {
    let g = Infinity;
    for (const a of isles[i].circles) for (const b of isles[j].circles) {
      const d = Math.hypot(a.c.x - mid[i].x + off[i].x - (b.c.x - mid[j].x + off[j].x), a.c.y - mid[i].y + off[i].y - (b.c.y - mid[j].y + off[j].y));
      g = Math.min(g, d - a.r - b.r);
    }
    return g;
  };
  for (let it = 0; it < 200; it++) {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const want = i === outlier || j === outlier ? 8 : cluster[i] === cluster[j] ? 3.5 : 6;
      const g = gapBetween(i, j);
      if (g >= want) continue;
      let dx = off[j].x - off[i].x, dy = off[j].y - off[i].y;
      const d = Math.hypot(dx, dy) || 1;
      dx /= d; dy /= d;
      const push = (want - g) * 0.35;
      off[i].x -= dx * push; off[i].y -= dy * push; off[j].x += dx * push; off[j].y += dy * push;
    }
    for (let i = 0; i < n; i++) {
      if (i === outlier) continue;
      const c = centres[cluster[i]];
      off[i].x += (c.x - off[i].x) * 0.01; off[i].y += (c.y - off[i].y) * 0.01;
    }
  }
  return off.map((o, i) => {
    const p = { x: o.x - mid[i].x, y: o.y - mid[i].y };
    const h = H(p);
    return { dq: h.q, dr: h.r };
  });
}

/* ---------- map ---------- */

export function generateMap(params: GenParams): MapData {
  const { seed } = params;
  const count = Math.max(1, Math.min(12, Math.round(params.courses)));
  const rand = rng(seed);
  const tempNoise = createNoise2D(rng(seed + 5));
  const courses = Array.from({ length: count }, (_, i) => buildCourse(i, rng(seed * 31 + i * 7 + 1)));
  void rand;

  const isles = courses.map((c, i) => generateIsland(c.levels, seed * 131 + i * 17 + 3, 0.5));
  const offsets = arrange(isles, seed);
  const placed: Placed[] = isles.map((isl, i) => ({ isl, ...offsets[i], T0: 0.5 }));
  // base temperature from a smooth archipelago-wide field, sampled at each island's position
  const T0s = placed.map((p, i) => clamp(0.52 + 0.3 * tempNoise(p.dq * 0.03 + 3, p.dr * 0.03) + 0.22 * (rng(seed + i * 5 + 2)() * 2 - 1)));
  // regenerate with the final base temperature (placement does not depend on climate)
  const final = courses.map((c, i) => generateIsland(c.levels, seed * 131 + i * 17 + 3, T0s[i]));

  const tiles: Tile[] = [];
  const byKey = new Map<string, number>();
  const levelTile = new Map<string, number>();
  const roads: RoadPath[] = [];
  const allLevels: Level[] = [];
  const progress: ProgressByLevel = {};

  final.forEach((isl, i) => {
    const { dq, dr } = offsets[i];
    for (const lt of [...isl.tiles.values()].sort((a, b) => a.hex.r - b.hex.r || a.hex.q - b.hex.q)) {
      const h = { q: lt.hex.q + dq, r: lt.hex.r + dr };
      const px = toPixel(h, HEX_SIZE);
      const idx = tiles.length;
      byKey.set(key(h), idx);
      tiles.push({ index: idx, hex: h, x: px.x, z: px.y, step: lt.step, height: lt.step * STEP_HEIGHT, biome: lt.biome, coast: false, landmass: i, levelId: lt.levelId, shore: lt.shore });
      if (lt.levelId) levelTile.set(lt.levelId, idx);
    }
    allLevels.push(...courses[i].levels);
    Object.assign(progress, progressFor(courses[i].levels, params.progressPct[i] ?? 0));
    for (const r of isl.roads) {
      const idxs = r.hexes.map((h) => byKey.get(key({ q: h.q + dq, r: h.r + dr }))!);
      roads.push({ from: r.from, to: r.to, tiles: idxs });
    }
  });
  for (const t of tiles) t.coast = neighbors(t.hex).some((nb) => !byKey.has(key(nb)));

  const available = new Set<string>();
  for (const l of allLevels) if (l.requires.every((r) => progress[r]?.done)) available.add(l.id);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const t of tiles) { minX = Math.min(minX, t.x); maxX = Math.max(maxX, t.x); minZ = Math.min(minZ, t.z); maxZ = Math.max(maxZ, t.z); }
  const m = HEX_SIZE * 4;
  const island: Island = { id: "archipelago", title: "Study archipelago", subtitle: `${count} courses`, levels: allLevels };
  const result: MapData = {
    tiles, byKey, island,
    courses: courses.map((c) => ({ id: c.id, title: c.title, levelIds: c.levels.map((l) => l.id) })),
    progress, available, levelTile, roads, ships: NOTES, fogZones: [],
    bounds: { minX: minX - m, maxX: maxX + m, minZ: minZ - m, maxZ: maxZ + m },
  };
  applyFog(result, params.fogPct ?? 0);
  return result;
}

/**
 * Hide the last `pct` percent of every course's chapters in mist: they exist but are not generated yet. Updates
 * `map.fogged` and `map.fogZones` (the first chapter of a course always stays visible). Call `Mist.setHexRegion` and
 * rebuild the markers afterwards when changing it at runtime.
 */
export function applyFog(map: MapData, pct: number) {
  const fogged = new Set<string>();
  const zones: MapData["fogZones"] = [];
  for (const c of map.courses ?? []) {
    const k = Math.min(c.levelIds.length - 1, Math.round((Math.max(0, Math.min(100, pct)) / 100) * c.levelIds.length));
    for (const id of c.levelIds.slice(c.levelIds.length - k)) {
      fogged.add(id);
      const t = map.tiles[map.levelTile.get(id)!];
      if (t) {
        // a solid, thinner bank plus a dense drifting veil on top of it: reads as one soft cloud over the stretch
        zones.push({ x: t.x, z: t.z, radius: 15, peak: 0.93, core: 0.6 });
        zones.push({ x: t.x, z: t.z, radius: 15, core: 0.6, veil: true });
      }
    }
  }
  map.fogged = fogged;
  map.fogZones = zones;
}

void DIRS;
