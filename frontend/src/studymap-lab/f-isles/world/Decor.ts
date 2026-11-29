import * as THREE from "three/webgpu";
import {
  Fn, attribute, cos, float, mix, normalLocal, normalWorld, positionLocal, positionWorld, rotateUV, sin, step, texture, uv, vec2, vec3,
} from "three/tsl";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { DIRS, key } from "../../core/hex";
import { rng } from "../../core/rng";
import type { Ctx } from "../context";
import { CHUNK_TILES, HEX_SIZE } from "../constants";
import type { MapData, Tile } from "../data/types";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { bushGeometry, pineGeometry, rockGeometry, roundTreeTrunkGeometry } from "./geometry/nature";
import { MeshBuilder, col } from "./geometry/meshBuilder";
import type { Lift } from "./TileLift";
import type { World } from "./World";

/* ---------- tunables ---------- */

/** Level of detail per kind, by camera distance to the chunk: `steps[i]` is where lod i+1 starts, `hideBeyond` removes the kind. */
const LOD = {
  pine: { steps: [75], hideBeyond: Infinity },
  trunk: { steps: [], hideBeyond: 60 },
  canopy: { steps: [42, 95], hideBeyond: Infinity },
  bush: { steps: [], hideBeyond: 75 },
  rock: { steps: [], hideBeyond: 105 },
  flower: { steps: [], hideBeyond: 42 },
};
type Kind = keyof typeof LOD;
const KINDS = Object.keys(LOD) as Kind[];

/** Leaf palettes (sRGB); the lighter second colour is derived in the shader. */
const LEAVES = { oak: "#4fa83a", birch: "#b4b536", cherry: "#ee8fb0" };
const FLOWER_COLORS = ["#ff7aa8", "#fff3e0", "#ffd23f", "#b79bff"];

const APOTHEM = (HEX_SIZE * Math.sqrt(3)) / 2;
const EDGE_MARGIN = 0.3;
/** Half width of the road corridor that stays free of decor, including the object radius. */
const ROAD_CLEAR = 0.7;

/* ---------- geometry ---------- */

/** Merged camera-facing leaf quads on a sphere with sphere-like normals (toon-lit canopy). */
function foliageGeometry(count: number, quad: number, seed: number, facing: THREE.Quaternion) {
  const rnd = rng(seed);
  const planes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const plane = new THREE.PlaneGeometry(quad, quad);
    const p = new THREE.Vector3().setFromSpherical(new THREE.Spherical(1 - Math.pow(rnd(), 3), Math.PI * 2 * rnd(), Math.PI * rnd()));
    plane.rotateZ(rnd() * 9999);
    plane.translate(p.x, p.y, p.z);
    const n = p.clone().normalize();
    const pos = plane.getAttribute("position");
    const normals = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const m = new THREE.Vector3().fromBufferAttribute(pos, v).lerp(n, 0.85);
      normals.set([m.x, m.y, m.z], v * 3);
    }
    plane.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    planes.push(plane);
  }
  const merged = mergeGeometries(planes)!;
  merged.applyQuaternion(facing); // every quad faces the (fixed) camera direction
  return merged;
}

/** Single cone standing in for a pine when it is far away. */
function farPineGeometry() {
  const g = new THREE.ConeGeometry(0.5, 1.7, 5).toNonIndexed();
  g.translate(0, 0.85, 0);
  const c = col("#2f8240");
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
}

/** Stem plus a flat petal disc; petals are tinted per instance. */
function flowerGeometry() {
  const b = new MeshBuilder();
  b.frustum(0, 0, 0, 0.012, 0.012, 0.26, 4, col("#3f8a3c"));
  b.frustum(0, 0.26, 0, 0.1, 0.07, 0.05, 6, col("#ffffff"));
  b.frustum(0, 0.3, 0, 0.035, 0.0, 0.03, 5, col("#ffd23f"));
  return b.build();
}

/* ---------- placement ---------- */

/** A round tree's canopy: its scale relative to the trunk, and its height above the ground per unit of its scale. */
const CANOPY_SCALE = 0.72;
const CANOPY_RISE = 1.2 / CANOPY_SCALE;

interface Inst { x: number; y: number; z: number; tile: number; scale: number; yaw: number; color: THREE.Color }
interface Spot { x: number; z: number; r: number }

const hexNorm = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(x * 0.5 + z * 0.866025), Math.abs(x * 0.5 - z * 0.866025));

const segDist = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
};

/** Yaw of a level building's door (towards the road leaving the tile), same rule as the building module. */
function doorYaw(map: MapData, ti: number) {
  const t = map.tiles[ti];
  for (const road of map.roads) {
    const n = road.tiles.length;
    let other = -1;
    if (road.tiles[0] === ti) other = road.tiles[1];
    else if (road.tiles[n - 1] === ti) other = road.tiles[n - 2];
    if (other >= 0) return Math.atan2(map.tiles[other].x - t.x, map.tiles[other].z - t.z);
  }
  return (ti % 6) * (Math.PI / 3) + 0.4;
}

interface Chunk {
  center: THREE.Vector3;
  sphere: THREE.Sphere;
  items: Record<Kind, Inst[]>;
  meshes: { kind: Kind; mesh: THREE.InstancedMesh; lods: THREE.BufferGeometry[]; lod: number }[];
}

export class Decor {
  private chunks: Chunk[] = [];
  private lastCam = new THREE.Vector3(Infinity, 0, 0);
  private frustum = new THREE.Frustum();
  private tmpMatrix = new THREE.Matrix4();

  private materials: Record<Kind, THREE.Material>;
  private view: World["view"];
  private tick = () => this.update();
  private onArea = () => { this.lastCam.set(Infinity, 0, 0); };

  constructor(private ctx: Ctx, world: { map: MapData; lift: Lift; view: World["view"] }) {
    const { map, lift, view } = world;
    this.view = view;

    const facing = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3().setFromSphericalCoords(1, view.phi, view.theta),
    );
    const base: Record<Kind, THREE.BufferGeometry[]> = {
      pine: [pineGeometry(), farPineGeometry()],
      trunk: [roundTreeTrunkGeometry()],
      canopy: [foliageGeometry(80, 0.8, 11, facing), foliageGeometry(16, 1.75, 12, facing), foliageGeometry(5, 3.1, 13, facing)],
      bush: [bushGeometry()],
      rock: [rockGeometry(3)],
      flower: [flowerGeometry()],
    };
    const materials = this.materials = this.makeMaterials(ctx, lift);

    // chunk the placed instances by axial coordinates
    const byChunk = new Map<string, Chunk>();
    for (const t of map.tiles) {
      const k = `${Math.floor(t.hex.q / CHUNK_TILES)},${Math.floor(t.hex.r / CHUNK_TILES)}`;
      let c = byChunk.get(k);
      if (!c) {
        c = { center: new THREE.Vector3(), sphere: new THREE.Sphere(), items: { pine: [], trunk: [], canopy: [], bush: [], rock: [], flower: [] }, meshes: [] };
        byChunk.set(k, c);
      }
      this.place(map, t, c.items);
    }

    for (const chunk of byChunk.values()) {
      const box = new THREE.Box3();
      for (const kind of KINDS) for (const i of chunk.items[kind]) box.expandByPoint(new THREE.Vector3(i.x, i.y, i.z));
      if (box.isEmpty()) continue;
      box.getBoundingSphere(chunk.sphere);
      chunk.sphere.radius += 3;
      chunk.center.copy(chunk.sphere.center);
      for (const kind of KINDS) {
        const items = chunk.items[kind];
        if (items.length) chunk.meshes.push(this.makeMesh(kind, items, base[kind], materials[kind], chunk.sphere));
      }
      for (const m of chunk.meshes) ctx.scene.add(m.mesh);
      this.chunks.push(chunk);
    }

    ctx.ticker.events.on("tick", this.tick, 10);
    view.events.on("areaChange", this.onArea);
  }

  /** All meshes (to hide them until their shaders are compiled). */
  get meshes() {
    return this.chunks.flatMap((c) => c.meshes.map((m) => m.mesh));
  }

  dispose() {
    this.ctx.ticker.events.off("tick", this.tick);
    this.view.events.off("areaChange", this.onArea);
    for (const chunk of this.chunks) for (const m of chunk.meshes) {
      this.ctx.scene.remove(m.mesh);
      // the base geometries are shared by the lods; only the per-chunk instance buffers are this chunk's own
      for (const g of m.lods) g.dispose();
      m.mesh.dispose();
    }
    this.chunks = [];
    for (const m of Object.values(this.materials)) m.dispose();
  }

  /* ----- placement of one tile ----- */

  private roadSegments = new WeakMap<MapData, Map<number, number[][]>>();

  private segmentsOf(map: MapData, ti: number) {
    let all = this.roadSegments.get(map);
    if (!all) {
      all = new Map();
      for (const road of map.roads) {
        road.tiles.forEach((idx, k) => {
          const t = map.tiles[idx];
          const list = all!.get(idx) ?? [];
          for (const o of [road.tiles[k - 1], road.tiles[k + 1]]) {
            if (o === undefined) continue;
            const n = map.tiles[o];
            list.push([0, 0, (n.x - t.x) / 2, (n.z - t.z) / 2]);
          }
          all!.set(idx, list);
        });
      }
      this.roadSegments.set(map, all);
    }
    return all.get(ti);
  }

  private place(map: MapData, t: Tile, out: Record<Kind, Inst[]>) {
    // seeded by the hex, not the tile index: a tile keeps its trees when its island is rebuilt around it
    const rnd = rng((Math.imul(t.hex.q, 73856093) ^ Math.imul(t.hex.r, 19349663)) >>> 0);
    const between = (a: number, b: number) => a + rnd() * (b - a);
    const count = (a: number, b: number) => Math.floor(between(a, b + 1));
    const segs = this.segmentsOf(map, t.index);
    const spots: Spot[] = [];

    /** Random free spots in the annulus rMin..rMax (optionally within an angular wedge), spaced by their radii. */
    const scatter = (n: number, rMin: number, rMax: number, radius: number, wedge?: [number, number]) => {
      const found: Spot[] = [];
      for (let k = 0; k < n; k++) {
        for (let tries = 0; tries < 30; tries++) {
          const a = wedge ? wedge[0] + (rnd() - 0.5) * wedge[1] : rnd() * Math.PI * 2;
          const r = Math.sqrt(between(rMin * rMin, rMax * rMax));
          const x = Math.sin(a) * r, z = Math.cos(a) * r;
          if (hexNorm(x, z) > APOTHEM - EDGE_MARGIN - radius * 0.5) continue;
          if (segs && (r < 0.9 || segs.some((s) => segDist(x, z, s[0], s[1], s[2], s[3]) < ROAD_CLEAR + radius * 0.3))) continue;
          if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < (s.r + radius) * 0.75)) continue;
          const spot = { x, z, r: radius };
          spots.push(spot);
          found.push(spot);
          break;
        }
      }
      return found;
    };

    const tint = (spread = 0.1) => { const v = 1 + (rnd() - 0.5) * 2 * spread; return new THREE.Color(v, v, v); };
    const push = (kind: Kind, s: Spot, scale: number, color: THREE.Color, yOff = 0, yaw = rnd() * Math.PI * 2) =>
      out[kind].push({ x: t.x + s.x, y: t.height + yOff, z: t.z + s.z, tile: t.index, scale, yaw, color });
    const roundTree = (s: Spot) => {
      const scale = between(0.8, 1.3);
      push("trunk", s, scale, tint());
      const pick = rnd();
      const leaf = new THREE.Color(pick < 0.7 ? LEAVES.oak : pick < 0.97 ? LEAVES.birch : LEAVES.cherry).offsetHSL((rnd() - 0.5) * 0.04, 0, (rnd() - 0.5) * 0.06);
      push("canopy", s, CANOPY_SCALE * scale, leaf, CANOPY_SCALE * CANOPY_RISE * scale, 0);
    };
    const pine = (s: Spot) => push("pine", s, between(0.8, 1.3), tint());
    const bush = (s: Spot) => push("bush", s, between(0.8, 1.3), tint(0.12));
    const rock = (s: Spot) => push("rock", s, between(0.4, 0.9), tint(0.12));
    const flowers = (n: number) => {
      for (const c of scatter(n, 0.4, 1.5, 0.35)) {
        const color = new THREE.Color(FLOWER_COLORS[Math.floor(rnd() * FLOWER_COLORS.length)]);
        for (let k = count(3, 5); k > 0; k--) {
          const s = { x: c.x + between(-0.28, 0.28), z: c.z + between(-0.28, 0.28), r: 0 };
          if (hexNorm(s.x, s.z) < APOTHEM - EDGE_MARGIN) push("flower", s, between(0.7, 1.2), color);
        }
      }
    };

    if (t.levelId) {
      // building in the middle: a couple of pines or bushes on the side opposite the door
      const away = doorYaw(map, t.index) + Math.PI;
      // low bushes only: the progress ring lies on the ground around the house and must stay visible
      for (const s of scatter(count(1, 2), 1.3, 1.7, 0.4, [away, 1.1])) bush(s);
      return;
    }
    // a clearing around level buildings: tiles next to one get flowers, bushes and rocks, no trees
    if (DIRS.some((d) => { const ni = map.byKey.get(key({ q: t.hex.q + d.q, r: t.hex.r + d.r })); return ni !== undefined && !!map.tiles[ni].levelId; })) {
      flowers(count(2, 5));
      if (rnd() < 0.4) for (const s of scatter(1, 0.4, 1.4, 0.35)) bush(s);
      if (rnd() < 0.2) for (const s of scatter(1, 0.4, 1.4, 0.5)) rock(s);
      return;
    }
    switch (t.biome) {
      case "forest":
        for (const s of scatter(count(2, 4), 0.5, 1.5, 0.8)) roundTree(s);
        for (const s of scatter(count(1, 3), 0.4, 1.5, 0.35)) bush(s);
        break;
      case "pines":
        for (const s of scatter(count(3, 5), 0.3, 1.5, 0.5)) pine(s);
        if (rnd() < 0.4) for (const s of scatter(1, 0.4, 1.5, 0.45)) rock(s);
        break;
      case "meadow":
        flowers(count(3, 6));
        if (rnd() < 0.5) for (const s of scatter(1, 0.5, 1.5, 0.35)) bush(s);
        if (rnd() < 0.2) for (const s of scatter(1, 0.3, 1.0, 0.8)) roundTree(s);
        break;
      case "rocky":
        for (const s of scatter(count(2, 4), 0.3, 1.5, 0.5)) rock(s);
        if (rnd() < 0.4) for (const s of scatter(1, 0.5, 1.4, 0.5)) pine(s);
        break;
      case "bare":
        if (rnd() < 0.5) for (const s of scatter(1, 0.4, 1.4, 0.5)) rock(s);
        break;
      case "sand":
        if (rnd() < 0.3) for (const s of scatter(1, 0.4, 1.4, 0.5)) rock(s);
        if (rnd() < 0.12) for (const s of scatter(1, 0.4, 1.2, 0.4)) bush(s);
        break;
      case "snow":
        for (const s of scatter(count(1, 3), 0.3, 1.5, 0.5)) pine(s);
        if (rnd() < 0.3) for (const s of scatter(1, 0.4, 1.4, 0.5)) rock(s);
        break;
    }
  }

  /* ----- materials ----- */

  private makeMaterials(ctx: Ctx, lift: Lift) {
    const a = attribute("iPos", "vec4"); // x, y (tile height), z, tile index
    const b = attribute("iMod", "vec2"); // scale, yaw
    const c = attribute("iCol", "vec3"); // per-instance colour
    const cs = cos(b.y), sn = sin(b.y);

    // `rise`: height of the instance's origin above the ground per unit of scale (canopies sit on their trunk), so a
    // growing tree scales from its foot on the tile
    const positionWith = (rise: number) => Fn(() => {
      const p = positionLocal;
      const rotated = vec3(p.x.mul(cs).add(p.z.mul(sn)), p.y, p.x.negate().mul(sn).add(p.z.mul(cs)));
      const g = lift.growOf(a.w).max(0);
      const sink = rise ? b.x.mul(rise).mul(float(1).sub(g)) : float(0);
      return rotated.mul(b.x.mul(g)).add(vec3(a.x, a.y.add(lift.liftOf(a.w)).sub(sink), a.z));
    })();
    const position = positionWith(0);
    const normal = Fn(() => {
      const n = normalLocal;
      return vec3(n.x.mul(cs).add(n.z.mul(sn)), n.y, n.x.negate().mul(sn).add(n.z.mul(cs)));
    })();

    const make = (opts: ConstructorParameters<typeof DefaultMaterial>[1] = {}) => {
      const m = new DefaultMaterial(ctx, { normalNode: normal, ...opts });
      m.positionNode = position;
      m.castShadowPositionNode = position;
      return m;
    };
    const plain = () => make({ colorNode: c, vertexColors: true });

    // Leaves: alpha from the SDF texture (rotated by the wind), colour from the lit side of the sphere normal
    // one texture per renderer, shared by the decor of every island
    let sdf = ctx.cache.get("foliageSDF") as THREE.Texture | undefined;
    if (!sdf) ctx.cache.set("foliageSDF", (sdf = new THREE.TextureLoader().load("/studymap-lab/f/foliageSDF.png")));
    const leafAlpha = texture(sdf, rotateUV(uv(), ctx.wind.offsetNode(a.xz).length().mul(2.2), vec2(0.5))).r;
    const lit = normalWorld.dot(ctx.lighting.directionUniform).smoothstep(0, 1);
    const light = c.mul(vec3(1.25, 1.2, 0.9)).add(0.03);
    const canopy = new DefaultMaterial(ctx, {
      colorNode: mix(c, light, lit),
      alphaNode: leafAlpha,
      alphaTest: 0.3,
      side: THREE.DoubleSide,
    });
    const canopyPosition = positionWith(CANOPY_RISE);
    canopy.positionNode = canopyPosition;
    canopy.castShadowPositionNode = canopyPosition;
    canopy.maskShadowNode = texture(sdf).r.greaterThan(0.5);
    canopy.receivedShadowPositionNode = positionWorld.add(ctx.lighting.directionUniform);

    return {
      pine: plain(),
      trunk: plain(),
      canopy,
      bush: plain(),
      rock: plain(),
      flower: make({ colorNode: mix(vec3(1, 1, 1), c, step(0.2, positionLocal.y)), vertexColors: true }),
    } as Record<Kind, THREE.Material>;
  }

  private makeMesh(kind: Kind, items: Inst[], lodGeos: THREE.BufferGeometry[], material: THREE.Material, sphere: THREE.Sphere) {
    const n = items.length;
    const pos = new Float32Array(n * 4), mod = new Float32Array(n * 2), colr = new Float32Array(n * 3);
    items.forEach((i, k) => {
      pos.set([i.x, i.y, i.z, i.tile], k * 4);
      mod.set([i.scale, i.yaw], k * 2);
      colr.set([i.color.r, i.color.g, i.color.b], k * 3);
    });
    const attrs = {
      iPos: new THREE.InstancedBufferAttribute(pos, 4),
      iMod: new THREE.InstancedBufferAttribute(mod, 2),
      iCol: new THREE.InstancedBufferAttribute(colr, 3),
    };
    // one geometry per level of detail, all sharing the same instance buffers
    const lods = lodGeos.map((src) => {
      const g = new THREE.BufferGeometry();
      if (src.index) g.setIndex(src.index);
      for (const name of Object.keys(src.attributes)) g.setAttribute(name, src.attributes[name]);
      for (const [name, attr] of Object.entries(attrs)) g.setAttribute(name, attr);
      return g;
    });
    const mesh = new THREE.InstancedMesh(lods[0], material as any, n);
    mesh.boundingSphere = sphere; // identity matrices make three's own bounds wrong
    mesh.frustumCulled = true;
    mesh.castShadow = kind !== "flower";
    mesh.receiveShadow = true;
    return { kind, mesh, lods, lod: 0 };
  }

  /* ----- per-frame level of detail ----- */

  private update() {
    const cam = this.ctx.camera.position;
    if (cam.distanceToSquared(this.lastCam) < 1e-4) return;
    this.lastCam.copy(cam);
    for (const chunk of this.chunks) {
      const d = Math.max(0, cam.distanceTo(chunk.center) - chunk.sphere.radius * 0.6);
      for (const m of chunk.meshes) {
        const def = LOD[m.kind];
        m.mesh.visible = d <= def.hideBeyond;
        if (!m.mesh.visible) continue;
        const lod = Math.min(def.steps.filter((s) => d >= s).length, m.lods.length - 1);
        if (lod !== m.lod) {
          m.lod = lod;
          m.mesh.geometry = m.lods[lod];
        }
      }
    }
  }

  /** Counts for verification; `visibleChunks` and `drawCalls` take camera frustum culling into account. */
  stats() {
    const cam = this.ctx.camera;
    this.frustum.setFromProjectionMatrix(this.tmpMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    let visibleChunks = 0, drawCalls = 0, instances = 0;
    for (const chunk of this.chunks) {
      const inView = this.frustum.intersectsSphere(chunk.sphere);
      let any = false;
      for (const m of chunk.meshes) {
        instances += m.mesh.count;
        if (inView && m.mesh.visible) { drawCalls++; any = true; }
      }
      if (any) visibleChunks++;
    }
    return { chunks: this.chunks.length, visibleChunks, instances, drawCalls };
  }
}
