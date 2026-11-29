import { disk, distance, key, ring, toPixel, type Hex } from "../studymap-lab/core/hex";
import { rng } from "../studymap-lab/core/rng";
import { HEX_SIZE, STEP_HEIGHT } from "../studymap-lab/f-isles/constants";
import { layoutArchipelago, mergePieces, type CourseSpec, type IslandPiece } from "../studymap-lab/f-isles/data/generateMap";
import type { Biome, Level, MapData, Tile } from "../studymap-lab/f-isles/data/types";

export type HeroTarget = "login" | "signup";

/**
 * The hero scene as engine map data: one piece with the two pedestal hexes and the land each of them grows into,
 * plus a few ordinary generated islands that rise in the background once a hex is chosen.
 */
export interface HeroLayout {
  map: MapData;
  pieces: IslandPiece[];
  hero: IslandPiece;
  /** Local tile index (in `hero.map`) of each pedestal hex. */
  hex: Record<HeroTarget, number>;
  /** Local indices of the tiles that rise around each pedestal when it grows, with their ring (1, 2, 3...). */
  growth: Record<HeroTarget, { tile: number; ring: number }[]>;
  background: IslandPiece[];
  /** Level ids of the two pedestal houses. */
  level: Record<HeroTarget, string>;
}

const HERO_ID = "hero";
const LEVEL: Record<HeroTarget, string> = { login: "hero/login", signup: "hero/signup" };
/** Pedestal height steps: the hex behind stands one step taller so it reads over the front one. */
const PEDESTAL_STEP: Record<HeroTarget, number> = { login: 2, signup: 3 };
const GROW_RADIUS = 3;

/** Camera azimuth the scene is laid out for (View.theta default). */
const THETA = 0.25 * Math.PI;

/** Background islands: ordinary courses with a few levels, so they carry houses, roads and trees like the map. */
const BACKGROUND: CourseSpec[] = [
  { id: "bg-a", title: "", levels: chain("bg-a", 3) },
  { id: "bg-b", title: "", levels: chain("bg-b", 2) },
  { id: "bg-c", title: "", levels: chain("bg-c", 2) },
  { id: "bg-d", title: "", levels: chain("bg-d", 3) },
];

function chain(course: string, n: number): Level[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `${course}/l${i}`, kind: "topic" as const, title: "", summary: "", plannedMin: 0, course,
    requires: i ? [`${course}/l${i - 1}`] : [],
  }));
}

const SZ = 1 / Math.sqrt(3);

/** The ring-2 hex whose direction is closest to `want` (radians in the x/z plane). */
function hexToward(want: number): Hex {
  let best = ring({ q: 0, r: 0 }, 2)[0], bestD = Infinity;
  for (const h of ring({ q: 0, r: 0 }, 2)) {
    const p = toPixel(h, HEX_SIZE);
    const d = Math.abs(Math.atan2(Math.sin(Math.atan2(p.y, p.x) - want), Math.cos(Math.atan2(p.y, p.x) - want)));
    if (d < bestD) { bestD = d; best = h; }
  }
  return best;
}

export function buildHeroLayout(seed = 7): HeroLayout {
  const rand = rng(seed * 977 + 5);
  const centre: Record<HeroTarget, Hex> = { login: { q: 0, r: 0 }, signup: { q: 0, r: 0 } };
  // "behind" is away from the camera; nudge it a little to the right of the screen so both houses show
  const away = Math.atan2(-Math.cos(THETA), -Math.sin(THETA));
  // (screen right on the ground is at -45deg, "away" at -135deg: adding turns towards the right)
  centre.signup = hexToward(away + 0.35);

  // every hex within reach of a pedestal belongs to the pedestal it is nearer to (ties stay water)
  const owner = new Map<string, { target: HeroTarget; ring: number; hex: Hex }>();
  for (const target of ["login", "signup"] as const) {
    const other = target === "login" ? "signup" : "login";
    for (const h of disk(centre[target], GROW_RADIUS)) {
      const d = distance(h, centre[target]);
      if (d === 0 || distance(h, centre[other]) <= d) continue;
      // the outer ring is ragged so the grown island has a coastline of its own
      if (d === GROW_RADIUS && rand() < 0.5) continue;
      owner.set(key(h), { target, ring: d, hex: h });
    }
  }

  const tiles: Tile[] = [];
  const growth: HeroLayout["growth"] = { login: [], signup: [] };
  const hexIndex: Record<HeroTarget, number> = { login: 0, signup: 6 };
  const landOf = (target: HeroTarget) => new Set([key(centre[target]), ...[...owner].filter(([, o]) => o.target === target).map(([k]) => k)]);
  const land: Record<HeroTarget, Set<string>> = { login: landOf("login"), signup: landOf("signup") };
  /** Hex steps to the water of the grown island. */
  const shore = (h: Hex, target: HeroTarget) => {
    for (let d = 0; d < 4; d++) if (ring(h, d + 1).some((n) => !land[target].has(key(n)))) return d;
    return 4;
  };
  const make = (index: number, h: Hex, step: number, biome: Biome, target: HeroTarget, levelId?: string): Tile => {
    const p = toPixel(h, HEX_SIZE);
    const s = shore(h, target);
    return { index, hex: h, x: p.x, z: p.y, step, height: step * STEP_HEIGHT, biome, coast: s === 0, landmass: 0, levelId, shore: Math.max(s, levelId ? 2 : 0) };
  };

  // Buildings face (index % 6) * 60deg + 0.4 rad without roads: slots 0 and 6 turn the doors towards the camera
  const order: { target: HeroTarget; ring: number; hex: Hex }[] = [...owner.values()].sort((a, b) => a.ring - b.ring || a.hex.q - b.hex.q || a.hex.r - b.hex.r);
  const slots: (Tile | null)[] = new Array(order.length + 2).fill(null);
  slots[hexIndex.login] = make(hexIndex.login, centre.login, PEDESTAL_STEP.login, "meadow", "login", LEVEL.login);
  slots[hexIndex.signup] = make(hexIndex.signup, centre.signup, PEDESTAL_STEP.signup, "meadow", "signup", LEVEL.signup);
  let next = 0;
  for (const o of order) {
    while (slots[next]) next++;
    const base = PEDESTAL_STEP[o.target] - o.ring;
    const step = Math.max(1, base + (rand() < 0.3 ? 1 : 0));
    const s = shore(o.hex, o.target);
    const leafy = o.target === "login" ? (rand() < 0.55 ? "forest" : "meadow") : rand() < 0.6 ? "pines" : "meadow";
    const biome: Biome = s === 0 && rand() < 0.25 ? "sand" : leafy;
    slots[next] = make(next, o.hex, step, biome, o.target);
    growth[o.target].push({ tile: next, ring: o.ring });
  }
  for (const t of slots) tiles.push(t!);

  const levels: Level[] = (["login", "signup"] as const).map((target) => ({
    id: LEVEL[target], kind: "exercise", title: target === "login" ? "Log in" : "Sign up", summary: "", plannedMin: 0, requires: [], course: HERO_ID,
  }));
  const byKey = new Map(tiles.map((t) => [key(t.hex), t.index]));
  const xs = tiles.map((t) => t.x), zs = tiles.map((t) => t.z), m = HEX_SIZE * 4;
  const heroMap: MapData = {
    tiles, byKey, roads: [], ships: [], fogZones: [], progress: {}, available: new Set(),
    levelTile: new Map([[LEVEL.login, hexIndex.login], [LEVEL.signup, hexIndex.signup]]),
    island: { id: HERO_ID, title: "", subtitle: "", levels },
    courses: [{ id: HERO_ID, title: "", levelIds: levels.map((l) => l.id) }],
    bounds: { minX: Math.min(...xs) - m, maxX: Math.max(...xs) + m, minZ: Math.min(...zs) - m, maxZ: Math.max(...zs) + m },
  };
  const hero: IslandPiece = {
    id: HERO_ID, title: "", levels, dq: 0, dr: 0, T0: 0.5, map: heroMap, start: 0, liftBase: -1,
    // islands keep a gap to these circles (hex-width units); small circles let the background come closer
    circles: tiles.map((t) => ({ c: toPixel(t.hex, SZ), r: -1.2 })),
    signature: levels.map((l) => `${l.id}:${l.kind}:${l.requires.join("+")}`).join("|"),
  };
  const { pieces } = layoutArchipelago([{ id: HERO_ID, title: "", levels }, ...BACKGROUND], seed, [hero]);
  const map = mergePieces(pieces);
  // the background looks lived in: the first level of each island is finished (flag), the rest are open (lanterns)
  map.progress[LEVEL.login] = { reading: 1, answered: 1, total: 1, firstTry: 1, done: true };
  map.available.add(LEVEL.signup);
  for (const c of BACKGROUND) c.levels.forEach((l, i) => {
    map.available.add(l.id);
    if (i === 0) map.progress[l.id] = { reading: 1, answered: 1, total: 1, firstTry: 1, done: true };
  });
  return { map, pieces, hero: pieces[0], hex: hexIndex, growth, background: pieces.slice(1), level: LEVEL };
}
