import * as THREE from "three";
import { MeshBuilder, col, type V3 } from "./meshBuilder";

/** Small wooden boat, ~1.65 long, bow toward +x, origin at the waterline centre. Attributes: position, normal, uv, color, glow. */
export function shipHullGeometry(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  const hull = col("#7a4e2f"), rimC = col("#a8764a"), bottomC = col("#5a3822"), deck = col("#c9a173"), wood = col("#8a5a35");
  const sail = col("#efe9dc"), pennant = col("#a8271b"), lamp = col("#ffd27a");
  // stations: x, half-width, top y, bottom y
  const st = [
    { x: -0.8, hw: 0.3, t: 0.17, bt: -0.12 },
    { x: -0.4, hw: 0.38, t: 0.14, bt: -0.15 },
    { x: 0.1, hw: 0.38, t: 0.14, bt: -0.15 },
    { x: 0.5, hw: 0.28, t: 0.19, bt: -0.1 },
    { x: 0.85, hw: 0.02, t: 0.34, bt: -0.02 },
  ];
  const pt = (s: (typeof st)[number], level: 0 | 1 | 2, side: 1 | -1): V3 => {
    if (level === 0) return [s.x, s.t, side * s.hw];
    if (level === 1) return [s.x, s.t - 0.07, side * s.hw * 0.97];
    return [s.x, s.bt, side * s.hw * 0.5];
  };
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i], c = st[i + 1];
    for (const side of [1, -1] as const) {
      const h: V3 = [0, 0, side];
      b.quad(pt(a, 0, side), pt(c, 0, side), pt(c, 1, side), pt(a, 1, side), rimC, 0, h);
      b.quad(pt(a, 1, side), pt(c, 1, side), pt(c, 2, side), pt(a, 2, side), hull, 0, h);
    }
    b.quad(pt(a, 2, 1), pt(c, 2, 1), pt(c, 2, -1), pt(a, 2, -1), bottomC, 0, [0, -1, 0]);
    b.quad(pt(a, 0, 1), pt(c, 0, 1), pt(c, 0, -1), pt(a, 0, -1), deck, 0, [0, 1, 0]);
  }
  const s0 = st[0];
  b.quad(pt(s0, 0, 1), pt(s0, 0, -1), pt(s0, 2, -1), pt(s0, 2, 1), hull, 0, [-1, 0, 0]);
  // stern cabin
  b.box(-0.52, 0.27, 0, 0.32, 0.26, 0.4, wood);
  b.box(-0.52, 0.42, 0, 0.38, 0.05, 0.46, rimC);
  // mast
  b.frustum(0.12, 0.14, 0, 0.04, 0.03, 1.15, 6, wood);
  b.box(0.12, 1.1, 0, 0.04, 0.04, 0.76, wood); // yard
  // sail: slightly bulged toward the bow, double sided
  const sy0 = 0.42, sy1 = 1.08, bulge = 0.12, hz = 0.34;
  const quads: [V3, V3, V3, V3, V3][] = [
    [[0.12, sy0, -hz], [0.12 + bulge, sy0, 0], [0.12 + bulge, sy1, 0], [0.12, sy1, -hz], [hz, 0, -bulge]],
    [[0.12 + bulge, sy0, 0], [0.12, sy0, hz], [0.12, sy1, hz], [0.12 + bulge, sy1, 0], [hz, 0, bulge]],
  ];
  for (const [q0, q1, q2, q3, n] of quads) {
    b.quad(q0, q1, q2, q3, sail, 0, n);
    b.quad(q0, q1, q2, q3, sail, 0, [-n[0], 0, -n[2]]);
  }
  // pennant streaming astern, double sided
  const pa: V3 = [0.12, 1.3, 0], pb: V3 = [0.12, 1.18, 0], pc: V3 = [-0.22, 1.24, 0];
  b.tri(pa, pb, pc, pennant, 0, [0, 0, 1]);
  b.tri(pa, pb, pc, pennant, 0, [0, 0, -1]);
  b.box(0.12, 1.3, 0, 0.07, 0.05, 0.07, wood);
  // stern lantern
  b.box(-0.76, 0.3, 0.0, 0.04, 0.26, 0.04, wood);
  b.box(-0.76, 0.46, 0.0, 0.1, 0.1, 0.1, lamp, 1);
  return b.build();
}
