// Axial hex math (pointy-top), after redblobgames.com/grids/hexagons. Renderer-independent.
export type Hex = { q: number; r: number };
export const key = (h: Hex) => `${h.q},${h.r}`;
export const DIRS: Hex[] = [
  { q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 },
  { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 },
];
export const add = (a: Hex, b: Hex): Hex => ({ q: a.q + b.q, r: a.r + b.r });
export const neighbors = (h: Hex): Hex[] => DIRS.map((d) => add(h, d));
export const distance = (a: Hex, b: Hex) =>
  (Math.abs(a.q - b.q) + Math.abs(a.q + a.r - b.q - b.r) + Math.abs(a.r - b.r)) / 2;

/** hex -> pixel centre for a hex of circumradius `size` (pointy-top). */
export const toPixel = (h: Hex, size: number) => ({
  x: size * Math.sqrt(3) * (h.q + h.r / 2),
  y: size * 1.5 * h.r,
});
export const fromPixel = (x: number, y: number, size: number): Hex => {
  const q = ((Math.sqrt(3) / 3) * x - (1 / 3) * y) / size;
  const r = ((2 / 3) * y) / size;
  return round(q, r);
};
export function round(qf: number, rf: number): Hex {
  const sf = -qf - rf;
  let q = Math.round(qf), r = Math.round(rf), s = Math.round(sf);
  const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q, r };
}
/** The six corner offsets of a hex of circumradius `size` (pointy-top). */
export const corners = (size: number) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return { x: size * Math.cos(a), y: size * Math.sin(a) };
  });
export const ring = (c: Hex, radius: number): Hex[] => {
  if (radius === 0) return [c];
  const out: Hex[] = [];
  let h = add(c, { q: DIRS[4].q * radius, r: DIRS[4].r * radius });
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < radius; j++) { out.push(h); h = add(h, DIRS[i]); }
  return out;
};
export const disk = (c: Hex, radius: number): Hex[] =>
  Array.from({ length: radius + 1 }, (_, k) => ring(c, k)).flat();
