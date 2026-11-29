import * as THREE from "three/webgpu";
import { float, max, mix, positionWorld, smoothstep as tslSmoothstep, texture, uniform, vec2, vec3 } from "three/tsl";
import type { Ctx } from "../context";

/** A circular patch of the map that is not generated yet (hidden in mist). */
export interface MistZone {
  x: number;
  z: number;
  radius: number;
  /** A shifting veil instead of solid mist: thinner, with drifting gaps that let the ground show through. */
  veil?: boolean;
  /** Densest the mist gets inside the zone, 0..1 (default 1). */
  peak?: number;
  /** Fraction of the radius that stays at full density before it thins out (default 0.45). */
  core?: number;
}

const SIZE = 256;
/** Gap between the outermost tile centre and the hexagon border (world units). */
const HEX_MARGIN = 6;
/** The map border stays completely clear this far beyond the bounds, then thickens into mist over BORDER_WIDTH. */
const CLEAR_BEYOND = 8;
const BORDER_WIDTH = 14;
/** Zone fog has a rolling top: the ground, trees and walls sink into it while roofs poke out above (world y). */
const FOG_TOP = 3.0;
const FOG_TOP_ROLL = 1.7;
const FOG_TOP_SOFT = 1.3;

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
  /** Two channels: R = map-border mist, G = fog over ungenerated zones. */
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
        // local patch, as in the first mist: solid core to 45% of the radius, then a long soft fall-off
        let zoneMist = 0;
        for (const zone of zones) {
          const d = Math.hypot(x - zone.x, z - zone.z);
          const m = (1 - smoothstep((zone.core ?? 0.45) * zone.radius, zone.radius, d)) * (zone.peak ?? 1);
          zoneMist = Math.max(zoneMist, m);
        }
        rawZones[j * SIZE + i] = zoneMist;
      }
    }
    const soft = boxBlur(boxBlur(raw, SIZE, 2), SIZE, 2);
    const softZones = boxBlur(boxBlur(rawZones, SIZE, 3), SIZE, 3);
    for (let o = 0; o < raw.length; o++) {
      this.data[o * 2] = Math.round(Math.min(1, soft[o]) * 255);
      this.data[o * 2 + 1] = Math.round(Math.min(1, smoothstep(0, 0.85, softZones[o])) * 255);
    }
    this.texture.needsUpdate = true;
  }

  /** TSL: mist density (0..1) at a world x/z vec2 node, with slowly drifting wisps. */
  /** TSL: map-border mist and zone fog densities (each 0..1) at a world x/z vec2 node, plus the fog's puff value. */
  private parts(worldXZ: any) {
    const { ctx } = this;
    const sample = texture(this.texture, worldXZ.sub(this.origin).div(this.extent));
    const drift = ctx.wind.direction.mul(ctx.wind.localTime.mul(0.6));
    // border mist: thick middle stays solid, the thin edges get wispy
    const wisp = texture(ctx.noises.perlin, worldXZ.mul(0.035).add(drift)).r;
    const baseB = sample.r;
    const border = mix(baseB.mul(float(0.7).add(wisp.mul(0.6))).clamp(0, 1), baseB, baseB.mul(baseB));
    // zone fog: billowy smoke. Two noise octaves drifting in different directions make puffs and thin gaps, so it
    // stays partly see-through (houses and trees show as soft shapes) and rolls slowly instead of sitting flat.
    const n1 = texture(ctx.noises.perlin, worldXZ.mul(0.065).add(drift.mul(0.35))).r;
    const n2 = texture(ctx.noises.perlin, worldXZ.mul(0.15).sub(drift.mul(0.5))).r;
    const puff = n1.mul(0.6).add(n2.mul(0.4)).toVar();
    const z = sample.g.toVar();
    const raw = z.mul(float(0.12).add(puff.mul(1.15))).toVar();
    // height: a rolling top (puffs raise it, gaps lower it); fragments above it are not fogged, so rooftops stay visible
    const top = float(FOG_TOP).add(puff.sub(0.5).mul(2 * FOG_TOP_ROLL)).toVar();
    const below = float(1).sub(tslSmoothstep(top.sub(FOG_TOP_SOFT), top.add(FOG_TOP_SOFT), positionWorld.y));
    // denser towards the ground: low fog is thicker and more opaque, thinning out towards the rolling top
    const low = float(1).sub(tslSmoothstep(0.0, top, positionWorld.y)).toVar();
    const zone = tslSmoothstep(0.2, 0.98, raw.add(z.mul(low).mul(0.35))).mul(float(0.88).add(low.mul(0.1))).mul(below);
    return { border: border.mul(this.strength), zone: zone.mul(this.strength), puff };
  }

  /** TSL: total mist density (0..1) at a world x/z vec2 node. */
  density(worldXZ: any) {
    const { border, zone } = this.parts(worldXZ);
    return float(1).sub(float(1).sub(border).mul(float(1).sub(zone)));
  }

  /** TSL: blend a colour node into the mist: sky haze at the map border, warm cream smoke over ungenerated zones. */
  apply(colorNode: any) {
    const { ctx } = this;
    const { border, zone, puff } = this.parts(positionWorld.xz);
    const sky = ctx.fog.color;
    const hazeSky = mix(sky, vec3(1), 0.3);
    // smoke colour: warm cream by day, a cool dim blue-grey at night, lighter and darker in the puffs
    const smoke = mix(vec3(0.82, 0.76, 0.66), vec3(0.3, 0.3, 0.46), ctx.night.mul(0.85)).mul(float(0.66).add(puff.mul(0.6)));
    return mix(mix(colorNode, hazeSky, border), smoke, zone);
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
