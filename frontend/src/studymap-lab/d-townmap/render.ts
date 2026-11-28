import { createNoise2D } from "./noise";
import { COURSES, TOPICS, Topic, TileState, stateOf } from "../core/data";
import { layoutIsland, bounds } from "../core/layout";
import { fromPixel, key, toPixel } from "../core/hex";
import { rng, hashStr } from "../core/rng";
import * as A from "./art";

const DEMO = typeof location !== "undefined" && new URLSearchParams(location.search).has("demo");
// ?demo bumps one topic so that frontier tiles (lantern markers) exist; the sample data has none.
export const topics: Topic[] = TOPICS.map((t) => (DEMO && (t.id === "ml-logreg" || t.id === "la-svd") ? { ...t, mastery: 0.7, levelsDone: Math.round(0.7 * t.levels) } : DEMO && t.id === "p-mle" ? { ...t, title: "Maximum a posteriori and likelihood estimation in practice" } : t));
export const S = 64;      // hex circumradius in world units
export const RES = 2;     // canvas pixels per world unit

export type Tile = {
  i: number; c: { x: number; y: number }; topic?: Topic; state?: TileState; kind: "topic" | "filler"; forest: boolean;
};
export type Road = { a: string; b: string; pts: { x: number; y: number }[]; tier: "paved" | "trail" | "faint" };
export type Model = {
  W: number; H: number; minX: number; minY: number;
  tiles: Tile[]; byTopic: Map<string, Tile>; roads: Road[];
  ownerAt: (x: number, y: number) => number;
  radiusOf: (t: Tile) => number[]; // blob outline radii (48 angles)
  canvas: HTMLCanvasElement;
  lanterns: { x: number; y: number }[];
  landBox: { x0: number; y0: number; x1: number; y1: number };
};

const mk = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = Math.ceil(w); c.height = Math.ceil(h); return c; };

function boxBlur(src: Float32Array, w: number, h: number, r: number, iters = 2) {
  let a = src, b = new Float32Array(src.length);
  for (let it = 0; it < iters; it++) {
    for (let y = 0; y < h; y++) { // horizontal
      let acc = 0; const o = y * w;
      for (let x = -r; x <= r; x++) acc += a[o + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        b[o + x] = acc / (2 * r + 1);
        acc += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) { // vertical
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = acc / (2 * r + 1);
        acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}

const hex2rgb = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const COURSE_GRASS: Record<string, string> = { ml: "#7b9440", prob: "#9a9c46", la: "#6c9a5c" };

export function build(): Model {
  const byId = new Map(topics.map((t) => [t.id, t]));
  const island = layoutIsland(topics);
  const bd = bounds(island, S), pad = S * 2.2;
  const minX = Math.floor(bd.minX - pad), minY = Math.floor(bd.minY - pad);
  const W = Math.ceil(bd.maxX + pad - minX), H = Math.ceil(bd.maxY + pad - minY);
  const R = rng(1234);

  // ---- tiles
  const tiles: Tile[] = [], idx = new Map<string, number>(), byTopic = new Map<string, Tile>();
  for (const p of island.placed) {
    const t: Tile = { i: tiles.length, c: toPixel(p.hex, S), topic: p.topic, state: stateOf(p.topic, byId), kind: "topic", forest: false };
    idx.set(key(p.hex), t.i); tiles.push(t); byTopic.set(p.topic.id, t);
  }
  island.filler.forEach((h, k) => {
    const t: Tile = { i: tiles.length, c: toPixel(h, S), kind: "filler", forest: rng(hashStr("f" + k))() < 0.62 };
    idx.set(key(h), t.i); tiles.push(t);
  });

  // ---- owner grid with domain warp (hex edges dissolve into organic territories)
  const nA = createNoise2D(rng(11)), nB = createNoise2D(rng(12)), nC = createNoise2D(rng(13)), nD = createNoise2D(rng(14));
  const owner = new Int16Array(W * H);
  const f1 = 1 / (S * 1.15), f2 = 1 / 17;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = minX + i, y = minY + j;
    const wx = x + S * 0.42 * nA(x * f1, y * f1) + 7 * nC(x * f2, y * f2);
    const wy = y + S * 0.42 * nB(x * f1, y * f1) + 7 * nD(x * f2, y * f2);
    owner[j * W + i] = idx.get(key(fromPixel(wx, wy, S))) ?? -1;
  }
  const ownerAt = (x: number, y: number) => {
    const i = Math.round(x - minX), j = Math.round(y - minY);
    return i < 0 || j < 0 || i >= W || j >= H ? -1 : owner[j * W + i];
  };

  // ---- smooth land mask + colour map
  const n = W * H;
  let mask: Float32Array = new Float32Array(n);
  for (let k = 0; k < n; k++) mask[k] = owner[k] >= 0 ? 1 : 0;
  mask = boxBlur(mask, W, H, 5, 2);
  const land = new Uint8Array(n); for (let k = 0; k < n; k++) land[k] = mask[k] > 0.5 ? 1 : 0;
  const isLand = (x: number, y: number) => {
    const i = Math.round(x - minX), j = Math.round(y - minY);
    return i >= 0 && j >= 0 && i < W && j < H && land[j * W + i] === 1;
  };

  const groundOf = (t: Tile) => {
    if (t.kind === "filler") return t.forest ? "#5d7d34" : "#86974a";
    let base = hex2rgb(COURSE_GRASS[t.topic!.course] ?? "#7b9440");
    const m = t.topic!.mastery, st = t.state!;
    if (st === "locked") return "#33482a";
    const mix = (c: [number, number, number], to: [number, number, number], a: number): [number, number, number] => [c[0] + (to[0] - c[0]) * a, c[1] + (to[1] - c[1]) * a, c[2] + (to[2] - c[2]) * a];
    base = mix(base, [112, 156, 62], m * 0.55);            // lusher with mastery
    if (st === "frontier") base = mix(base, [168, 160, 84], 0.3); // dry meadow awaiting a settlement
    return "#" + base.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  };
  const ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const gcache = tiles.map((t) => hex2rgb(groundOf(t)));
  for (let k = 0; k < n; k++) if (owner[k] >= 0) { const g = gcache[owner[k]]; ch[0][k] = g[0]; ch[1][k] = g[1]; ch[2][k] = g[2]; }
  const wgt = new Float32Array(n); for (let k = 0; k < n; k++) wgt[k] = owner[k] >= 0 ? 1 : 0;
  for (const a of ch) boxBlur(a, W, H, 12, 2);
  boxBlur(wgt, W, H, 12, 2);

  // ---- canvases
  const cv = mk(W * RES, H * RES), c = cv.getContext("2d")!;
  const world = (g: CanvasRenderingContext2D) => g.setTransform(RES, 0, 0, RES, -minX * RES, -minY * RES);
  const small = (draw: (img: ImageData) => void) => { const s = mk(W, H); const g = s.getContext("2d")!; const img = g.createImageData(W, H); draw(img); g.putImageData(img, 0, 0); return s; };
  const inkSil = small((img) => { for (let k = 0; k < n; k++) if (land[k]) { const o = k * 4; img.data[o] = 27; img.data[o + 1] = 22; img.data[o + 2] = 18; img.data[o + 3] = 255; } });
  const fillSil = small((img) => {
    for (let k = 0; k < n; k++) if (land[k]) {
      const o = k * 4, w = Math.max(wgt[k], 0.05);
      img.data[o] = ch[0][k] / w; img.data[o + 1] = ch[1][k] / w; img.data[o + 2] = ch[2][k] / w; img.data[o + 3] = 255;
    }
  });

  // ---- water
  world(c);
  const wg = c.createLinearGradient(0, minY, W, minY + H);
  wg.addColorStop(0, "#4a8aae"); wg.addColorStop(1, "#33698a");
  c.fillStyle = wg; c.fillRect(minX, minY, W, H);
  const nW = createNoise2D(rng(21));
  for (let i = 0; i < 2600; i++) { // deep/light patches
    const x = minX + R() * W, y = minY + R() * H, v = nW(x / 90, y / 90);
    c.fillStyle = v > 0 ? "rgba(120,185,205,.07)" : "rgba(20,60,95,.09)";
    c.beginPath(); c.ellipse(x, y, 14 + R() * 30, 6 + R() * 12, R() * 3, 0, 7); c.fill();
  }
  // shallows: blurred silhouette
  c.save(); c.filter = "blur(10px)"; c.globalAlpha = 0.55; c.translate(0, 0);
  c.drawImage(tint(inkSil, "#8ec8d2"), minX, minY, W, H); c.restore();
  c.save(); c.filter = "blur(5px)"; c.globalAlpha = 0.4;
  c.drawImage(tint(inkSil, "#0f2a40"), minX + 4, minY + 7, W, H); c.restore();
  // ripples
  c.lineCap = "round";
  for (let i = 0; i < 700; i++) {
    const x = minX + R() * W, y = minY + R() * H; if (isLand(x, y)) continue;
    c.strokeStyle = R() < 0.6 ? "rgba(200,235,240,.45)" : "rgba(20,60,95,.3)"; c.lineWidth = 1 + R();
    c.beginPath(); c.arc(x, y, 5 + R() * 9, 3.6, 4.9); c.stroke();
  }

  // ---- ink outline (dilated silhouette), land colour
  c.setTransform(1, 0, 0, 1, 0, 0);
  const rr = 2.3 * RES;
  for (let a = 0; a < 6.283; a += 0.4) c.drawImage(inkSil, 0, 0, W, H, Math.cos(a) * rr, Math.sin(a) * rr, W * RES, H * RES);
  c.drawImage(fillSil, 0, 0, W, H, 0, 0, W * RES, H * RES);
  world(c);

  // grass mottling (only on land)
  const gl = mk(W * RES, H * RES), g2 = gl.getContext("2d")!; world(g2);
  const nM = createNoise2D(rng(31));
  for (let i = 0; i < 12000; i++) {
    const x = minX + R() * W, y = minY + R() * H; if (!isLand(x, y)) continue;
    const v = nM(x / 38, y / 38) + (R() - 0.5) * 0.7;
    g2.fillStyle = v > 0.15 ? `rgba(215,225,120,${0.07 + R() * 0.07})` : v < -0.25 ? `rgba(30,55,12,${0.08 + R() * 0.08})` : `rgba(150,170,70,.06)`;
    g2.beginPath(); g2.ellipse(x, y, 5 + R() * 15, 4 + R() * 10, R() * 3, 0, 7); g2.fill();
  }
  g2.lineCap = "round";
  for (let i = 0; i < 6000; i++) { // tufts
    const x = minX + R() * W, y = minY + R() * H; if (!isLand(x, y)) continue;
    g2.strokeStyle = R() < 0.5 ? "rgba(35,60,15,.5)" : "rgba(200,220,110,.55)"; g2.lineWidth = 0.9;
    g2.beginPath(); g2.moveTo(x - 1.5, y); g2.lineTo(x - 2.2, y - 3); g2.moveTo(x, y); g2.lineTo(x, y - 3.6); g2.moveTo(x + 1.5, y); g2.lineTo(x + 2.2, y - 3); g2.stroke();
  }
  c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(gl, 0, 0); world(c);

  // ---- roads
  const roads: Road[] = [];
  const nR = createNoise2D(rng(41));
  for (const r of island.roads) {
    const A0 = byTopic.get(r.a)!, B0 = byTopic.get(r.b)!, ta = byId.get(r.a)!;
    const tier: Road["tier"] = ta.mastery >= 0.85 ? "paved" : ta.mastery > 0 ? "trail" : "faint";
    const dx = B0.c.x - A0.c.x, dy = B0.c.y - A0.c.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
    const ctrl: { x: number; y: number }[] = [A0.c];
    const seg = Math.max(2, Math.round(len / 38));
    for (let s = 1; s < seg; s++) {
      const t = s / seg, off = nR(A0.c.x * 0.01 + t * 3, B0.c.y * 0.01 + s) * S * 0.28;
      ctrl.push({ x: A0.c.x + dx * t + nx * off, y: A0.c.y + dy * t + ny * off });
    }
    ctrl.push(B0.c);
    const pts: { x: number; y: number }[] = [];
    for (let s = 0; s < ctrl.length - 1; s++) {
      const p0 = ctrl[Math.max(0, s - 1)], p1 = ctrl[s], p2 = ctrl[s + 1], p3 = ctrl[Math.min(ctrl.length - 1, s + 2)];
      for (let t = 0; t < 1; t += 0.08) {
        const t2 = t * t, t3 = t2 * t, q = (a: number, b: number, cc: number, d: number) => 0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (-a + 3 * b - 3 * cc + d) * t3);
        pts.push({ x: q(p0.x, p1.x, p2.x, p3.x), y: q(p0.y, p1.y, p2.y, p3.y) });
      }
    }
    pts.push(B0.c);
    roads.push({ a: r.a, b: r.b, pts, tier });
  }
  const pathMask = mk(W, H), pm = pathMask.getContext("2d", { willReadFrequently: true })!;
  pm.setTransform(1, 0, 0, 1, -minX, -minY); pm.strokeStyle = "#000"; pm.fillStyle = "#000"; pm.lineCap = "round"; pm.lineJoin = "round";
  const width = (t: Road["tier"]) => (t === "paved" ? 13 : t === "trail" ? 8.5 : 4.5);
  const landPieces = (pts: { x: number; y: number }[]) => {
    const out: { x: number; y: number }[][] = []; let cur: { x: number; y: number }[] = [];
    for (const p of pts) { if (isLand(p.x, p.y)) cur.push(p); else { if (cur.length > 1) out.push(cur); cur = []; } }
    if (cur.length > 1) out.push(cur); return out;
  };
  const trace = (g: CanvasRenderingContext2D, pts: { x: number; y: number }[]) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); };
  const order: Road["tier"][] = ["faint", "trail", "paved"];
  for (const tier of order) for (const r of roads.filter((q) => q.tier === tier)) for (const pc of landPieces(r.pts)) {
    const w = width(tier);
    c.lineCap = "round"; c.lineJoin = "round";
    if (tier === "faint") {
      trace(c, pc); c.strokeStyle = "rgba(150,125,80,.55)"; c.lineWidth = w; c.setLineDash([7, 6]); c.stroke(); c.setLineDash([]);
    } else {
      trace(c, pc); c.strokeStyle = A.INK; c.lineWidth = w + 5; c.stroke();
      trace(c, pc); c.strokeStyle = tier === "paved" ? "#b3aa92" : "#a28d63"; c.lineWidth = w + 3; c.stroke();
      trace(c, pc); c.strokeStyle = tier === "paved" ? "#d3bf8e" : "#d0b27a"; c.lineWidth = w; c.stroke();
      trace(c, pc); c.strokeStyle = tier === "paved" ? "rgba(240,228,190,.5)" : "rgba(235,215,165,.55)"; c.lineWidth = w * 0.4; c.stroke();
    }
    trace(pm, pc); pm.lineWidth = w + 9; pm.stroke();
  }
  // path dressing: edge stones + cobbles / specks
  for (const r of roads) if (r.tier !== "faint") for (const pc of landPieces(r.pts)) {
    const w = width(r.tier);
    let carry = 0;
    for (let k = 1; k < pc.length; k++) {
      const p = pc[k - 1], q = pc[k], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      for (let s = carry; s < d; s += r.tier === "paved" ? 3.4 : 6) {
        const x = p.x + ux * s, y = p.y + uy * s;
        if (r.tier === "paved") {
          for (const side of [-1, 1]) { // stone edge
            const o = side * (w / 2 + 0.6) + (R() - 0.5) * 1.2;
            A.cobble(c, x - uy * o, y + ux * o, R, 1.15);
          }
          for (let q2 = 0; q2 < 4; q2++) { const o = (R() - 0.5) * (w - 3); A.cobble(c, x - uy * o, y + ux * o, R, 1); }
        } else if (R() < 0.7) {
          const o = (R() - 0.5) * w; c.fillStyle = R() < 0.5 ? "rgba(120,95,55,.55)" : "rgba(245,230,185,.6)";
          c.beginPath(); c.arc(x - uy * o, y + ux * o, 0.8 + R() * 1.1, 0, 7); c.fill();
          if (R() < 0.2) A.cobble(c, x - uy * (w / 2 + 0.5), y + ux * (w / 2 + 0.5), R, 0.9);
        }
        carry = s + (r.tier === "paved" ? 3.4 : 6) - d;
      }
    }
  }
  // plazas
  for (const t of tiles) if (t.kind === "topic" && t.state !== "locked") {
    const m = t.topic!.mastery, paved = m >= 0.85, rad = 8 + m * 6;
    c.fillStyle = A.INK; c.beginPath(); c.arc(t.c.x, t.c.y, rad + 2.6, 0, 7); c.fill();
    c.fillStyle = paved ? "#d9cba3" : "#d6bd8b"; c.beginPath(); c.arc(t.c.x, t.c.y, rad, 0, 7); c.fill();
    if (paved) for (let i = 0; i < 40; i++) { const a = R() * 6.283, d = Math.sqrt(R()) * rad; A.cobble(c, t.c.x + Math.cos(a) * d, t.c.y + Math.sin(a) * d, R, 1); }
    pm.beginPath(); pm.arc(t.c.x, t.c.y, rad + 5, 0, 7); pm.fill();
  }
  const pathAt = (x: number, y: number) => pm.getImageData(Math.round(x - minX), Math.round(y - minY), 1, 1).data[3] > 20;

  // ---- shoreline stones
  const edge: [number, number][] = [];
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const k = j * W + i; if (!land[k]) continue;
    if (!land[k - 1] || !land[k + 1] || !land[k - W] || !land[k + W]) edge.push([minX + i, minY + j]);
  }
  const grid = new Map<string, boolean>();
  const shuffled = edge.map((e) => [e, R()] as const).sort((a, b) => a[1] - b[1]).map((e) => e[0]);
  const stones: [number, number, number][] = [];
  for (const [x, y] of shuffled) {
    const gk = Math.floor(x / 6) + "," + Math.floor(y / 6);
    if (grid.has(gk)) continue; grid.set(gk, true);
    stones.push([x + (R() - 0.5) * 3, y + (R() - 0.5) * 3, 3 + R() * 3]);
  }
  stones.sort((a, b) => a[1] - b[1]);
  for (const [x, y, r] of stones) A.rock(c, x, y, r, R);
  let pier: { x: number; y: number } | null = null;
  { // pier: west-most coast cell of the middle band
    const cy0 = minY + H / 2; let best: [number, number] | null = null;
    for (const e of edge) if (Math.abs(e[1] - cy0) < H * 0.16 && (!best || e[0] < best[0])) best = e;
    if (best) pier = { x: best[0], y: best[1] };
  }

  // ---- props: buildings, trees, etc. (sorted by baseline y)
  type Item = { y: number; draw: () => void };
  const items: Item[] = [], blockers: { x: number; y: number; r: number }[] = [], lanterns: { x: number; y: number }[] = [];
  const free = (x: number, y: number, r: number, tile?: Tile, ignorePath = false) => {
    if (!isLand(x, y)) return false;
    if (tile && ownerAt(x, y) !== tile.i) return false;
    if (!ignorePath && pathAt(x, y)) return false;
    for (const b of blockers) if (Math.hypot(b.x - x, b.y - y) < r + b.r) return false;
    return true;
  };
  for (const t of tiles) {
    const tr = rng(hashStr(t.topic?.id ?? "f" + t.i));
    const pick = (maxR: number) => { const a = tr() * 6.283, d = Math.sqrt(tr()) * maxR; return { x: t.c.x + Math.cos(a) * d, y: t.c.y + Math.sin(a) * d }; };
    let nB = 0, tower = false, nField = 0, treeN = 0, treePal = A.GREEN, dense = false;
    if (t.kind === "filler") { treeN = t.forest ? 22 : 5; dense = t.forest; treePal = A.GREEN2; }
    else {
      const m = t.topic!.mastery;
      if (t.state === "locked") { treeN = 30; treePal = A.DARKF; dense = true; }
      else if (t.state === "frontier") { nField = 1; treeN = 7; }
      else { nB = m < 0.3 ? 1 : m < 0.55 ? 2 : m < 0.85 ? 4 : 5; tower = m >= 0.85; nField = m < 0.3 ? 1 : 0; treeN = m < 0.55 ? 10 : 8; }
    }
    // fields
    for (let f = 0; f < nField; f++) for (let a = 0; a < 40; a++) {
      const p = pick(S * 0.55), fw = 30, fh = 20;
      if (!free(p.x, p.y, 17, t) || !free(p.x + 12, p.y + 8, 5, t) || !free(p.x - 12, p.y - 8, 5, t)) continue;
      blockers.push({ x: p.x, y: p.y, r: 17 });
      const ang = tr() < 0.5 ? 0 : 1.5708, crop = t.topic!.mastery;
      items.push({ y: p.y - 100, draw: () => A.field(c, p.x, p.y, fw, fh, ang, crop, tr) }); break;
    }
    // buildings
    for (let b = 0; b < nB; b++) for (let a = 0; a < 120; a++) {
      const p = pick(S * 0.7), big = b === 0 && t.topic!.mastery > 0.55;
      const w = (big ? 46 : 34) + tr() * 12, h = (big ? 32 : 24) + tr() * 7;
      const ang = tr() < 0.55 ? 0 : tr() < 0.6 ? 1.5708 : (tr() - 0.5) * 0.7;
      const rad = Math.hypot(w, h) / 2 * 0.72;
      if (!free(p.x, p.y, rad, t)) continue;
      const cs = [[w / 2, h / 2], [-w / 2, h / 2], [w / 2, -h / 2], [-w / 2, -h / 2]].map(([ox, oy]) => ({ x: p.x + ox * Math.cos(ang) - oy * Math.sin(ang), y: p.y + ox * Math.sin(ang) + oy * Math.cos(ang) }));
      if (cs.some((q) => !free(q.x, q.y, 1))) continue;
      blockers.push({ x: p.x, y: p.y, r: rad });
      const opts = { chimney: tr() < 0.6, dormer: w > 36 };
      items.push({ y: p.y, draw: () => A.roof(c, p.x, p.y, w, h, ang, tr, opts) });
      if (tr() < 0.7) { const q = { x: p.x + (tr() < 0.5 ? 1 : -1) * (w / 2 + 6), y: p.y + h / 2 + 3 }; items.push({ y: q.y, draw: () => (tr() < 0.5 ? A.crate(c, q.x, q.y, 6, tr) : A.barrel(c, q.x, q.y, 3.6)) }); }
      break;
    }
    if (tower) for (let a = 0; a < 80; a++) {
      const p = pick(S * 0.62), r = 17;
      if (!free(p.x, p.y, r + 2, t)) continue;
      blockers.push({ x: p.x, y: p.y, r: r + 2 }); items.push({ y: p.y + 2, draw: () => A.tower(c, p.x, p.y, r, tr) }); break;
    }
    if (t.state === "frontier") { // lantern marker
      const p = { x: t.c.x + 12, y: t.c.y + 12 }; lanterns.push({ x: p.x, y: p.y - 16 });
      items.push({ y: p.y + 30, draw: () => A.lantern(c, p.x, p.y) });
    }
    // trees: prefer the outskirts of each territory
    let placed = 0;
    for (let a = 0; a < treeN * 25 && placed < treeN; a++) {
      const p = pick(S * 1.05), d = Math.hypot(p.x - t.c.x, p.y - t.c.y) / S;
      if (!dense && tr() > Math.pow(d, 0.9)) continue;
      const r = (dense ? 14 : 11) + tr() * 9;
      if (!free(p.x, p.y, r * 0.55, t) || (!dense && pathAt(p.x, p.y))) continue;
      if (dense) { blockers.push({ x: p.x, y: p.y, r: r * 0.25 }); } else blockers.push({ x: p.x, y: p.y, r: r * 0.5 });
      placed++; const rr2 = r, pal = treePal === A.GREEN && tr() < 0.4 ? A.GREEN2 : treePal;
      items.push({ y: p.y, draw: () => A.tree(c, p.x, p.y, rr2, tr, pal) });
    }
    for (let b = 0; b < (t.kind === "filler" && !t.forest ? 4 : 3); b++) {
      const p = pick(S * 0.95); if (!free(p.x, p.y, 6, t)) continue;
      blockers.push({ x: p.x, y: p.y, r: 5 }); items.push({ y: p.y, draw: () => A.bush(c, p.x, p.y, 5 + tr() * 2.5, tr) });
    }
  }
  // pier + boats go under props
  if (pier) drawPier(c, pier, R);
  items.sort((a, b) => a.y - b.y);
  for (const it of items) it.draw();

  // ---- fog over locked tiles
  for (const t of tiles) if (t.state === "locked") {
    const fr = rng(hashStr("fog" + t.i));
    for (let k = 0; k < 22; k++) {
      const a = fr() * 6.283, d = Math.sqrt(fr()) * S * 0.9, x = t.c.x + Math.cos(a) * d, y = t.c.y + Math.sin(a) * d, r = 20 + fr() * 26;
      if (!isLand(x, y)) continue;
      const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, "rgba(205,220,230,.2)"); g.addColorStop(1, "rgba(205,220,230,0)");
      c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  // vignette-ish ink edge of the sheet is done in CSS

  const radiusOf = (t: Tile) => Array.from({ length: 48 }, (_, k) => {
    const a = (k / 48) * 6.283; let d = 4;
    while (d < S * 1.4 && ownerAt(t.c.x + Math.cos(a) * d, t.c.y + Math.sin(a) * d) === t.i) d += 2;
    return d;
  });
  const landBox = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of edge) { landBox.x0 = Math.min(landBox.x0, x); landBox.x1 = Math.max(landBox.x1, x); landBox.y0 = Math.min(landBox.y0, y); landBox.y1 = Math.max(landBox.y1, y); }
  return { W, H, minX, minY, tiles, byTopic, roads, ownerAt, radiusOf, canvas: cv, lanterns, landBox };
}

function tint(src: HTMLCanvasElement, color: string) {
  const t = mk(src.width, src.height), g = t.getContext("2d")!;
  g.drawImage(src, 0, 0); g.globalCompositeOperation = "source-in"; g.fillStyle = color; g.fillRect(0, 0, t.width, t.height);
  return t;
}

function drawPier(c: CanvasRenderingContext2D, at: { x: number; y: number }, R: () => number) {
  const x0 = at.x + 12, y = at.y, len = 96, w = 17;
  // boats
  for (const dy of [-34, 32]) boat(c, x0 - len + 22, y + dy, R);
  const plank = (x: number, yy: number, ww: number, hh: number, vertical: boolean) => {
    c.fillStyle = A.INK; c.fillRect(x - 1.6, yy - 1.6, ww + 3.2, hh + 3.2);
    c.fillStyle = "#8b6b45"; c.fillRect(x, yy, ww, hh);
    c.strokeStyle = "#4a3420"; c.lineWidth = 0.9;
    if (vertical) for (let p = x + 3.2; p < x + ww; p += 3.6) { c.beginPath(); c.moveTo(p, yy); c.lineTo(p, yy + hh); c.stroke(); }
    else for (let p = yy + 3.2; p < yy + hh; p += 3.6) { c.beginPath(); c.moveTo(x, p); c.lineTo(x + ww, p); c.stroke(); }
    c.fillStyle = "rgba(255,230,170,.18)"; c.fillRect(x, yy, ww, 1.5);
  };
  plank(x0 - len, y - w / 2, len, w, true);               // main walkway (planks across)
  plank(x0 - len, y - 26, 13, 52, false);                 // cross deck at the end
  c.fillStyle = A.INK;
  for (const [px, py] of [[x0 - len, y - 26], [x0 - len, y + 26], [x0 - len + 13, y - w / 2], [x0 - len + 13, y + w / 2], [x0 - 2, y - w / 2], [x0 - 2, y + w / 2]]) {
    c.beginPath(); c.arc(px, py, 3.1, 0, 7); c.fill(); c.fillStyle = "#6a4a2a"; c.beginPath(); c.arc(px - 0.4, py - 0.4, 1.9, 0, 7); c.fill(); c.fillStyle = A.INK;
  }
}
function boat(c: CanvasRenderingContext2D, x: number, y: number, R: () => number) {
  c.save(); c.translate(x, y); c.rotate(-1.5708 + (R() - 0.5) * 0.2);
  const hull = () => { c.beginPath(); c.moveTo(-17, 0); c.quadraticCurveTo(-8, -8, 17, 0); c.quadraticCurveTo(-8, 8, -17, 0); c.closePath(); };
  c.fillStyle = "rgba(10,30,50,.35)"; c.save(); c.translate(2, 3); hull(); c.fill(); c.restore();
  hull(); c.fillStyle = "#7a4a2a"; c.fill(); c.strokeStyle = "#2c1a0e"; c.lineWidth = 2; c.stroke();
  c.fillStyle = "#4a2c18"; c.beginPath(); c.ellipse(0, 0, 11, 4, 0, 0, 7); c.fill();
  c.fillStyle = "#d4c8a0"; c.fillRect(-4, -2, 7, 4); c.strokeStyle = "#2c1a0e"; c.lineWidth = 1; c.strokeRect(-4, -2, 7, 4);
  c.restore();
}

export { COURSES };
