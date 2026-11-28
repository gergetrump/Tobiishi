// Deterministic island layout: topological order, greedy placement next to the island,
// cost = prerequisite adjacency + compactness + course cohesion + seeded jitter. Then a coast ring.
import { Hex, key, neighbors, distance, disk, toPixel } from "./hex";
import { Topic } from "./data";
import { rng } from "./rng";

export type Placed = { topic: Topic; hex: Hex };
export type Island = {
  placed: Placed[];
  at: Map<string, Placed>;          // hex key -> topic tile
  pos: Map<string, Hex>;            // topic id -> hex
  filler: Hex[];                    // non-topic land (beach/forest) that keeps the island organic
  roads: { from: Hex; to: Hex; a: string; b: string }[]; // prerequisite edges, b requires a
};

export function layoutIsland(topics: Topic[], seed = 7): Island {
  const rand = rng(seed);
  const byId = new Map(topics.map((t) => [t.id, t]));
  // topological rank (prereqs first)
  const rank = new Map<string, number>();
  const visit = (t: Topic): number => {
    if (rank.has(t.id)) return rank.get(t.id)!;
    rank.set(t.id, 0);
    const r = 1 + Math.max(-1, ...t.prereqs.map((p) => visit(byId.get(p)!)));
    rank.set(t.id, r); return r;
  };
  topics.forEach(visit);
  const order = [...topics].sort((a, b) => rank.get(a.id)! - rank.get(b.id)! || b.prereqs.length - a.prereqs.length);

  const pos = new Map<string, Hex>();
  const occ = new Set<string>();
  const courseHex = new Map<string, Hex[]>();
  order.forEach((t, i) => {
    let best: Hex = { q: 0, r: 0 }, bestCost = Infinity;
    const cands = i === 0 ? [{ q: 0, r: 0 }] : [...new Map(
      [...pos.values()].flatMap((h) => neighbors(h)).filter((h) => !occ.has(key(h))).map((h) => [key(h), h])).values()];
    for (const h of cands) {
      let cost = 0;
      for (const p of t.prereqs) { const ph = pos.get(p); if (ph) cost += (distance(h, ph) - 1) ** 2 * 3; }
      for (const o of topics) if (o.prereqs.includes(t.id) && pos.has(o.id)) cost += (distance(h, pos.get(o.id)!) - 1) ** 2 * 3;
      cost -= neighbors(h).filter((n) => occ.has(key(n))).length * 0.9;           // compactness
      const mates = courseHex.get(t.course) ?? [];
      if (mates.length) cost += (mates.reduce((s, m) => s + distance(h, m), 0) / mates.length) * 0.8; // cohesion
      cost += distance(h, { q: 0, r: 0 }) * 0.15 + rand() * 1.4;                   // round-ish + organic jitter
      if (cost < bestCost) { bestCost = cost; best = h; }
    }
    pos.set(t.id, best); occ.add(key(best));
    courseHex.set(t.course, [...(courseHex.get(t.course) ?? []), best]);
  });

  const placed = order.map((t) => ({ topic: t, hex: pos.get(t.id)! }));
  const at = new Map(placed.map((p) => [key(p.hex), p]));
  // filler: fill holes (>=4 land neighbours) then sprinkle a noisy coast ring
  const filler = new Map<string, Hex>();
  const land = (h: Hex) => occ.has(key(h)) || filler.has(key(h));
  const frontier = new Map<string, Hex>();
  for (const p of placed) for (const n of neighbors(p.hex)) if (!occ.has(key(n))) frontier.set(key(n), n);
  for (let pass = 0; pass < 2; pass++)
    for (const [k, h] of frontier) if (!land(h)) {
      const n = neighbors(h).filter(land).length;
      if (n >= 4 || (n >= 2 && rand() < 0.55)) filler.set(k, h);
    }
  // second ring
  const ring2 = new Map<string, Hex>();
  for (const h of filler.values()) for (const n of neighbors(h)) if (!land(n)) ring2.set(key(n), n);
  for (const [k, h] of ring2) if (neighbors(h).filter(land).length >= 2 && rand() < 0.35) filler.set(k, h);

  const roads = topics.flatMap((t) => t.prereqs.map((p) => ({ from: pos.get(p)!, to: pos.get(t.id)!, a: p, b: t.id })));
  return { placed, at, pos, filler: [...filler.values()], roads };
}

export function bounds(island: Island, size: number) {
  const hs = [...island.placed.map((p) => p.hex), ...island.filler, ...disk({ q: 0, r: 0 }, 0)];
  const ps = hs.map((h) => toPixel(h, size));
  const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  return { minX: Math.min(...xs) - size * 2, maxX: Math.max(...xs) + size * 2, minY: Math.min(...ys) - size * 2, maxY: Math.max(...ys) + size * 2 };
}
