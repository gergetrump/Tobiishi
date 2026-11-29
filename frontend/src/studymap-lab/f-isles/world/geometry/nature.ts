import * as THREE from "three";
import { MeshBuilder, col, icoFaces, mulberry32, type V3 } from "./meshBuilder";

/* Pure geometry. Attributes: position, normal, uv, color (linear RGB), glow (always 0). Origin y = 0 on the ground. */

/** Trunk + three stacked cones, ~1.6 tall, radius ~0.55. */
export function pineGeometry(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frustum(0, 0, 0, 0.12, 0.09, 0.4, 6, col("#5a3b27"));
  const greens = ["#2c7a3c", "#37873f", "#46964a"];
  const layers: [number, number, number][] = [[0.58, 0.28, 0.7], [0.46, 0.7, 0.62], [0.32, 1.05, 0.55]];
  layers.forEach(([r, y, h], i) => b.frustum(0, y, 0, r, 0, h, 7, col(greens[i]), i * 0.4));
  return b.build();
}

/** Tapering trunk ~0.9 tall; the canopy is built elsewhere. */
export function roundTreeTrunkGeometry(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  b.frustum(0, 0, 0, 0.15, 0.09, 0.9, 6, col("#4a3224"));
  return b.build();
}

/** Low-poly squashed rock, ~0.9 wide, ~0.45 tall. */
export function rockGeometry(seed = 1): THREE.BufferGeometry {
  const rnd = mulberry32(seed * 7919 + 13);
  const jitter = new Map<string, V3>();
  const key = (p: V3) => p.map((n) => n.toFixed(3)).join(",");
  const vtx = (p: V3): V3 => {
    const k = key(p);
    let j = jitter.get(k);
    if (!j) {
      const s = 0.72 + rnd() * 0.5;
      j = [p[0] * s * 0.5 * 1.15, p[1] * s * 0.5 * 0.65, p[2] * s * 0.5];
      jitter.set(k, j);
    }
    return [j[0], Math.max(j[1] + 0.12, 0), j[2]];
  };
  const b = new MeshBuilder();
  const base = [col("#7d766c"), col("#8a8277"), col("#70695f")];
  for (const f of icoFaces()) {
    const [a, c, d] = f.map(vtx);
    const cen: V3 = [(a[0] + c[0] + d[0]) / 3, (a[1] + c[1] + d[1]) / 3, (a[2] + c[2] + d[2]) / 3];
    const t = base[Math.floor(rnd() * 3)].clone().offsetHSL(0, 0, cen[1] > 0.2 ? 0.04 : 0);
    b.tri(a, c, d, t, 0, [cen[0], cen[1] - 0.1, cen[2]]);
  }
  return b.build();
}

/** Small cluster of leafy blobs, ~0.7 wide, ~0.4 tall. */
export function bushGeometry(): THREE.BufferGeometry {
  const rnd = mulberry32(4242);
  const b = new MeshBuilder();
  const blobs: [number, number, number, number, string][] = [
    [0, 0.05, 0, 0.3, "#3f8f45"], [0.28, 0, 0.1, 0.22, "#4a9b4c"], [-0.24, 0, -0.1, 0.24, "#368040"],
  ];
  for (const [cx, cy, cz, r, hex] of blobs) {
    const jitter = new Map<string, number>();
    const vtx = (p: V3): V3 => {
      const k = p.map((n) => n.toFixed(3)).join(",");
      let s = jitter.get(k);
      if (s === undefined) { s = 0.88 + rnd() * 0.24; jitter.set(k, s); }
      return [cx + p[0] * r * s, Math.max(cy + 0.08 + p[1] * r * 0.8 * s, 0), cz + p[2] * r * s];
    };
    for (const f of icoFaces()) {
      const [a, c, d] = f.map(vtx);
      const cen: V3 = [(a[0] + c[0] + d[0]) / 3 - cx, (a[1] + c[1] + d[1]) / 3 - cy, (a[2] + c[2] + d[2]) / 3 - cz];
      const t = col(hex).offsetHSL(0, 0, (rnd() - 0.5) * 0.05 + (cen[1] > 0.1 ? 0.03 : 0));
      b.tri(a, c, d, t, 0, cen);
    }
  }
  return b.build();
}
