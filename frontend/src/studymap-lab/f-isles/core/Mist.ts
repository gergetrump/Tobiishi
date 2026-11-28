import * as THREE from "three/webgpu";
import { float, max, mix, positionWorld, texture, uniform, vec2, vec3 } from "three/tsl";
import type { Ctx } from "../context";

/** A circular patch of the map that is not generated yet (hidden in mist). */
export interface MistZone {
  x: number;
  z: number;
  radius: number;
  /** Densest the mist gets inside the zone, 0..1 (default 1). */
  peak?: number;
  /** Fraction of the radius that stays at full density before it thins out (default 0.5). */
  core?: number;
}

const SIZE = 256;
/** Gap between the outermost tile centre and the hexagon border (world units). */
const HEX_MARGIN = 6;
/** The map border stays completely clear this far beyond the bounds, then thickens into mist over BORDER_WIDTH. */
const CLEAR_BEYOND = 8;
const BORDER_WIDTH = 14;

/**
 * Soft mist over the borders of the map and over areas that are not generated yet. A small blurred density texture in
 * world space; every lit material mixes towards the sky colour by that density (with slowly drifting wisps), so
 * tiles, trees, water and grass fade out together.
 */
export class Mist {
  /** Overall strength, 0..1. */
  strength = uniform(1);
  private origin = uniform(vec2(0, 0));
  private extent = uniform(1);
  /** Two channels: R = border mist, G = mist over ungenerated zones. */
  private data = new Uint8Array(SIZE * SIZE * 2);
  readonly texture: THREE.DataTexture;

  constructor(private ctx: Ctx) {
    this.texture = new THREE.DataTexture(this.data, SIZE, SIZE, THREE.RGFormat, THREE.UnsignedByteType);
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  /**
   * Describe the visible world: a hexagonal clear region (pointy-top, like the tiles) that just contains `points`
   * plus a margin, mist thickening outside its border, and mist inside each zone.
   */
  setHexRegion(points: { x: number; z: number }[], zones: MistZone[] = []) {
    // pointy-top hexagon: its flat sides face the six directions at multiples of 60 degrees
    const normals = Array.from({ length: 6 }, (_, k) => ({ x: Math.cos((k * Math.PI) / 3), z: Math.sin((k * Math.PI) / 3) }));
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of points) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    let apothem = 0;
    for (const p of points)
      for (const n of normals) apothem = Math.max(apothem, (p.x - cx) * n.x + (p.z - cz) * n.z);
    apothem += HEX_MARGIN;

    const reach = apothem / Math.cos(Math.PI / 6) + CLEAR_BEYOND + BORDER_WIDTH + 10;
    const originX = cx - reach, originZ = cz - reach;
    const extent = reach * 2;
    this.origin.value.set(originX, originZ);
    this.extent.value = extent;

    const raw = new Float32Array(SIZE * SIZE);
    const rawZones = new Float32Array(SIZE * SIZE);
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const x = originX + ((i + 0.5) / SIZE) * extent;
        const z = originZ + ((j + 0.5) / SIZE) * extent;
        let far = -Infinity;
        for (const n of normals) far = Math.max(far, (x - cx) * n.x + (z - cz) * n.z);
        const outside = far - apothem; // > 0 beyond the hexagon's border
        raw[j * SIZE + i] = smoothstep(CLEAR_BEYOND, CLEAR_BEYOND + BORDER_WIDTH, outside);
        let zoneMist = 0;
        for (const zone of zones) {
          const d = Math.hypot(x - zone.x, z - zone.z);
          zoneMist = Math.max(zoneMist, (1 - smoothstep((zone.core ?? 0.5) * zone.radius, zone.radius, d)) * (zone.peak ?? 1));
        }
        rawZones[j * SIZE + i] = zoneMist;
      }
    }
    const soft = boxBlur(boxBlur(raw, SIZE, 2), SIZE, 2);
    const softZones = boxBlur(boxBlur(rawZones, SIZE, 3), SIZE, 3);
    for (let o = 0; o < raw.length; o++) {
      this.data[o * 2] = Math.round(Math.min(1, soft[o]) * 255);
      this.data[o * 2 + 1] = Math.round(Math.min(1, softZones[o]) * 255);
    }
    this.texture.needsUpdate = true;
  }

  /**
   * TSL: mist density (0..1) at a world x/z vec2 node, with slowly drifting wisps. `zoneAmount` scales the mist over
   * ungenerated zones (ground can stay more visible than buildings and trees); the map border is always full.
   */
  density(worldXZ: any, zoneAmount: any = 1) {
    const { ctx } = this;
    const sample = texture(this.texture, worldXZ.sub(this.origin).div(this.extent));
    const base = max(sample.r, sample.g.mul(zoneAmount));
    const drift = ctx.wind.direction.mul(ctx.wind.localTime.mul(0.6));
    const wisp = texture(ctx.noises.perlin, worldXZ.mul(0.035).add(drift)).r;
    // the thick middle stays solid, the thin edges get wispy
    const wispy = base.mul(float(0.7).add(wisp.mul(0.6))).clamp(0, 1);
    return mix(wispy, base, base.mul(base)).mul(this.strength);
  }

  /** TSL: blend a colour node into the mist colour (the sky) by the density at the fragment. */
  apply(colorNode: any, zoneAmount: any = 1) {
    const sky = this.ctx.fog.color;
    const haze = mix(sky, vec3(1), 0.3);
    return mix(colorNode, haze, this.density(positionWorld.xz, zoneAmount));
  }
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function boxBlur(src: Float32Array, n: number, radius: number): Float32Array {
  const tmp = new Float32Array(n * n);
  const out = new Float32Array(n * n);
  const w = radius * 2 + 1;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) s += src[y * n + Math.min(n - 1, Math.max(0, x + k))];
      tmp[y * n + x] = s / w;
    }
  for (let x = 0; x < n; x++)
    for (let y = 0; y < n; y++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) s += tmp[Math.min(n - 1, Math.max(0, y + k)) * n + x];
      out[y * n + x] = s / w;
    }
  return out;
}
