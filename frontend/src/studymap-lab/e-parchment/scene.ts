// Pure geometry for the parchment map (no JSX). Reads shared core only.
import { layoutIsland, bounds } from "../core/layout";
import { TOPICS, COURSES, stateOf, type Topic, type TileState } from "../core/data";
import { toPixel, distance, key, type Hex } from "../core/hex";
import { rng, hashStr } from "../core/rng";

export const S = 80;                       // hex circumradius in sheet px
const island = layoutIsland(TOPICS);
const bb = bounds(island, S);
const SEA = 120, FRAME = 70, INNER = 84, BAND = 160;
const islandW = bb.maxX - bb.minX, islandH = bb.maxY - bb.minY;
export const W = Math.round(islandW + 2 * SEA + 2 * INNER);
export const H = Math.round(INNER + BAND + islandH + 2 * SEA + INNER);
export const seaTop = INNER + BAND;
const ox = INNER + SEA - bb.minX, oy = seaTop + SEA - bb.minY;
export const P = (h: Hex) => { const p = toPixel(h, S); return { x: p.x + ox, y: p.y + oy }; };
export const frame = { outer: [FRAME, FRAME, W - FRAME, H - FRAME], inner: [INNER, INNER, W - INNER, H - INNER] };

export const byId = new Map(TOPICS.map((t) => [t.id, t]));
export const stateById = new Map(TOPICS.map((t) => [t.id, stateOf(t, byId)]));
export const courseTitle = new Map(COURSES.map((c) => [c.id as string, c.title]));
export const leadsTo = (id: string) => TOPICS.filter((t) => t.prereqs.includes(id));

export type Node = { topic: Topic; state: TileState; x: number; y: number; i: number };
export const nodes: Node[] = island.placed.map((p, i) => ({ topic: p.topic, state: stateById.get(p.topic.id)!, ...P(p.hex), i: hashStr(p.topic.id) % 4 }));
export const nodeById = new Map(nodes.map((n) => [n.topic.id, n]));

// land hexes: topics + filler, each assigned to the course of its nearest topic hex
const landHexes: Hex[] = [...island.placed.map((p) => p.hex), ...island.filler];
const courseOf = (h: Hex) => {
  let best = island.placed[0], bd = Infinity;
  for (const p of island.placed) { const d = distance(h, p.hex) + (p.hex.q === h.q && p.hex.r === h.r ? -1 : 0); if (d < bd) { bd = d; best = p; } }
  return best.topic.course;
};
export const regions = COURSES.map((c) => {
  const hs = landHexes.filter((h) => courseOf(h) === c.id).map(P);
  const topicPts = nodes.filter((n) => n.topic.course === c.id);
  const cx = topicPts.reduce((s, n) => s + n.x, 0) / topicPts.length, cy = topicPts.reduce((s, n) => s + n.y, 0) / topicPts.length;
  const xs = topicPts.map((n) => n.x);
  return { id: c.id as string, title: c.title, pts: hs, cx, cy, lx: cx, ly: cy, rot: 0, width: Math.max(...xs) - Math.min(...xs) + 2 * S };
});
// label anchor: walk outward from the island centre through the region centroid, stop just past the coast
const allPts = regions.flatMap((r) => r.pts);
for (const r of regions) {
  const cx0 = allPts.reduce((a, p) => a + p.x, 0) / allPts.length, cy0 = allPts.reduce((a, p) => a + p.y, 0) / allPts.length;
  let dx = r.cx - cx0, dy = (r.cy - cy0) * 1.0; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
  let t = 0;
  for (let k = 0; k < 400; k++) { const x = r.cx + dx * k * 8, y = r.cy + dy * k * 8; if (allPts.some((p) => Math.hypot(p.x - x, p.y - y) < S * 1.05)) t = k * 8; }
  r.lx = r.cx + dx * (t + S * 1.7); r.ly = r.cy + dy * (t + S * 1.7);
  let rot = (Math.atan2(dx, -dy) * 180) / Math.PI; if (rot > 90) rot -= 180; if (rot < -90) rot += 180;
  r.rot = Math.max(-80, Math.min(80, rot));
  r.lx = Math.max(INNER + 120, Math.min(W - INNER - 120, r.lx)); r.ly = Math.max(seaTop + 60, Math.min(H - INNER - 60, r.ly));
}
export const landPts = landHexes.map(P);
export const allCircles = landPts;
const distToLand = (x: number, y: number) => Math.min(...landPts.map((p) => Math.hypot(p.x - x, p.y - y)));

// recommended route: edges from a solid prerequisite to a topic being learned / ready
export type Road = { a: Node; b: Node; d: string; rec: boolean; locked: boolean };
function roadPath(a: Node, b: Node) {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
  const sx = a.x + ux * S * 0.4, sy = a.y + uy * S * 0.4, ex = b.x - ux * S * 0.4, ey = b.y - uy * S * 0.4;
  const off = ((hashStr(a.topic.id + b.topic.id) % 100) / 100 - 0.5) * S * 0.9;
  const mx = (sx + ex) / 2 - uy * off, my = (sy + ey) / 2 + ux * off;
  return `M${sx.toFixed(1)} ${sy.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
}
export const roads: Road[] = island.roads.map((r) => {
  const a = nodeById.get(r.a)!, b = nodeById.get(r.b)!;
  const rec = a.topic.mastery >= 0.5 && (b.state === "frontier" || (b.state === "learning" && b.topic.mastery < 0.5));
  return { a, b, d: roadPath(a, b), rec, locked: b.state === "locked" };
});

// decor
export type Decor = { x: number; y: number; kind: "forest" | "mountain" | "tuft" | "tree"; seed: number; n?: number };
export const decor: Decor[] = (() => {
  const out: Decor[] = [];
  for (const h of island.filler) {
    const p = P(h), r = rng(hashStr(key(h)))(); const seed = Math.floor(r * 1000);
    if (r < 0.42) out.push({ x: p.x, y: p.y + 14, kind: "forest", seed, n: 8 });
    else if (r < 0.68) out.push({ x: p.x, y: p.y + 14, kind: "mountain", seed });
    else out.push({ x: p.x, y: p.y + 6, kind: "tuft", seed });
  }
  for (const n of nodes) {
    const r = rng(hashStr(n.topic.id))();
    if (n.state !== "locked") { out.push({ x: n.x - 44, y: n.y + 14, kind: "tree", seed: 0 }); if (r > 0.4) out.push({ x: n.x + 46, y: n.y + 20, kind: "tree", seed: 1 }); }
  }
  return out.sort((a, b) => a.y - b.y);
})();

// sea
export const seaWaves = (() => {
  const r = rng(11), out: { x: number; y: number }[] = [];
  for (let k = 0; k < 900 && out.length < 150; k++) {
    const x = INNER + 30 + r() * (W - 2 * INNER - 60), y = seaTop + 40 + r() * (H - seaTop - INNER - 70);
    if (distToLand(x, y) > S * 1.9) out.push({ x, y });
  }
  return out;
})();
const cxI = ox + (bb.minX + bb.maxX) / 2, cyI = oy + (bb.minY + bb.maxY) / 2;
function seaPoint(deg: number, minD = S * 1.9) {
  const a = (deg * Math.PI) / 180;
  for (let rad = 80; rad < 2000; rad += 12) {
    const x = cxI + Math.cos(a) * rad * 1.15, y = cyI + Math.sin(a) * rad;
    if (x > INNER + 70 && x < W - INNER - 70 && y > seaTop + 60 && y < H - INNER - 60 && distToLand(x, y) > minD) return { x, y };
  }
  return { x: cxI, y: cyI };
}
export const ships = [200, 330, 40, 120, 250].map((d, i) => ({ ...seaPoint(d), s: 0.8 + (i % 3) * 0.12, flip: i % 2 === 0 }));
export const serpent = seaPoint(80, S * 2.4);

// torn sheet outline
export const tornPath = (() => {
  const r = rng(9), m = 20;
  // tiny smooth value noise (own code; avoids a dev-server dep re-optimisation)
  const hv = (i: number, j: number) => rng(((i * 73856093) ^ (j * 19349663) ^ 5) >>> 0)() * 2 - 1;
  const n2 = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return hv(i, j) * (1 - u) * (1 - v) + hv(i + 1, j) * u * (1 - v) + hv(i, j + 1) * (1 - u) * v + hv(i + 1, j + 1) * u * v;
  };
  const pts: string[] = [];
  const j = (x: number, y: number, nx: number, ny: number) => {
    const o = n2(x * 0.01, y * 0.01) * 10 + (r() - 0.5) * 6;
    const big = Math.max(0, n2(x * 0.0035 + 9, y * 0.0035)) * 22;
    return `${(x + nx * (o + big)).toFixed(1)},${(y + ny * (o + big)).toFixed(1)}`;
  };
  for (let x = m; x < W - m; x += 12) pts.push(j(x, m, 0, 1));
  for (let y = m; y < H - m; y += 12) pts.push(j(W - m, y, -1, 0));
  for (let x = W - m; x > m; x -= 12) pts.push(j(x, H - m, 0, -1));
  for (let y = H - m; y > m; y -= 12) pts.push(j(m, y, 1, 0));
  return "M" + pts.join("L") + "Z";
})();

// river: wobbly north-south ribbon across the island with a bridge near the middle
export const river = (() => {
  const ys = landPts.map((p) => p.y), y0 = Math.min(...ys) + S * 0.6, y1 = Math.max(...ys) + S * 1.4;
  const r = rng(77), pts: { x: number; y: number }[] = [];
  const n = 9;
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push({ x: cxI + S * 1.1 + Math.sin(t * 5.2 + 0.6) * S * 1.5 + (r() - 0.5) * S * 0.5 - t * S * 0.8, y: y0 + (y1 - y0) * t }); }
  let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) { const m = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 }; d += ` Q${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${m.x.toFixed(1)} ${m.y.toFixed(1)}`; }
  const b = pts[Math.floor(n * 0.55)];
  return { d, bridge: b };
})();
