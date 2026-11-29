import * as THREE from "three/webgpu";
import { attribute, instancedBufferAttribute, positionLocal, vec3 } from "three/tsl";
import type { Ctx } from "../context";
import { levelState, type LevelState, type MapData } from "../data/types";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { bigHouseGeometry, flagGeometry, lanternPostGeometry, smallHouseGeometry } from "./geometry/houses";
import type { Lift } from "./TileLift";

const TINT: Record<LevelState, [number, number, number]> = {
  locked: [0.62, 0.66, 0.78],
  available: [1, 1, 1],
  learning: [1, 1, 1],
  done: [1.04, 1.02, 0.96],
};
/** How strongly windows and lanterns glow at night. */
const LIT: Record<LevelState, number> = { locked: 0, available: 0.75, learning: 1, done: 1 };

type Part = "house" | "flag" | "lantern";
interface Slot { part: Part; levelId: string; tile: number; matrix: THREE.Matrix4 }
interface Batch { mesh: THREE.InstancedMesh; slots: Slot[]; lit: THREE.InstancedBufferAttribute }

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * Level buildings: topic levels are big houses, exercise levels small houses. State shows in the look: locked
 * houses are muted and dark, open ones have lit windows and a lantern at night, finished ones fly a flag.
 *
 * Every level owns a house, a flag and a lantern instance from the start; `refresh()` only rewrites instance
 * matrices, tints and glow, so a state change costs no rebuild and no shader compile.
 */
export class Buildings {
  readonly meshes: THREE.InstancedMesh[] = [];
  private batches: Batch[] = [];
  private map: MapData;

  constructor(private ctx: Ctx, world: { map: MapData; lift: Lift }) {
    const { map, lift } = world;
    this.map = map;
    const big: Slot[] = [], small: Slot[] = [], flags: Slot[] = [], lanterns: Slot[] = [];

    for (const level of map.island.levels) {
      const ti = map.levelTile.get(level.id);
      if (ti === undefined) continue;
      const t = map.tiles[ti];
      const yaw = doorYaw(map, ti);
      const at = (lx: number, lz: number, scale = 1) => {
        const m = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(scale, scale, scale));
        const c = Math.cos(yaw), s = Math.sin(yaw);
        // local +z is the door; rotate the local offset into world space
        m.setPosition(t.x + lx * c + lz * s, t.height, t.z - lx * s + lz * c);
        return m;
      };
      const base = { levelId: level.id, tile: ti };
      (level.kind === "topic" ? big : small).push({ ...base, part: "house", matrix: at(0, 0, 1.3) });
      flags.push({ ...base, part: "flag", matrix: at(1.0, -0.6) });
      lanterns.push({ ...base, part: "lantern", matrix: at(0.95, 1.0) });
    }

    this.build(bigHouseGeometry(), big, lift);
    this.build(smallHouseGeometry(), small, lift);
    this.build(flagGeometry(), flags, lift);
    this.build(lanternPostGeometry(), lanterns, lift);
    this.refresh();
  }

  /** Re-read every level's state from the map: tint, lit windows, flag and lantern. */
  refresh() {
    const color = new THREE.Color();
    for (const { mesh, slots, lit } of this.batches) {
      slots.forEach((slot, i) => {
        const state = levelState(this.map, slot.levelId);
        const shown = slot.part === "house" || (slot.part === "flag" ? state === "done" : state === "available" || state === "learning");
        mesh.setMatrixAt(i, shown ? slot.matrix : HIDDEN);
        mesh.setColorAt(i, color.setRGB(...TINT[state]));
        lit.array[i] = slot.part === "house" ? LIT[state] : slot.part === "lantern" ? 1 : 0;
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      lit.needsUpdate = true;
    }
  }

  private build(geometry: THREE.BufferGeometry, slots: Slot[], lift: Lift) {
    if (!slots.length) return;
    const { ctx } = this;
    const n = slots.length;
    // per instance: the middle of its tile (x, height, z), where growth scales from, and the tile index for the lift
    const feet = new Float32Array(n * 4);
    const mesh = new THREE.InstancedMesh(geometry, undefined as any, n);
    slots.forEach((it, i) => {
      mesh.setMatrixAt(i, it.matrix);
      mesh.setColorAt(i, new THREE.Color(1, 1, 1));
      const t = this.map.tiles[it.tile];
      feet.set([t.x, t.height, t.z, it.tile], i * 4);
    });
    const lit = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    // one buffer for both (WebGPU allows 8 vertex buffers per pipeline)
    const tile: any = instancedBufferAttribute(new THREE.InstancedBufferAttribute(feet, 4), "vec4");
    const idx = tile.w;
    const litNode = instancedBufferAttribute(lit, "float");

    const emissive = (vec3(1, 0.78, 0.4) as any).mul(attribute("glow", "float") as any).mul(litNode as any).mul(ctx.night).mul(2.6);
    const material = new DefaultMaterial(ctx, { vertexColors: true, instanceColors: true, emissiveNode: emissive });
    // growth scales the house, its flag and lantern around the middle of the tile
    const foot = tile.xyz;
    const position = foot.add((positionLocal as any).sub(foot).mul(lift.growOf(idx).max(0))).add(vec3(0, lift.liftOf(idx), 0));
    material.positionNode = position;
    material.castShadowPositionNode = position;
    mesh.material = material;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // zero-scaled (hidden) instances would shrink three's own bounds
    mesh.frustumCulled = false;
    ctx.scene.add(mesh);
    this.meshes.push(mesh);
    this.batches.push({ mesh, slots, lit });
  }

  dispose() {
    for (const m of this.meshes) {
      this.ctx.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
    this.meshes.length = 0;
    this.batches = [];
  }
}

/** Yaw that turns the door (+z) towards the road leaving this tile. Without a road, face a stable direction. */
function doorYaw(map: MapData, ti: number): number {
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
