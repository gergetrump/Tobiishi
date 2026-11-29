import * as THREE from "three";

/** Tiny deterministic triangle-soup builder shared by the pure geometry modules (flat shaded, non-indexed). */
export type V3 = [number, number, number];

export const col = (hex: string) => new THREE.Color(hex);

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export interface BuildOptions {
  /** Emit the `glow` attribute (default true). */
  glow?: boolean;
  /** Emit the `uv` attribute (default true). */
  uv?: boolean;
}

export class MeshBuilder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  color: number[] = [];
  glow: number[] = [];

  /** Triangle; `hint` is a direction the face normal should point toward (winding is flipped if needed). */
  tri(a: V3, b: V3, c: V3, color: THREE.Color, glow = 0, hint?: V3, uvs?: [number, number][]) {
    let n = cross(sub(b, a), sub(c, a));
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-9) return;
    n = [n[0] / len, n[1] / len, n[2] / len];
    let p: V3[] = [a, b, c];
    let t = uvs ?? [[a[0], a[2]], [b[0], b[2]], [c[0], c[2]]];
    if (hint && dot(n, hint) < 0) {
      p = [a, c, b];
      t = [t[0], t[2], t[1]];
      n = [-n[0], -n[1], -n[2]];
    }
    for (let i = 0; i < 3; i++) {
      this.pos.push(p[i][0], p[i][1], p[i][2]);
      this.nor.push(n[0], n[1], n[2]);
      this.uv.push(t[i][0], t[i][1]);
      this.color.push(color.r, color.g, color.b);
      this.glow.push(glow);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, color: THREE.Color, glow = 0, hint?: V3) {
    this.tri(a, b, c, color, glow, hint);
    this.tri(a, c, d, color, glow, hint);
  }

  /** Axis-aligned box centred at (cx, cy, cz). */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: THREE.Color, glow = 0, noBottom = true) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, glow, [0, 0, 1]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], color, glow, [0, 0, -1]);
    this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], color, glow, [1, 0, 0]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, glow, [-1, 0, 0]);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], color, glow, [0, 1, 0]);
    if (!noBottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, glow, [0, -1, 0]);
  }

  /** Box in an arbitrary orthonormal frame (u, v, w are unit axes; sizes along each). */
  obox(c: V3, u: V3, v: V3, w: V3, su: number, sv: number, sw: number, color: THREE.Color) {
    const P = (a: number, b: number, d: number): V3 => [
      c[0] + u[0] * a * su / 2 + v[0] * b * sv / 2 + w[0] * d * sw / 2,
      c[1] + u[1] * a * su / 2 + v[1] * b * sv / 2 + w[1] * d * sw / 2,
      c[2] + u[2] * a * su / 2 + v[2] * b * sv / 2 + w[2] * d * sw / 2,
    ];
    const F = (a: V3, b: V3, cc: V3, d: V3, h: V3) => this.quad(a, b, cc, d, color, 0, h);
    F(P(1, -1, -1), P(1, -1, 1), P(1, 1, 1), P(1, 1, -1), u);
    F(P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), [-u[0], -u[1], -u[2]]);
    F(P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1), v);
    F(P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), [-v[0], -v[1], -v[2]]);
    F(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), w);
    F(P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1), [-w[0], -w[1], -w[2]]);
  }

  /** Cylinder / cone frustum standing on y = cy. r1 = 0 gives a cone. rot offsets the first vertex angle. */
  frustum(cx: number, cy: number, cz: number, r0: number, r1: number, h: number, seg: number, color: THREE.Color, rot = 0, glow = 0, cap = true) {
    for (let i = 0; i < seg; i++) {
      const a0 = rot + (i / seg) * Math.PI * 2, a1 = rot + ((i + 1) / seg) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const hint: V3 = [Math.cos(am), 0.25, Math.sin(am)];
      const b0: V3 = [cx + Math.cos(a0) * r0, cy, cz + Math.sin(a0) * r0];
      const b1: V3 = [cx + Math.cos(a1) * r0, cy, cz + Math.sin(a1) * r0];
      if (r1 <= 1e-6) {
        this.tri(b0, b1, [cx, cy + h, cz], color, glow, hint);
      } else {
        const t0: V3 = [cx + Math.cos(a0) * r1, cy + h, cz + Math.sin(a0) * r1];
        const t1: V3 = [cx + Math.cos(a1) * r1, cy + h, cz + Math.sin(a1) * r1];
        this.quad(b0, b1, t1, t0, color, glow, hint);
        if (cap) this.tri([cx, cy + h, cz], t0, t1, color, glow, [0, 1, 0]);
      }
    }
  }

  /** Four-sided pyramid with a rectangular base (half sizes hw, hd). */
  pyramid(cx: number, y: number, cz: number, hw: number, hd: number, h: number, color: THREE.Color, glow = 0) {
    const ap: V3 = [cx, y + h, cz];
    const c: V3[] = [[cx - hw, y, cz - hd], [cx + hw, y, cz - hd], [cx + hw, y, cz + hd], [cx - hw, y, cz + hd]];
    for (let i = 0; i < 4; i++) {
      const a = c[i], b = c[(i + 1) % 4];
      const mx = (a[0] + b[0]) / 2 - cx, mz = (a[2] + b[2]) / 2 - cz;
      this.tri(a, b, ap, color, glow, [mx, 0.4, mz]);
    }
  }

  /** Gable roof with ridge along x (axis 'x') or z (axis 'z'). w = size along x, d = along z (walls), o = overhang. */
  gable(cx: number, y: number, cz: number, w: number, d: number, h: number, o: number, roof: THREE.Color, gableCol: THREE.Color, axis: "x" | "z" = "x") {
    const hx = w / 2 + (axis === "x" ? o : o), hz = d / 2 + o;
    if (axis === "x") {
      const r0: V3 = [cx - hx, y + h, cz], r1: V3 = [cx + hx, y + h, cz];
      this.quad([cx - hx, y, cz + hz], [cx + hx, y, cz + hz], r1, r0, roof, 0, [0, 1, 1]);
      this.quad([cx - hx, y, cz - hz], [cx + hx, y, cz - hz], r1, r0, roof, 0, [0, 1, -1]);
      const ah = (h * d) / 2 / hz;
      for (const s of [-1, 1])
        this.tri([cx + (s * w) / 2, y, cz - d / 2], [cx + (s * w) / 2, y, cz + d / 2], [cx + (s * w) / 2, y + ah, cz], gableCol, 0, [s, 0, 0]);
    } else {
      const hx2 = w / 2 + o, hz2 = d / 2 + o;
      const r0: V3 = [cx, y + h, cz - hz2], r1: V3 = [cx, y + h, cz + hz2];
      this.quad([cx + hx2, y, cz - hz2], [cx + hx2, y, cz + hz2], r1, r0, roof, 0, [1, 1, 0]);
      this.quad([cx - hx2, y, cz - hz2], [cx - hx2, y, cz + hz2], r1, r0, roof, 0, [-1, 1, 0]);
      const ah = (h * w) / 2 / hx2;
      for (const s of [-1, 1])
        this.tri([cx - w / 2, y, cz + (s * d) / 2], [cx + w / 2, y, cz + (s * d) / 2], [cx, y + ah, cz + (s * d) / 2], gableCol, 0, [0, 0, s]);
    }
  }

  /** Small panel proud of a wall: face axis 'x' | 'z', sign +-1, at the given wall plane coordinate. */
  panel(axis: "x" | "z", sign: 1 | -1, plane: number, c1: number, cy: number, w: number, h: number, color: THREE.Color, glow = 0, push = 0.025) {
    const p = plane + sign * push;
    if (axis === "z")
      this.quad([c1 - w / 2, cy - h / 2, p], [c1 + w / 2, cy - h / 2, p], [c1 + w / 2, cy + h / 2, p], [c1 - w / 2, cy + h / 2, p], color, glow, [0, 0, sign]);
    else
      this.quad([p, cy - h / 2, c1 - w / 2], [p, cy - h / 2, c1 + w / 2], [p, cy + h / 2, c1 + w / 2], [p, cy + h / 2, c1 - w / 2], color, glow, [sign, 0, 0]);
  }

  build(opts: BuildOptions = {}): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    if (opts.uv !== false) g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.color, 3));
    if (opts.glow !== false) g.setAttribute("glow", new THREE.Float32BufferAttribute(this.glow, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Deterministic PRNG. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Icosahedron faces (detail 0) as triangles on a unit sphere. */
export function icoFaces(): V3[][] {
  const t = (1 + Math.sqrt(5)) / 2;
  const raw: V3[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const v = raw.map((p) => { const l = Math.hypot(...p); return [p[0] / l, p[1] / l, p[2] / l] as V3; });
  const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  return f.map((tri) => tri.map((i) => v[i]));
}
