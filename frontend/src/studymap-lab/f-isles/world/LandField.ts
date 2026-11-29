import * as THREE from "three/webgpu";
import { texture, uniform, vec2 } from "three/tsl";
import { fromPixel, key } from "../../core/hex";
import { HEX_SIZE, MAX_STEP, STEP_HEIGHT } from "../constants";
import type { MapData } from "../data/types";

/**
 * Rasterised description of the map used by water, grass and ships.
 * Channels (0..1): R = tile height / max height, G = grass mask, B = shore closeness (1 on land, falling to 0 at
 * `MAX_DIST` world units from the coast), A = land mask.
 */
const SIZE = 1024;
export const MAX_DIST = 14;

export class LandField {
  readonly texture: THREE.DataTexture;
  /** World-space square covered by the texture (it follows the map when `rebuild` is called). */
  minX = 0;
  minZ = 0;
  extent = 1;
  /** The same square for shaders. */
  readonly origin = uniform(vec2(0, 0));
  readonly extentUniform = uniform(1);
  /** Distance to the nearest land in world units (0 on land). Same layout as the texture. */
  dist: Float32Array = new Float32Array(0);
  land: Uint8Array = new Uint8Array(0);
  private data = new Uint16Array(SIZE * SIZE * 4);

  constructor(map: MapData) {
    // Half floats: the shore channel keeps ~0.01 world units of precision, so thin isolines stay smooth
    this.texture = new THREE.DataTexture(this.data, SIZE, SIZE, THREE.RGBAFormat, THREE.HalfFloatType);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.rebuild(map);
  }

  /** Rasterise `map` again (after islands were added, removed or reshaped). Shaders keep using the same texture. */
  rebuild(map: MapData) {
    const b = map.bounds;
    const pad = MAX_DIST;
    const extent = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + pad * 2;
    this.extent = extent;
    this.minX = (b.minX + b.maxX) / 2 - extent / 2;
    this.minZ = (b.minZ + b.maxZ) / 2 - extent / 2;
    this.origin.value.set(this.minX, this.minZ);
    this.extentUniform.value = extent;

    const texel = extent / SIZE;
    const data = this.data;
    data.fill(0);
    this.land = new Uint8Array(SIZE * SIZE);
    const maxH = MAX_STEP * STEP_HEIGHT;
    const grass = new Float32Array(SIZE * SIZE);

    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const x = this.minX + (i + 0.5) * texel;
        const z = this.minZ + (j + 0.5) * texel;
        const h = fromPixel(x, z, HEX_SIZE);
        const ti = map.byKey.get(key(h));
        const o = j * SIZE + i;
        if (ti === undefined) continue;
        const t = map.tiles[ti];
        this.land[o] = 1;
        data[o * 4] = half(t.height / maxH);
        grass[o] = t.biome === "bare" || t.biome === "rocky" || t.biome === "sand" || t.biome === "snow" ? 0 : 1;
      }
    }

    this.dist = distanceToLand(this.land, SIZE, texel);
    // The texture copy is smoothed so ripple lines that follow the coast are not stair-stepped by the hex raster
    const smooth = smoothOnWater(this.dist, this.land, SIZE, Math.max(1, Math.round(0.35 / texel)));
    for (let o = 0; o < SIZE * SIZE; o++) {
      const onLand = this.land[o] === 1;
      data[o * 4 + 1] = half(grass[o]);
      data[o * 4 + 2] = half(onLand ? 1 : shoreRamp(smooth[o]));
      data[o * 4 + 3] = half(onLand ? 1 : 0);
    }

    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
  }

  /** TSL: sample the field at a world x/z vec2 node. Returns a vec4 node (R height, G grass, B shore, A land). */
  node(worldXZ: any) {
    return texture(this.texture, worldXZ.sub(this.origin).div(this.extentUniform));
  }

  private idx(x: number, z: number) {
    const i = Math.floor(((x - this.minX) / this.extent) * SIZE);
    const j = Math.floor(((z - this.minZ) / this.extent) * SIZE);
    if (i < 0 || j < 0 || i >= SIZE || j >= SIZE) return -1;
    return j * SIZE + i;
  }
  isLand(x: number, z: number) {
    const o = this.idx(x, z);
    return o >= 0 && this.land[o] === 1;
  }
  /** World-unit distance to the nearest land; large outside the field. */
  distanceAt(x: number, z: number) {
    const o = this.idx(x, z);
    return o < 0 ? 1e3 : this.dist[o];
  }
}

const half = (v: number) => THREE.DataUtils.toHalfFloat(v);

/**
 * Shore closeness by distance from the coast (world units): 1 at the coast, 0 from about 12 units out. The shape
 * (a short plateau, then a long smooth fall) is the profile the ripple and shore thresholds were tuned for.
 */
const RAMP_D = [0, 0.75, 2.9, 5, 6, 6.8, 8.2, 9.8, 12];
const RAMP_B = [1, 0.95, 0.8, 0.6, 0.4, 0.23, 0.13, 0.05, 0];
function shoreRamp(d: number): number {
  if (d >= RAMP_D[RAMP_D.length - 1]) return 0;
  let i = 1;
  while (RAMP_D[i] < d) i++;
  const t = (d - RAMP_D[i - 1]) / (RAMP_D[i] - RAMP_D[i - 1]);
  return RAMP_B[i - 1] + (RAMP_B[i] - RAMP_B[i - 1]) * t;
}

/** Two box-blur passes (horizontal + vertical, twice) of the water cells; land stays at 0. */
function smoothOnWater(dist: Float32Array, land: Uint8Array, n: number, radius: number): Float32Array {
  let a = Float32Array.from(dist, (d) => Math.min(d, MAX_DIST * 1.5));
  let b = new Float32Array(n * n);
  const blur = (src: Float32Array, dst: Float32Array, stride: number, lineStride: number) => {
    const w = radius * 2 + 1;
    for (let l = 0; l < n; l++) {
      const base = l * lineStride;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += src[base + Math.min(n - 1, Math.max(0, k)) * stride];
      for (let k = 0; k < n; k++) {
        dst[base + k * stride] = sum / w;
        sum += src[base + Math.min(n - 1, k + radius + 1) * stride] - src[base + Math.max(0, k - radius) * stride];
      }
    }
  };
  for (let pass = 0; pass < 2; pass++) {
    blur(a, b, 1, n);
    blur(b, a, n, 1);
  }
  for (let o = 0; o < n * n; o++) if (land[o]) a[o] = 0;
  return a;
}

/** Exact euclidean distance transform (Felzenszwalb & Huttenlocher), in world units. */
function distanceToLand(land: Uint8Array, n: number, texel: number): Float32Array {
  const INF = 1e12;
  const f = new Float64Array(n * n);
  for (let o = 0; o < n * n; o++) f[o] = land[o] ? 0 : INF;
  const d = new Float64Array(Math.max(n, 1));
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const pass = (get: (k: number) => number, set: (k: number, val: number) => void) => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s: number;
      for (;;) {
        const p = v[k];
        s = (get(q) + q * q - (get(p) + p * p)) / (2 * q - 2 * p);
        if (s <= z[k] && k > 0) k--;
        else break;
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      const p = v[k];
      d[q] = (q - p) * (q - p) + get(p);
    }
    for (let q = 0; q < n; q++) set(q, d[q]);
  };
  for (let i = 0; i < n; i++) pass((k) => f[k * n + i], (k, val) => (f[k * n + i] = val));
  for (let j = 0; j < n; j++) pass((k) => f[j * n + k], (k, val) => (f[j * n + k] = val));
  const out = new Float32Array(n * n);
  for (let o = 0; o < n * n; o++) out[o] = f[o] >= INF ? 1e3 : Math.sqrt(f[o]) * texel;
  return out;
}
