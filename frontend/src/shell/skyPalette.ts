/** Sky colours of the map's day loop, for UI that should glow in step with the map without rendering it.
 * Pure maths, no three.js. The numbers duplicate `dayPresets` (fogColorA/B) and the keyframes in
 * studymap-lab/f-isles/core/DayCycles.ts; `skyPalette.parity.mjs` fails when they drift apart. */

export type Scheme = "light" | "dark";
export type Rgb = [number, number, number];
export interface SkyPalette {
  /** Raw map sky colours (radial fog mix), 0..255 per channel. */
  a: Rgb;
  b: Rgb;
  /** Colours to paint behind text, adapted to the scheme: pale in light, deep and muted in dark. */
  glowA: Rgb;
  glowB: Rgb;
  /** Flat base the glow fades into. */
  base: Rgb;
  /** Body ink that stays legible on the glow. */
  ink: Rgb;
}

/** Same loop as the map: Cycles.ts uses (Date.now() / 1000 / duration) % 1 with duration 240 s. */
export const SKY_LOOP_SECONDS = 240;

export const SKY_PRESETS = {
  day: { a: "#00ffff", b: "#9b89ff" },
  dusk: { a: "#3e53ff", b: "#ff4ce4" },
  night: { a: "#10266f", b: "#490a42" },
  dawn: { a: "#f885ff", b: "#ff7d24" },
} as const;

type Phase = keyof typeof SKY_PRESETS;
export const SKY_KEYFRAMES: { stop: number; preset: Phase }[] = [
  { stop: 0.0, preset: "day" },
  { stop: 0.15, preset: "day" },
  { stop: 0.25, preset: "dusk" },
  { stop: 0.35, preset: "night" },
  { stop: 0.6, preset: "night" },
  { stop: 0.8, preset: "dawn" },
  { stop: 0.9, preset: "day" },
];

const hex = (h: string): Rgb => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const PAPER: Rgb = hex("#fbf4e6"); // --map-cream
const LIGHT_INK: Rgb = hex("#2b2118"); // --map-ink
const DARK_BASE: Rgb = hex("#0b0f1e");
const DARK_INK: Rgb = hex("#e6e8eb");

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smoothstep = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const mix = (p: Rgb, q: Rgb, t: number): Rgb => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];

/** Phase 0..1 of the map's day loop. `?t=` in the URL pins it (same as the hero), for testing. */
export function skyPhase(nowMs?: number): number {
  if (nowMs === undefined && typeof location !== "undefined") {
    const raw = new URLSearchParams(location.search).get("t");
    const pinned = raw === null || raw === "" ? NaN : Number(raw);
    if (Number.isFinite(pinned)) return ((pinned % 1) + 1) % 1;
  }
  const ms = nowMs ?? Date.now();
  return ((ms / 1000 / SKY_LOOP_SECONDS) % 1 + 1) % 1;
}

/** Interpolated raw sky colours at `phase`, like Cycles.ts (smoothstep between keyframes, loop closes on day). */
function rawSky(phase: number): { a: Rgb; b: Rgb } {
  const p = ((phase % 1) + 1) % 1;
  const steps = [...SKY_KEYFRAMES, { stop: 1, preset: SKY_KEYFRAMES[0].preset }];
  let i = 0;
  while (i < steps.length - 2 && p >= steps[i + 1].stop) i++;
  const from = steps[i], to = steps[i + 1];
  const t = from.stop === to.stop ? 0 : smoothstep((p - from.stop) / (to.stop - from.stop));
  const pa = SKY_PRESETS[from.preset], pb = SKY_PRESETS[to.preset];
  return { a: mix(hex(pa.a), hex(pb.a), t), b: mix(hex(pa.b), hex(pb.b), t) };
}

function toHsl([r, g, b]: Rgb): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function fromHsl(h: number, s: number, l: number): Rgb {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

/** Dark scheme: keep the hue, mute it, and cap lightness at 25% so light ink stays legible. */
function darken(c: Rgb): Rgb {
  const [h, s, l] = toHsl(c);
  return fromHsl(h, s * 0.55, Math.min(0.25, l * 0.42));
}

export function skyPalette(phase: number, scheme: Scheme): SkyPalette {
  const { a, b } = rawSky(phase);
  if (scheme === "dark") return { a, b, glowA: darken(a), glowB: darken(b), base: DARK_BASE, ink: DARK_INK };
  // Light: 70% toward the paper tone leaves a pale, low-chroma wash of the sky.
  return { a, b, glowA: mix(a, PAPER, 0.7), glowB: mix(b, PAPER, 0.7), base: PAPER, ink: LIGHT_INK };
}

export const rgbCss = (c: Rgb) => `rgb(${Math.round(c[0])} ${Math.round(c[1])} ${Math.round(c[2])})`;

/** WCAG relative luminance and contrast ratio, for tests. */
export function luminance([r, g, b]: Rgb): number {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(p: Rgb, q: Rgb): number {
  const x = luminance(p), y = luminance(q);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
