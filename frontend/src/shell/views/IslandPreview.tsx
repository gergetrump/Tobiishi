/* A small island drawn as one inline SVG hex cluster. Shape, biome and decoration come only from the group id
 * (a seeded generator), so a group always looks the same and no WebGL context is used per card. */
import { useMemo } from "react";

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function rng(seed: number) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** top, side-left, side-right colours per biome */
const BIOMES = [
  { name: "meadow", top: [96, 38, 62], tree: [140, 40, 30], accent: 12 },
  { name: "sand", top: [40, 48, 72], tree: [100, 30, 36], accent: 18 },
  { name: "autumn", top: [28, 55, 58], tree: [18, 62, 44], accent: 8 },
  { name: "snow", top: [200, 22, 90], tree: [160, 28, 30], accent: 6 },
  { name: "moss", top: [150, 30, 48], tree: [165, 35, 24], accent: 10 },
  { name: "heath", top: [290, 20, 66], tree: [120, 25, 34], accent: 10 },
];

const hsl = ([h, s, l]: number[], dl = 0) => `hsl(${h} ${s}% ${Math.max(0, Math.min(100, l + dl))}%)`;

const SIZE = 22; // hex radius in SVG units
const W = Math.sqrt(3) * SIZE;

export default function IslandPreview({ seed }: { seed: string }) {
  const art = useMemo(() => {
    const rand = rng(hash(seed));
    const biome = BIOMES[Math.floor(rand() * BIOMES.length)];
    const hue = (n: number) => n + (rand() - 0.5) * 12;
    const count = 5 + Math.floor(rand() * 6);
    const key = (q: number, r: number) => `${q},${r}`;
    const cells = new Map<string, { q: number; r: number }>([[key(0, 0), { q: 0, r: 0 }]]);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
    while (cells.size < count) {
      const from = [...cells.values()][Math.floor(rand() * cells.size)];
      const [dq, dr] = dirs[Math.floor(rand() * 6)];
      cells.set(key(from.q + dq, from.r + dr), { q: from.q + dq, r: from.r + dr });
    }
    const tiles = [...cells.values()].map(c => {
      const x = W * (c.q + c.r / 2);
      const y = SIZE * 1.5 * c.r * 0.62;
      const decor = rand();
      return { ...c, x, y, lift: Math.round(rand() * 5), shade: Math.round((rand() - 0.5) * 8), decor, dx: (rand() - 0.5) * 8 };
    }).sort((a, b) => a.y - b.y || a.x - b.x);
    const xs = tiles.map(t => t.x), ys = tiles.map(t => t.y);
    return { biome, tiles, hue, box: { x: Math.min(...xs) - W, y: Math.min(...ys) - SIZE * 1.6, w: Math.max(...xs) - Math.min(...xs) + 2 * W, h: Math.max(...ys) - Math.min(...ys) + SIZE * 3.2 } };
  }, [seed]);

  const flat = 0.62; // vertical squash for a slight top-down tilt
  const pts = (x: number, y: number) => Array.from({ length: 6 }, (_, i) => {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    return `${(x + SIZE * Math.cos(a)).toFixed(1)},${(y + SIZE * Math.sin(a) * flat).toFixed(1)}`;
  }).join(" ");
  const depth = 7;
  const { biome, box } = art;
  const top = [biome.top[0], biome.top[1], biome.top[2]];

  return (
    <svg className="disc-island" viewBox={`${box.x} ${box.y} ${box.w} ${box.h + depth + 6}`} role="img" aria-hidden="true" focusable="false">
      <ellipse cx={box.x + box.w / 2} cy={box.y + box.h / 2 + depth} rx={box.w * 0.62} ry={box.h * 0.46} fill="hsl(200 45% 78%)" opacity=".55" />
      {art.tiles.map(t => {
        const y = t.y - t.lift;
        return (
          <g key={`${t.q},${t.r}`}>
            <polygon points={pts(t.x, y + depth)} fill={hsl(top, -26)} />
            <polygon points={pts(t.x, y)} fill={hsl(top, t.shade)} stroke={hsl(top, -12)} strokeWidth=".8" />
            {t.decor < 0.45 && (
              <polygon points={`${t.x + t.dx},${y - 13} ${t.x + t.dx - 5},${y + 1} ${t.x + t.dx + 5},${y + 1}`} fill={hsl(biome.tree)} />
            )}
            {t.decor >= 0.45 && t.decor < 0.58 && (
              <g transform={`translate(${t.x + t.dx} ${y})`}>
                <rect x="-5" y="-6" width="10" height="7" fill="hsl(36 40% 88%)" />
                <polygon points="-7,-6 0,-13 7,-6" fill="hsl(8 55% 42%)" />
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}
