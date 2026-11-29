import * as THREE from "three";
import { HEX_SIZE, TILE_BOTTOM } from "../../constants";
import { col } from "./meshBuilder";

/** Pointy-top hex corners in the x/z plane (same angles as core/hex.ts: 60*i - 30 degrees). */
export function hexCorners(radius = HEX_SIZE): { x: number; z: number }[] {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return { x: radius * Math.cos(a), z: radius * Math.sin(a) };
  });
}

/** Rim inset of the top face (world units). */
export const TILE_RIM_INSET = 0.06;
/** Wall band boundaries (y). The first boundary is at 0 (moves with the top); the others stay fixed. */
export const TILE_BAND_Y = [0, -0.4, -1.3, TILE_BOTTOM] as const;

/**
 * Hex column. The top face (and the rim ring) sit exactly at y = 0, walls span TILE_BOTTOM..0.
 * A vertex shader sets the height to H by adding H to every vertex with position.y >= -0.001.
 * Attributes: position, normal, color, kind (0 = top face / rim, 1 = side wall / underside).
 * Wall bands: 0..-0.4 sand-brown fade, -0.4..-1.3 lighter to cliff, -1.3..bottom cliff to dark.
 */
export function hexPrismGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], color: number[] = [], kind: number[] = [];
  const outer = hexCorners(HEX_SIZE);
  const inner = hexCorners(HEX_SIZE - TILE_RIM_INSET / Math.cos(Math.PI / 6));
  const sand = col("#b98a5e"), rim = col("#c79a6c");
  const wallC = [sand.clone().lerp(col("#9c7048"), 0.55), col("#8a6140"), col("#6b4a35"), col("#4a3225")];
  type P = [number, number, number];
  const tmp: { p: P; n: P; c: THREE.Color; k: number }[] = [];
  const push = (p: P, n: P, c: THREE.Color, k: number) => {
    tmp.push({ p, n, c, k });
    if (tmp.length < 3) return;
    // flush one triangle, flipping the winding if the geometric normal disagrees with the shading normal
    let [a, b, d] = tmp.splice(0, 3);
    const e1 = [b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]], e2 = [d.p[0] - a.p[0], d.p[1] - a.p[1], d.p[2] - a.p[2]];
    const gn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (gn[0] * a.n[0] + gn[1] * a.n[1] + gn[2] * a.n[2] < 0) [b, d] = [d, b];
    for (const q of [a, b, d]) { pos.push(...q.p); nor.push(...q.n); color.push(q.c.r, q.c.g, q.c.b); kind.push(q.k); }
  };
  const [y0, y1, y2, y3] = TILE_BAND_Y;
  const ys = [y0, y1, y2, y3];
  for (let i = 0; i < 6; i++) {
    const a = outer[i], b = outer[(i + 1) % 6], ia = inner[i], ib = inner[(i + 1) % 6];
    // top face (CCW seen from +y)
    push([0, 0, 0], [0, 1, 0], sand, 0);
    push([ib.x, 0, ib.z], [0, 1, 0], sand, 0);
    push([ia.x, 0, ia.z], [0, 1, 0], sand, 0);
    // soft rim ring: flat at y = 0 but shaded as a 45 degree bevel
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, ml = Math.hypot(mx, mz);
    const bn: [number, number, number] = [(mx / ml) * 0.7071, 0.7071, (mz / ml) * 0.7071];
    const tri = [[ib, ia, a], [ib, a, b]];
    for (const t of tri) for (const v of t) push([v.x, 0, v.z], bn, rim, 0);
    // wall bands, outward normal
    const nx = mx / ml, nz = mz / ml;
    for (let k = 0; k < 3; k++) {
      const ya = ys[k], yb = ys[k + 1];
      const ca = wallC[k], cb = wallC[k + 1];
      // quad a(top) b(top) b(bottom) a(bottom); winding so normal points outward (verified by test)
      push([b.x, ya, b.z], [nx, 0, nz], ca, 1);
      push([a.x, ya, a.z], [nx, 0, nz], ca, 1);
      push([a.x, yb, a.z], [nx, 0, nz], cb, 1);
      push([b.x, ya, b.z], [nx, 0, nz], ca, 1);
      push([a.x, yb, a.z], [nx, 0, nz], cb, 1);
      push([b.x, yb, b.z], [nx, 0, nz], cb, 1);
    }
    // underside
    push([0, y3, 0], [0, -1, 0], wallC[3], 1);
    push([a.x, y3, a.z], [0, -1, 0], wallC[3], 1);
    push([b.x, y3, b.z], [0, -1, 0], wallC[3], 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute("kind", new THREE.Float32BufferAttribute(kind, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
