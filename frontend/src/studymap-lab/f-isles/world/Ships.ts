import * as THREE from "three/webgpu";
import { attribute, mix, uniform, vec3, vec4 } from "three/tsl";
import type { Ctx } from "../context";
import type { ShipNote } from "../data/types";
import type { World } from "./World";
import { WATER_Y } from "../constants";
import { rng } from "../../core/rng";
import { Events } from "../core/Events";
import { Spring } from "../core/tween";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { shipHullGeometry } from "./geometry/ships";
import { MAX_SHIPS } from "./Water";

/* Tunables */
const MIN_SHORE = 3.5; // loops keep at least this far from land (world units)
const NEAR_SHORE = 8; // preferred: the loop never strays farther than this from land at its closest point
const SPEED = [0.12, 0.2]; // world units per second
const HOVER_LIFT = 0.12;
const HIT_BASE = 1.4;
const HIT_PER_ZOOM = 3;
const GLOW_COLOR = "#ffd27a";
const GLOW_STRENGTH = 2.5; // > 1 so bloom picks it up

interface Ship {
  curve: THREE.CatmullRomCurve3;
  length: number;
  speed: number;
  s: number; // distance travelled along the loop
  heading: number;
  pos: THREE.Vector3;
  phase: [number, number, number]; // heave, roll, pitch
  hover: Spring;
}

type Water = Pick<World, "map" | "land" | "view"> & { water?: World["water"] };

const isOpenWater = (land: Water["land"], x: number, z: number) =>
  !land.isLand(x, z) && land.distanceAt(x, z) >= MIN_SHORE;

/** Smallest distance to land along the closed curve, or -1 when any sample is land or closer than MIN_SHORE. */
export function loopClearance(curve: THREE.CatmullRomCurve3, land: Water["land"], samples = 240, minShore = MIN_SHORE) {
  let min = Infinity;
  for (let i = 0; i < samples; i++) {
    const p = curve.getPointAt(i / samples);
    if (land.isLand(p.x, p.z) || land.distanceAt(p.x, p.z) < minShore) return -1;
    min = Math.min(min, land.distanceAt(p.x, p.z));
  }
  return min;
}

/** Student-note ships drifting on slow closed loops through open water. One per entry of `map.ships`. */
export class Ships {
  events = new Events();
  hovered = -1;
  readonly notes: ShipNote[];
  readonly mesh: THREE.InstancedMesh;
  /** The closed loops, exposed for tests and debugging. */
  readonly loops: THREE.CatmullRomCurve3[];

  private ships: Ship[] = [];
  private view: Water["view"];
  private night = uniform(0);
  private sea?: World["water"];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private qa = new THREE.Quaternion();
  private e = new THREE.Euler();
  private scale = new THREE.Vector3(1, 1, 1);
  private p = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private fallback: { x: number; z: number; r: number } | null = null;

  constructor(private ctx: Ctx, world: Water) {
    this.view = world.view;
    this.sea = world.water;
    this.notes = world.map.ships;
    const n = this.notes.length;

    // community ships sharing an island are spread evenly around it
    const perIsland = new Map<string, number[]>();
    this.notes.forEach((note, i) => {
      const o = note.community?.orbit;
      if (o) { const k = `${o.x},${o.z}`; perIsland.set(k, [...(perIsland.get(k) ?? []), i]); }
    });

    for (let i = 0; i < n; i++) {
      const orbit = this.notes[i].community?.orbit;
      const mates = orbit ? perIsland.get(`${orbit.x},${orbit.z}`)! : [];
      const slot = mates.indexOf(i);
      const curve = (orbit && this.makeOrbit(i, orbit, slot, world.land)) || this.makeLoop(i, world);
      const r = rng(9000 + i * 31);
      const length = curve.getLength();
      const start = orbit && slot >= 0 ? ((slot + r() * 0.3) / mates.length) * length : r() * length;
      const first = curve.getPointAt(start / length);
      this.ships.push({
        curve, length, s: start,
        speed: SPEED[0] + r() * (SPEED[1] - SPEED[0]),
        heading: 0,
        pos: new THREE.Vector3(first.x, WATER_Y, first.z),
        phase: [r() * 6.28, r() * 6.28, r() * 6.28],
        hover: new Spring(0, 0, 60, 9),
      });
      const t = curve.getTangentAt(start / length);
      this.ships[i].heading = Math.atan2(-t.z, t.x);
    }
    this.loops = this.ships.map((s) => s.curve);

    // Hull with a night-time lantern: the glow attribute pushes the colour above 1 so bloom picks it up
    const material = new DefaultMaterial(ctx, { vertexColors: true, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
    const lit: any = material.outputNode;
    const glow = attribute("glow", "float").mul(this.night).mul(material.hasFog ? ctx.fog.strength.oneMinus() : 1);
    material.outputNode = vec4(mix(lit.rgb, vec3(...new THREE.Color(GLOW_COLOR).toArray()).mul(GLOW_STRENGTH), glow), lit.a);

    const count = Math.max(n, 1);
    this.mesh = new THREE.InstancedMesh(shipHullGeometry(), material, count);
    this.mesh.count = n;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    ctx.scene.add(this.mesh);

    ctx.ticker.events.on("tick", () => this.update(), 6);
    this.update();
  }

  /** Note of ship `i` (undefined when out of range). */
  shipNote(i: number): ShipNote | undefined {
    return this.notes[i];
  }

  /** Current world position of ship `i` (the hull centre at the waterline, plus hover lift). */
  positionOf(i: number, out = new THREE.Vector3()): THREE.Vector3 {
    const s = this.ships[i];
    return s ? out.copy(s.pos) : out.set(0, WATER_Y, 0);
  }

  setHover(i: number) {
    if (i === this.hovered) return;
    this.hovered = i;
    this.ships.forEach((s, k) => { s.hover.target = k === i ? 1 : 0; });
  }

  /** Index of the ship nearest to the pointer (within a zoom-scaled radius), or -1. */
  hitTest(clientX: number, clientY: number): number {
    const hit = this.view.worldAt(clientX, clientY, WATER_Y + 0.4, this.tmp);
    if (!hit) return -1;
    const radius = HIT_BASE + this.view.zoom * HIT_PER_ZOOM;
    let best = -1, bestD = radius;
    this.ships.forEach((s, i) => {
      const d = Math.hypot(s.pos.x - hit.x, s.pos.z - hit.z);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }

  private update() {
    const dt = this.ctx.ticker.delta;
    const t = this.ctx.ticker.elapsed;

    // Night amount from the day cycle (0 by day, ~1 at night)
    const night = THREE.MathUtils.clamp((this.ctx.dayCycles.properties.electricField.value as number - 0.2) / 0.8, 0, 1);
    this.night.value = night;

    this.ships.forEach((s, i) => {
      s.s = (s.s + s.speed * dt) % s.length;
      const u = s.s / s.length;
      s.curve.getPointAt(u, this.p);
      const tan = s.curve.getTangentAt(u, this.tmp);
      const target = Math.atan2(-tan.z, tan.x);
      let diff = target - s.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      s.heading += diff * Math.min(1, dt * 2);

      const lift = s.hover.update(dt);
      const heave = Math.sin(t * 0.55 + s.phase[0]) * 0.065;
      const roll = (Math.sin(t * 0.42 + s.phase[1]) * 2.5 + lift * 2.5) * (Math.PI / 180);
      const pitch = Math.sin(t * 0.5 + s.phase[2]) * 1.5 * (Math.PI / 180);

      s.pos.set(this.p.x, WATER_Y + heave + lift * HOVER_LIFT, this.p.z);
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.heading);
      this.e.set(roll, 0, pitch, "XYZ");
      this.qa.setFromEuler(this.e);
      this.q.multiply(this.qa);
      this.mesh.setMatrixAt(i, this.m.compose(s.pos, this.q, this.scale));

      // The water shader draws this boat's foam ring, ripples, wake and blob shadow from these numbers
      if (this.sea && i < MAX_SHIPS) this.sea.ships[i].set(s.pos.x, s.pos.z, s.heading, 0.7 + 0.3 * Math.min(1, s.speed / SPEED[1]));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * A closed loop around an island: the closest loop around its land (slot `slot` of the ships on that island
   * sails a little further out) that keeps clear of any land (neighbouring islands included). Null when no loop within reach is clear.
   */
  private makeOrbit(i: number, o: NonNullable<ShipNote["community"]>["orbit"], slot: number, land: Water["land"]) {
    const r = rng(5150 + i * 61);
    const n = o.outline?.length ?? 16;
    const wob = Array.from({ length: n }, () => (r() - 0.5) * 0.4);
    // follow the island's outline at a distance, grown until the loop is clear of land (a neighbour may be close)
    for (const minShore of [MIN_SHORE, 2.2, 1.2]) {
      for (let grow = 0; grow <= 14; grow += 0.5) {
        const pts = Array.from({ length: n }, (_, k) => {
          const a = (k / n) * Math.PI * 2;
          const reach = o.outline?.[k] ?? o.radius;
          const d = reach + minShore + 1.5 + grow + Math.max(0, slot) * 1.6 + wob[k];
          return new THREE.Vector3(o.x + Math.cos(a) * d, 0, o.z + Math.sin(a) * d);
        });
        const curve = new THREE.CatmullRomCurve3(pts, true, "centripetal");
        if (loopClearance(curve, land, 240, minShore) >= 0) return curve;
      }
    }
    return null;
  }

  /** A deterministic closed loop for ship `i`: random candidates until one stays in open water. */
  private makeLoop(i: number, world: Water) {
    const { land, map } = world;
    const b = map.bounds;
    const r = rng(4242 + i * 977);
    const big = i % 2 === 0;
    for (let attempt = 0; attempt < 300; attempt++) {
      const cx = b.minX + r() * (b.maxX - b.minX);
      const cz = b.minZ + r() * (b.maxZ - b.minZ);
      if (!isOpenWater(land, cx, cz)) continue;
      // shrink the loop if big ones keep failing
      const radius = (big ? 5 + r() * 7 : 1.8 + r() * 2.2) * (attempt > 150 ? 0.5 : 1);
      const n = 6 + Math.floor(r() * 3);
      const rot = r() * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k < n; k++) {
        const a = rot + (k / n) * Math.PI * 2 + (r() - 0.5) * 0.5;
        const rr = radius * (0.7 + r() * 0.5);
        pts.push(new THREE.Vector3(cx + Math.cos(a) * rr, 0, cz + Math.sin(a) * rr * (0.7 + r() * 0.3)));
      }
      const curve = new THREE.CatmullRomCurve3(pts, true, "centripetal");
      // prefer loops that stay near the islands; accept any clear loop after many attempts
      const clearance = loopClearance(curve, land);
      if (clearance >= 0 && (clearance < NEAR_SHORE || attempt > 200)) return curve;
    }
    return this.fallbackCircle(i, land, b);
  }

  /** Small circle around the open-water point farthest from land. */
  private fallbackCircle(i: number, land: Water["land"], b: { minX: number; maxX: number; minZ: number; maxZ: number }) {
    if (!this.fallback) {
      let best = { x: b.minX - 8, z: b.minZ - 8, r: 0 };
      for (let x = b.minX - 10; x <= b.maxX + 10; x += 1.5)
        for (let z = b.minZ - 10; z <= b.maxZ + 10; z += 1.5) {
          const d = land.isLand(x, z) ? 0 : land.distanceAt(x, z);
          if (d > best.r) best = { x, z, r: d };
        }
      this.fallback = best;
    }
    const f = this.fallback;
    const radius = Math.max(0.5, Math.min(2.5, f.r - MIN_SHORE)) * (0.6 + 0.1 * (i % 5));
    const pts = Array.from({ length: 6 }, (_, k) => {
      const a = (k / 6) * Math.PI * 2;
      return new THREE.Vector3(f.x + Math.cos(a) * radius, 0, f.z + Math.sin(a) * radius);
    });
    return new THREE.CatmullRomCurve3(pts, true, "centripetal");
  }
}
