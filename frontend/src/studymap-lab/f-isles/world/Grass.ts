import * as THREE from "three/webgpu";
import {
  Fn, abs, atan, attribute, cameraPosition, color, float, mix, mod, rotateUV, select, smoothstep, step, texture,
  uniform, varying, vec2, vec3, vertexIndex,
} from "three/tsl";
import { rng } from "../../core/rng";
import type { Ctx } from "../context";
import { HEX_SIZE } from "../constants";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { ROAD_WIDTH, buildRoadMeshData } from "./geometry/roads";
import type { World } from "./World";
import type { MapData } from "../data/types";

/* ---------- tunables ---------- */

/** Tufts in the fixed buffer, laid out as a low-discrepancy sequence so any prefix is evenly spread. */
const TUFTS = 24000;
const BLADES_PER_TUFT = 5;
/**
 * Edge lengths of the wrapped square field; the smallest one covering the visible ground is used. The last level is
 * the whole map (it stops following the camera), so far views spend every tuft on land.
 */
const FIELD_SIZES = [24, 40, 64, 100];
/** Blades grow with the field: height ~ (size / smallest)^HEIGHT_GROWTH keeps tufts readable when zoomed out. */
const HEIGHT_GROWTH = 0.55;
const WIDTH_GROWTH = 0.62;
/** Fully grown up to FAR_START zoom, thinning to FAR_KEEP of the height at zoom 1 (never fully gone). */
const FAR_START = 0.88;
const FAR_KEEP = 0.6;
const BLADE_WIDTH = 0.075;
const BLADE_HEIGHT = 0.36;
/** Tuft radius as a multiple of the blade height. */
const TUFT_SPREAD = 0.4;
const COLOR_DEEP = "#3f9a3e";
const COLOR_FRESH = "#79c043";
const COLOR_WARM = "#c3c13a";

/** Grass-free band around road ribbons: ribbon half width plus a margin that grows with the blade size. */
const ROAD_MASK_SIZE = 512;
const ROAD_MASK_RANGE = 1.5;

/**
 * Tufts of grass: one fixed buffer of blades whose xz positions are wrapped around the visible ground centre, so the
 * field follows the camera. Blades stand at the tile height (and rise with the hover lift), are hidden where there is
 * no grass or a road, and get larger and sparser as the camera zooms out so they read as green tufts on the tiles.
 */
export class Grass {
  readonly mesh: THREE.Mesh;
  private geometry: THREE.BufferGeometry;
  private size = uniform(FIELD_SIZES[0]);
  private fade = uniform(1);
  private grow = uniform(1);
  private heightScale = uniform(1);
  private widthScale = uniform(1);
  private center = uniform(new THREE.Vector2());
  private level = 0;
  private levels: number[] = [FIELD_SIZES[0]];
  private mapCenter = new THREE.Vector2();
  /** Per-tile lookup texture: its hex origin and size, and the node that samples it (the texture is swapped on refresh). */
  private tableOrigin = uniform(new THREE.Vector2());
  private tableSize = uniform(new THREE.Vector2(1, 1));
  private tableNode: any = null;
  private tableTex: THREE.DataTexture | null = null;
  private roadTex: THREE.DataTexture;
  private tick = () => this.update();
  private growValue = 1;
  private lastNow = performance.now();

  constructor(private ctx: Ctx, private world: Pick<World, "map" | "lift" | "land" | "view">) {
    const { lift, land } = world;

    // ----- blade buffer: each blade is 3 vertices that share the tuft centre, the blade offset and a random -----
    const blades = TUFTS * BLADES_PER_TUFT;
    const rnd = rng(4711);
    const position = new Float32Array(blades * 3 * 2);
    const offset = new Float32Array(blades * 3 * 2);
    const randomness = new Float32Array(blades * 3);
    const a1 = 0.7548776662466927, a2 = 0.5698402909980532; // R2 sequence
    const jitter = 0.5 / Math.sqrt(TUFTS);
    for (let t = 0; t < TUFTS; t++) {
      const cx = ((0.5 + t * a1) % 1) - 0.5 + (rnd() - 0.5) * jitter;
      const cz = ((0.5 + t * a2) % 1) - 0.5 + (rnd() - 0.5) * jitter;
      for (let k = 0; k < BLADES_PER_TUFT; k++) {
        const i = t * BLADES_PER_TUFT + k;
        const ang = (k + rnd() * 0.8) / BLADES_PER_TUFT * Math.PI * 2;
        const rad = k === 0 ? rnd() * 0.25 : 0.35 + rnd() * 0.65;
        const ox = Math.cos(ang) * rad, oz = Math.sin(ang) * rad;
        const r = rnd();
        for (let v = 0; v < 3; v++) {
          position.set([cx, cz], (i * 3 + v) * 2);
          offset.set([ox, oz], (i * 3 + v) * 2);
          randomness[i * 3 + v] = r;
        }
      }
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
    this.geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 2));
    this.geometry.setAttribute("offset", new THREE.Float32BufferAttribute(offset, 2));
    this.geometry.setAttribute("heightRandomness", new THREE.Float32BufferAttribute(randomness, 1));

    const roadTex = this.roadTex = new THREE.DataTexture(new Uint8Array(ROAD_MASK_SIZE * ROAD_MASK_SIZE * 4), ROAD_MASK_SIZE, ROAD_MASK_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
    roadTex.magFilter = roadTex.minFilter = THREE.LinearFilter;
    roadTex.wrapS = roadTex.wrapT = THREE.ClampToEdgeWrapping;
    roadTex.generateMipmaps = false;
    this.refresh();
    const tableTex = this.tableTex!;

    /** TSL: table entry (index, height, grass) of the hex under a world xz. Same rounding as core/hex. */
    const tileAt = (xz: any) => {
      const q = xz.x.mul(Math.sqrt(3) / 3).sub(xz.y.div(3)).div(HEX_SIZE);
      const r = xz.y.mul(2 / 3).div(HEX_SIZE);
      const s = q.add(r).negate();
      const rq = q.round(), rr = r.round(), rs = s.round();
      const dq = abs(rq.sub(q)), dr = abs(rr.sub(r)), ds = abs(rs.sub(s));
      const useQ = dq.greaterThan(dr).and(dq.greaterThan(ds));
      const useR = useQ.not().and(dr.greaterThan(ds));
      const fq = select(useQ, rr.add(rs).negate(), rq);
      const fr = select(useR, rq.add(rs).negate(), rr);
      const node = texture(tableTex, vec2(fq, fr).sub(this.tableOrigin).add(0.5).div(this.tableSize));
      this.tableNode = node;
      return node.level(float(0));
    };

    // ----- shader -----
    const loopIndex = varying(vertexIndex.toFloat().mod(3));
    const tipness = varying(step(loopIndex, 0.5));
    const colorMix = varying(float(0));
    const deepMix = varying(float(0));
    const shapeX = select(loopIndex.lessThan(0.5), float(0), select(loopIndex.lessThan(1.5), float(1), float(-1)));
    const shapeY = select(loopIndex.lessThan(0.5), float(1), float(0));

    const material = new DefaultMaterial(ctx, {
      colorNode: Fn(() => {
        const base = mix(color(COLOR_FRESH), color(COLOR_WARM), colorMix);
        return mix(base, color(COLOR_DEEP), deepMix).mul(tipness.mul(0.28).add(0.86));
      })(),
      normalNode: vec3(0, 1, 0),
      shadowNode: tipness.oneMinus().mul(0.55),
    });
    material.positionNode = Fn(() => {
      const pos = attribute("position", "vec2");
      const off = attribute("offset", "vec2");
      const rand = attribute("heightRandomness", "float");
      const size = this.size;

      // wrapped tuft centre, then the blade inside the tuft
      const loop = pos.mul(size).sub(this.center);
      loop.assign(mod(loop.add(size.mul(0.5)), size).sub(size.mul(0.5)));
      const tuft = loop.add(this.center);
      const spread = float(BLADE_HEIGHT * TUFT_SPREAD).mul(this.heightScale);
      const xz = tuft.add(off.mul(spread));

      const tile = tileAt(xz);
      const lf = land.node(xz).level(float(0));
      const grassHere = step(0.99, lf.g).mul(step(0.99, lf.a)).mul(tile.b);

      // roads: clear band around the ribbons, wider for bigger blades
      const roadDist = texture(roadTex, xz.sub(land.origin).div(land.extentUniform)).level(float(0)).r.mul(ROAD_MASK_RANGE);
      const bladeW = float(BLADE_WIDTH).mul(this.widthScale);
      const edge = bladeW.mul(1.2).add(ROAD_WIDTH / 2 + 0.04);
      const offRoad = smoothstep(edge, edge.add(0.18), roadDist);

      // patches: low frequency noise decides where tufts grow, a second octave breaks the edges up
      const nPatch = texture(ctx.noises.perlin, tuft.mul(0.085).add(13.7)).r.mul(0.65)
        .add(texture(ctx.noises.perlin, tuft.mul(0.31)).r.mul(0.35));
      const density = smoothstep(0.38, 0.62, nPatch);
      const keep = step(rand.mul(0.85).add(0.1), density);
      // growth of the tile (scene transitions): blades shrink into the ground and grow back
      const tileGrow = float(lift.growOf(tile.r.max(float(0)))).clamp(0, 1.5);
      const present = grassHere.mul(offRoad).mul(keep).mul(this.fade).mul(this.grow).mul(tileGrow);

      const heightVar = texture(ctx.noises.perlin, tuft.mul(0.0321)).r.add(0.5);
      const centreBias = float(1).sub(off.length().mul(0.35));
      const height = float(BLADE_HEIGHT).mul(this.heightScale).mul(rand.mul(0.6).add(0.4)).mul(heightVar).mul(centreBias).mul(present);
      const width = bladeW.mul(present);

      colorMix.assign(texture(ctx.noises.perlin, tuft.mul(0.05)).r.mul(1.4).add(rand.mul(0.35)).sub(0.45).clamp(float(0), float(1)));
      deepMix.assign(smoothstep(0.55, 1, rand).mul(0.55));

      const base = vec3(xz.x, tile.g.add(lift.liftOf(tile.r.max(float(0)))), xz.y);
      const vertex = base.add(vec3(shapeX.mul(width), shapeY.mul(height), 0)).toVar();

      // billboard around the blade centre
      const angle = atan(xz.y.sub(cameraPosition.z), xz.x.sub(cameraPosition.x)).sub(Math.PI * 0.5);
      vertex.xz.assign(rotateUV(vertex.xz, angle, xz));

      // outer blades lean away from the tuft centre; the wind bends the tips
      vertex.addAssign(vec3(off.x, 0, off.y).mul(height).mul(0.45).mul(tipness));
      const wind = ctx.wind.offsetNode(xz).mul(tipness).mul(height).mul(2);
      vertex.addAssign(vec3(wind.x, 0, wind.y));
      return vertex;
    })();

    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    ctx.scene.add(this.mesh);

    ctx.ticker.events.on("tick", this.tick, 10);
  }

  /**
   * Re-read the map (after islands changed): the per-tile lookup (R = lift slot or -1, G = tile height, B = grass
   * allowed, 0 on building tiles), the road mask and the field sizes. The material and its shader stay as they are.
   */
  refresh() {
    const { map, land } = this.world;
    const b = map.bounds;
    const mapSize = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 8;
    this.levels = [...FIELD_SIZES.filter((s) => s < mapSize * 0.85), mapSize];
    this.level = Math.min(this.level, this.levels.length - 1);
    this.mapCenter.set((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2);
    this.size.value = this.levels[this.level];

    let qMin = 0, qMax = 0, rMin = 0, rMax = 0;
    map.tiles.forEach((t, i) => {
      qMin = i ? Math.min(qMin, t.hex.q) : t.hex.q; qMax = i ? Math.max(qMax, t.hex.q) : t.hex.q;
      rMin = i ? Math.min(rMin, t.hex.r) : t.hex.r; rMax = i ? Math.max(rMax, t.hex.r) : t.hex.r;
    });
    qMin -= 1; rMin -= 1;
    const w = qMax - qMin + 2, h = rMax - rMin + 2;
    const table = new Float32Array(w * h * 4);
    for (let i = 0; i < w * h; i++) table[i * 4] = -1;
    for (const t of map.tiles) {
      const o = ((t.hex.r - rMin) * w + (t.hex.q - qMin)) * 4;
      table.set([t.liftIndex ?? t.index, t.height, t.levelId ? 0 : 1, 0], o);
    }
    const tableTex = new THREE.DataTexture(table, w, h, THREE.RGBAFormat, THREE.FloatType);
    tableTex.minFilter = tableTex.magFilter = THREE.NearestFilter;
    tableTex.generateMipmaps = false;
    tableTex.needsUpdate = true;
    this.tableOrigin.value.set(qMin, rMin);
    this.tableSize.value.set(w, h);
    const old = this.tableTex;
    this.tableTex = tableTex;
    if (this.tableNode) this.tableNode.value = tableTex;
    old?.dispose();

    fillRoadMask(this.roadTex, map, land);
  }

  dispose() {
    this.ctx.ticker.events.off("tick", this.tick);
    this.ctx.scene.remove(this.mesh);
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.tableTex?.dispose();
    this.roadTex.dispose();
  }

  private update() {
    const { zoom } = this.world.view;
    const far = THREE.MathUtils.smoothstep(zoom, FAR_START, 1);
    this.fade.value = 1 - (1 - FAR_KEEP) * far;

    const area = this.ctx.optimalArea;
    const last = this.levels.length - 1;

    // pick the smallest wrapped field that still covers the visible ground (some hysteresis to avoid flicker)
    const need = area.radius * 2.1;
    let level = this.level;
    if (need > this.levels[level] && level < last) level++;
    else if (level > 0 && need < this.levels[level - 1] * 0.9) level--;
    if (level !== this.level) {
      this.level = level;
      this.growValue = 0; // regrow after the blades are re-placed, so the switch is not a pop
    }
    const size = this.levels[this.level];
    this.size.value = size;
    if (this.level === last) this.center.value.copy(this.mapCenter);
    else this.center.value.set(area.center.x, area.center.z);

    const now = performance.now();
    this.growValue = Math.min(1, this.growValue + ((now - this.lastNow) / 1000) * 3);
    this.lastNow = now;
    this.grow.value = this.growValue * this.growValue * (3 - 2 * this.growValue);

    // past the whole-map level the field cannot grow any more, so the blades keep growing with the view instead
    const ratio = (size / this.levels[0]) * Math.max(1, need / (size * 0.9)) ** 0.9;
    this.heightScale.value = Math.pow(ratio, HEIGHT_GROWTH);
    this.widthScale.value = Math.pow(ratio, WIDTH_GROWTH);

    // fewer tufts on weak devices; whole tufts only
    const density = this.ctx.quality.level === 0 ? 1 : 0.5;
    const tufts = Math.floor(TUFTS * density);
    this.geometry.setDrawRange(0, tufts * BLADES_PER_TUFT * 3);
  }
}

/**
 * Distance to the nearest road ribbon / bridge deck (world units / ROAD_MASK_RANGE, 0..1) over the land field's
 * square, rasterised from the same geometry the road meshes are built from.
 */
function fillRoadMask(tex: THREE.DataTexture, map: MapData, land: Pick<World["land"], "minX" | "minZ" | "extent">) {
  const n = ROAD_MASK_SIZE;
  const texel = land.extent / n;
  const dist = new Float32Array(n * n).fill(ROAD_MASK_RANGE);
  const data = buildRoadMeshData(map);
  const pad = Math.ceil(ROAD_MASK_RANGE / texel);

  const stamp = (minX: number, maxX: number, minZ: number, maxZ: number, distTo: (x: number, z: number) => number) => {
    const i0 = Math.max(0, Math.floor((minX - land.minX) / texel) - pad), i1 = Math.min(n - 1, Math.floor((maxX - land.minX) / texel) + pad);
    const j0 = Math.max(0, Math.floor((minZ - land.minZ) / texel) - pad), j1 = Math.min(n - 1, Math.floor((maxZ - land.minZ) / texel) + pad);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = distTo(land.minX + (i + 0.5) * texel, land.minZ + (j + 0.5) * texel);
        if (d < dist[j * n + i]) dist[j * n + i] = d;
      }
    }
  };

  for (const { geometry } of data.tiles) {
    const p = geometry.getAttribute("position");
    const idx = geometry.index;
    const tri = idx ? idx.count / 3 : p.count / 3;
    for (let f = 0; f < tri; f++) {
      const ia = idx ? idx.getX(f * 3) : f * 3, ib = idx ? idx.getX(f * 3 + 1) : f * 3 + 1, ic = idx ? idx.getX(f * 3 + 2) : f * 3 + 2;
      const ax = p.getX(ia), az = p.getZ(ia), bx = p.getX(ib), bz = p.getZ(ib), cx = p.getX(ic), cz = p.getZ(ic);
      stamp(Math.min(ax, bx, cx), Math.max(ax, bx, cx), Math.min(az, bz, cz), Math.max(az, bz, cz), (x, z) => distToTriangle(x, z, ax, az, bx, bz, cx, cz));
    }
  }
  const halfDeck = 0.45;
  for (const br of data.bridges) {
    const { start: s, end: e } = br;
    stamp(Math.min(s.x, e.x), Math.max(s.x, e.x), Math.min(s.z, e.z), Math.max(s.z, e.z), (x, z) => Math.max(0, distToSegment(x, z, s.x, s.z, e.x, e.z) - halfDeck));
  }

  const bytes = tex.image.data as Uint8Array;
  for (let o = 0; o < n * n; o++) {
    const v = Math.round((dist[o] / ROAD_MASK_RANGE) * 255);
    bytes[o * 4] = v; bytes[o * 4 + 1] = v; bytes[o * 4 + 2] = v; bytes[o * 4 + 3] = 255;
  }
  tex.needsUpdate = true;
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function distToTriangle(px: number, pz: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number) {
  const s1 = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
  const s2 = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx);
  const s3 = (ax - cx) * (pz - cz) - (az - cz) * (px - cx);
  if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) return 0;
  return Math.min(distToSegment(px, pz, ax, az, bx, bz), distToSegment(px, pz, bx, bz, cx, cz), distToSegment(px, pz, cx, cz, ax, az));
}
