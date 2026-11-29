// Procedural pictorial map art (original code). Local coords: ground line y=0, art grows upward.
import type { ReactNode } from "react";

export const INK = "#4a2f1a";
const ROOFS = ["#b5472f", "#c0592f", "#9c3b2a", "#b8502e"];
const WALLS = ["#ead8ac", "#e2cc9a", "#efe0b8"];
const ink = { stroke: INK, strokeWidth: 1, strokeLinejoin: "round" as const };

export function House({ x = 0, w = 22, h = 14, rh = 11, i = 0 }: { x?: number; w?: number; h?: number; rh?: number; i?: number }) {
  const roof = ROOFS[i % ROOFS.length], wall = WALLS[i % WALLS.length];
  return (
    <g transform={`translate(${x},0)`}>
      <rect x={-w / 2} y={-h} width={w} height={h} fill={wall} {...ink} />
      <rect x={w / 6} y={-h} width={w / 3} height={h} fill={INK} opacity={0.16} />
      <rect x={-w / 4} y={-h * 0.6} width={3} height={5} fill={INK} opacity={0.75} />
      <polygon points={`${-w / 2 - 2},${-h + 1} 0,${-h - rh} ${w / 2 + 2},${-h + 1}`} fill={roof} {...ink} />
      <polygon points={`0,${-h - rh} ${w / 2 + 2},${-h + 1} ${w / 2 + 2},${-h + 3} 0,${-h - rh + 3}`} fill={INK} opacity={0.22} />
    </g>
  );
}

export function Tower({ x = 0, w = 9, h = 34, spire = 16, col = "#4e8a78", i = 0 }: { x?: number; w?: number; h?: number; spire?: number; col?: string; i?: number }) {
  return (
    <g transform={`translate(${x},0)`}>
      <rect x={-w / 2} y={-h} width={w} height={h} fill={WALLS[i % 3]} {...ink} />
      <rect x={0} y={-h} width={w / 2} height={h} fill={INK} opacity={0.18} />
      <rect x={-1} y={-h * 0.7} width={2} height={6} fill={INK} opacity={0.8} />
      <polygon points={`${-w / 2 - 1.5},${-h} 0,${-h - spire} ${w / 2 + 1.5},${-h}`} fill={col} {...ink} />
      <line x1={0} y1={-h - spire} x2={0} y2={-h - spire - 5} stroke={INK} strokeWidth={0.9} />
    </g>
  );
}

export function Hut({ i = 0 }) {
  return <g><House w={16} h={9} rh={8} i={i} /><Tree x={16} s={0.7} /></g>;
}
export function Houses({ i = 0 }) {
  return (
    <g>
      <House x={-24} w={20} h={11} rh={9} i={i} />
      <House x={6} w={24} h={14} rh={11} i={i + 1} />
      <g transform="translate(-6,8)"><House w={20} h={12} rh={9} i={i + 2} /></g>
      <Tree x={30} y={4} s={0.8} />
    </g>
  );
}
export function Village({ i = 0 }) {
  return (
    <g>
      <House x={-30} w={20} h={12} rh={9} i={i} />
      <g transform="translate(-4,-3)"><House w={26} h={15} rh={12} i={i + 1} /></g>
      <Tower x={24} w={10} h={30} spire={16} i={i} />
      <g transform="translate(-18,9)"><House w={20} h={11} rh={8} i={i + 2} /></g>
      <g transform="translate(10,10)"><House w={18} h={10} rh={8} i={i + 3} /></g>
    </g>
  );
}
export function Castle({ i = 0 }) {
  const cren = Array.from({ length: 9 }, (_, k) => <rect key={k} x={-38 + k * 9} y={-34} width={5} height={5} fill={WALLS[1]} {...ink} />);
  return (
    <g>
      <rect x={-40} y={-30} width={80} height={30} fill={WALLS[0]} {...ink} />
      <rect x={4} y={-30} width={36} height={30} fill={INK} opacity={0.15} />
      {cren}
      <path d="M-8 0 v-14 a8 8 0 0 1 16 0 v14z" fill={INK} opacity={0.8} />
      <Tower x={-40} w={14} h={50} spire={22} col="#b5472f" i={i} />
      <Tower x={40} w={14} h={50} spire={22} col="#b5472f" i={i + 1} />
      <Tower x={0} w={16} h={64} spire={26} col="#4e8a78" i={i + 2} />
      <House x={-62} w={18} h={10} rh={8} i={i} />
      <House x={64} w={18} h={10} rh={8} i={i + 1} />
      <line x1={0} y1={-90} x2={0} y2={-102} stroke={INK} strokeWidth={1} />
      <polygon points="0,-102 12,-98 0,-94" fill="#a8372a" {...ink} />
    </g>
  );
}
export function Cathedral({ i = 0 }) {
  return (
    <g>
      <rect x={-46} y={-26} width={92} height={26} fill={WALLS[0]} {...ink} />
      <rect x={10} y={-26} width={36} height={26} fill={INK} opacity={0.15} />
      <polygon points="-48,-26 -30,-40 30,-40 48,-26" fill="#9c3b2a" {...ink} />
      {[-30, -14, 2, 18].map((x, k) => <path key={k} d={`M${x} 0 v-12 a4 4 0 0 1 8 0 v12z`} fill={INK} opacity={0.65} />)}
      <Tower x={-26} w={13} h={58} spire={34} col="#4e8a78" i={i} />
      <Tower x={26} w={13} h={58} spire={34} col="#4e8a78" i={i + 1} />
      <Tower x={0} w={11} h={52} spire={44} col="#4e8a78" i={i + 2} />
      <House x={-62} w={18} h={10} rh={8} i={i} />
      <House x={62} w={18} h={10} rh={8} i={i + 2} />
    </g>
  );
}

/** Faint line sketch of an unbuilt place (frontier and locked). */
export function Sketch({ kind = "hut", o = 0.5 }: { kind?: string; o?: number }) {
  const s = { fill: "none", stroke: INK, strokeWidth: 0.9, strokeDasharray: "3 3", opacity: o } as const;
  return kind === "castle" ? (
    <g {...s}><rect x={-34} y={-24} width={68} height={24} /><rect x={-34} y={-44} width={12} height={20} /><rect x={22} y={-44} width={12} height={20} /><path d="M-6 -24 L0 -56 L6 -24" /></g>
  ) : (
    <g {...s}><rect x={-12} y={-12} width={24} height={12} /><path d="M-15 -12 L0 -26 L15 -12" /><circle cx={24} cy={-6} r={6} /></g>
  );
}

export function Tree({ x = 0, y = 0, s = 1, round = false }: { x?: number; y?: number; s?: number; round?: boolean }) {
  return round ? (
    <g transform={`translate(${x},${y}) scale(${s})`}>
      <rect x={-1} y={-5} width={2} height={5} fill="#5a3b20" />
      <circle cx={0} cy={-11} r={7} fill="#6c8f45" {...ink} strokeWidth={0.8} />
      <circle cx={-3} cy={-13} r={4} fill="#86a85a" opacity={0.8} />
    </g>
  ) : (
    <g transform={`translate(${x},${y}) scale(${s})`}>
      <rect x={-1} y={-4} width={2} height={4} fill="#5a3b20" />
      <polygon points="-7,-4 0,-16 7,-4" fill="#3f6b3a" {...ink} strokeWidth={0.8} />
      <polygon points="-6,-11 0,-22 6,-11" fill="#4a7a42" {...ink} strokeWidth={0.8} />
      <polygon points="0,-22 6,-11 0,-11" fill="#1f3d22" opacity={0.35} />
    </g>
  );
}
export function Forest({ n = 7, r = 0.5, seed = 1, spread = 30 }: { n?: number; r?: number; seed?: number; spread?: number }) {
  const pts = Array.from({ length: n }, (_, k) => {
    const a = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453, b = Math.sin(seed * 39.3468 + k * 11.135) * 24634.6345;
    return { x: ((a - Math.floor(a)) - 0.5) * spread * 2, y: ((b - Math.floor(b)) - 0.5) * spread, rd: (a * 7) % 1 > r };
  }).sort((p, q) => p.y - q.y);
  return <g>{pts.map((p, k) => <Tree key={k} x={p.x} y={p.y} s={0.85 + ((k * 37) % 5) / 14} round={p.rd} />)}</g>;
}
export function Mountains({ seed = 1 }: { seed?: number }) {
  const peak = (x: number, y: number, w: number, h: number, k: number) => (
    <g key={k}>
      <polygon points={`${x - w},${y} ${x},${y - h} ${x + w},${y}`} fill="#b9a784" {...ink} />
      <polygon points={`${x},${y - h} ${x + w},${y} ${x + w * 0.1},${y}`} fill="#8c7a5c" opacity={0.85} />
      <polygon points={`${x - w * 0.28},${y - h * 0.72} ${x},${y - h} ${x + w * 0.24},${y - h * 0.76} ${x + w * 0.05},${y - h * 0.62}`} fill="#f4ecd6" stroke={INK} strokeWidth={0.6} />
      <path d={`M${x - w * 0.4} ${y - h * 0.3} l${w * 0.15} ${h * 0.15} M${x + w * 0.3} ${y - h * 0.3} l${-w * 0.1} ${h * 0.2}`} stroke={INK} strokeWidth={0.6} fill="none" />
    </g>
  );
  const j = (seed % 7) - 3;
  return <g>{peak(-20 + j, 6, 18, 24, 0)}{peak(18, 8, 22, 34 + j, 1)}{peak(-2, 14, 16, 20, 2)}</g>;
}
export function Tuft({ s = 1 }: { s?: number }) {
  return <path transform={`scale(${s})`} d="M-4 0 l1 -6 M0 0 l0 -8 M4 0 l-1 -6" stroke="#5f7a3a" strokeWidth={1.1} fill="none" strokeLinecap="round" />;
}

export function Ship({ s = 1, flip = false }: { s?: number; flip?: boolean }) {
  return (
    <g transform={`scale(${flip ? -s : s},${s})`}>
      <path d="M-18 -4 q18 10 36 0 l-4 8 q-14 4 -28 0z" fill="#7a4a2a" {...ink} />
      <line x1={0} y1={-4} x2={0} y2={-34} stroke={INK} strokeWidth={1.2} />
      <path d="M1 -32 q14 12 12 24 l-12 0z" fill="#f2e6c4" {...ink} />
      <path d="M-1 -28 q-12 10 -10 20 l10 0z" fill="#ead8ac" {...ink} />
      <path d="M-22 7 q6 -3 12 0 t12 0 t12 0 t12 0" stroke="#fff" strokeWidth={1.4} fill="none" opacity={0.7} />
    </g>
  );
}
export function Serpent() {
  return (
    <g fill="none" stroke={INK} strokeWidth={1.6} strokeLinecap="round" opacity={0.75}>
      <path d="M-60 6 q10 -24 24 -4 t24 -4 t24 -2 t18 -14" />
      <path d="M-60 6 q10 -12 24 4 t24 4 t24 2" opacity={0.5} />
      <path d="M16 -20 q8 -14 20 -8 q-6 4 -8 8 q10 -2 12 4" fill="#6a8a5c" />
      <circle cx={30} cy={-24} r={1.3} fill={INK} />
    </g>
  );
}

export function CompassRose({ r = 90 }: { r?: number }) {
  const pt = (a: number, l: number) => `${Math.sin(a) * l},${-Math.cos(a) * l}`;
  const star = (n: number, l: number, w: number, fill: string, k: string) =>
    Array.from({ length: n }, (_, i) => {
      const a = (i * 2 * Math.PI) / n;
      return (
        <g key={k + i}>
          <polygon points={`0,0 ${pt(a - w, l * 0.28)} ${pt(a, l)}`} fill={i === 0 && k === "m" ? "#a8372a" : fill} {...ink} strokeWidth={0.8} />
          <polygon points={`0,0 ${pt(a + w, l * 0.28)} ${pt(a, l)}`} fill="#f2e6c4" {...ink} strokeWidth={0.8} />
        </g>
      );
    });
  return (
    <g>
      <circle r={r * 0.78} fill="#f2e6c4" fillOpacity={0.35} stroke={INK} strokeWidth={1.6} />
      <circle r={r * 0.7} fill="none" stroke={INK} strokeWidth={0.7} strokeDasharray="2 3" />
      {star(8, r * 0.55, 0.4, "#c9b27a", "d")}
      {star(4, r, 0.28, "#8c6a3a", "m")}
      <circle r={r * 0.07} fill="#a8372a" stroke={INK} strokeWidth={0.8} />
      <text y={-r - 8} textAnchor="middle" fontFamily="Cinzel, serif" fontWeight={700} fontSize={r * 0.28} fill={INK}>N</text>
    </g>
  );
}

export function Flourish() {
  return (
    <g fill="none" stroke={INK} strokeWidth={1.5} strokeLinecap="round">
      <path d="M0 0 C40 0 62 6 62 26 C62 42 40 44 38 30 C37 20 50 18 52 26" />
      <path d="M0 0 C0 40 6 62 26 62 C42 62 44 40 30 38 C20 37 18 50 26 52" />
      <path d="M12 12 C24 14 30 24 28 34 M12 12 C14 24 24 30 34 28" strokeWidth={1} />
      <path d="M9 9 L26 26" strokeWidth={0.8} />
      <circle cx={12} cy={12} r={4} fill="#f2e6c4" />
      <circle cx={70} cy={5} r={2} fill={INK} /><circle cx={5} cy={70} r={2} fill={INK} />
    </g>
  );
}
export function CenterOrnament() {
  return (
    <g fill="none" stroke={INK} strokeWidth={1.3} strokeLinecap="round">
      <path d="M-60 0 C-40 0 -34 -12 -20 -12 C-8 -12 -6 0 0 -16 C6 0 8 -12 20 -12 C34 -12 40 0 60 0" />
      <path d="M-60 0 C-40 0 -34 12 -20 12 C-8 12 -6 0 0 16 C6 0 8 12 20 12 C34 12 40 0 60 0" />
      <path d="M0 -16 L8 0 L0 16 L-8 0z" fill="#d9b86a" />
      <circle cx={-66} cy={0} r={2.2} fill={INK} /><circle cx={66} cy={0} r={2.2} fill={INK} />
    </g>
  );
}

// ---- desk props (own SVG, lie on the desk plane) ----
export function PropCompass({ size = 220 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-100 -100 200 200" style={{ filter: "drop-shadow(8px 12px 10px rgba(0,0,0,.55))" }}>
      <defs>
        <radialGradient id="brass" cx=".35" cy=".3"><stop offset="0" stopColor="#f3d98a" /><stop offset=".6" stopColor="#b8923f" /><stop offset="1" stopColor="#6e5220" /></radialGradient>
      </defs>
      <rect x={-12} y={-100} width={24} height={20} rx={8} fill="url(#brass)" stroke="#4a3515" />
      <circle r={86} fill="url(#brass)" stroke="#4a3515" strokeWidth={2} />
      <circle r={70} fill="#efe0b8" stroke="#4a3515" strokeWidth={2} />
      <g transform="scale(.62)"><CompassRose r={100} /></g>
      <circle r={70} fill="#fff" opacity={0.12} />
      <path d="M-50 -60 A80 80 0 0 1 20 -72" stroke="#fff" strokeWidth={4} fill="none" opacity={0.5} strokeLinecap="round" />
    </svg>
  );
}
export function PropMagnifier({ size = 300 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.6} viewBox="0 0 300 180" style={{ filter: "drop-shadow(8px 12px 10px rgba(0,0,0,.55))" }}>
      <path d="M150 112 L290 150 L284 168 L142 132z" fill="#3a2214" stroke="#1e1108" />
      <rect x={126} y={104} width={26} height={36} rx={8} transform="rotate(14 139 122)" fill="#b8923f" stroke="#4a3515" />
      <circle cx={80} cy={86} r={74} fill="none" stroke="#b8923f" strokeWidth={14} />
      <circle cx={80} cy={86} r={67} fill="#cfe0e0" opacity={0.28} />
      <circle cx={80} cy={86} r={74} fill="none" stroke="#4a3515" strokeWidth={1.5} />
      <path d="M36 60 A52 52 0 0 1 80 34" stroke="#fff" strokeWidth={6} fill="none" opacity={0.6} strokeLinecap="round" />
    </svg>
  );
}
export function PropBooks({ w = 330 }: { w?: number }) {
  const book = (y: number, c: string, dx: number, hgt: number) => (
    <g key={y} transform={`translate(${dx},${y})`}>
      <rect width={250} height={hgt} rx={5} fill={c} stroke="#1e1108" strokeWidth={1.5} />
      <rect x={236} y={4} width={12} height={hgt - 8} fill="#efe0b8" stroke="#6b5530" />
      <path d={`M240 ${hgt / 2 - 6} h8 M240 ${hgt / 2} h8 M240 ${hgt / 2 + 6} h8`} stroke="#9c8a5e" />
      {[30, 120].map((x) => <rect key={x} x={x} y={0} width={9} height={hgt} fill="#d9b86a" opacity={0.7} />)}
    </g>
  );
  return (
    <svg width={w} height={w * 0.55} viewBox="0 0 300 165" style={{ filter: "drop-shadow(10px 14px 12px rgba(0,0,0,.6))" }}>
      {book(88, "#5a3220", 12, 52)}{book(40, "#7a4a2a", 30, 46)}{book(2, "#432618", 8, 40)}
    </svg>
  );
}
export function PropQuill({ w = 360 }: { w?: number }) {
  return (
    <svg width={w} height={w * 0.28} viewBox="0 0 360 100" style={{ filter: "drop-shadow(8px 10px 8px rgba(0,0,0,.5))" }}>
      <path d="M8 90 C80 20 220 6 352 14 C240 30 150 40 70 80z" fill="#e9e3d6" stroke="#8a8272" />
      <path d="M8 90 C100 50 230 20 352 14" stroke="#5a5444" strokeWidth={2} fill="none" />
      {Array.from({ length: 14 }, (_, i) => <path key={i} d={`M${60 + i * 20} ${68 - i * 3.4} l${10} ${-14 - i * 0.4}`} stroke="#b9b2a2" strokeWidth={0.8} />)}
    </svg>
  );
}

export function Layer({ children }: { children: ReactNode }) { return <g>{children}</g>; }
