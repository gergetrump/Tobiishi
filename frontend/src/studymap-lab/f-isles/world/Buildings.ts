import * as THREE from "three/webgpu";
import { attribute, instancedBufferAttribute, positionLocal, vec3 } from "three/tsl";
import type { Ctx } from "../context";
import { levelState, type LevelState, type MapData } from "../data/types";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { bigHouseGeometry, flagGeometry, lanternPostGeometry, smallHouseGeometry } from "./geometry/houses";
import type { TileLift } from "./TileLift";

const TINT: Record<LevelState, [number, number, number]> = {
  locked: [0.62, 0.66, 0.78],
  available: [1, 1, 1],
  learning: [1, 1, 1],
  done: [1.04, 1.02, 0.96],
};
/** How strongly windows and lanterns glow at night. */
const LIT: Record<LevelState, number> = { locked: 0, available: 0.75, learning: 1, done: 1 };

interface Instance { tile: number; matrix: THREE.Matrix4; tint: [number, number, number]; lit: number }

/**
 * Level buildings: topic levels are big houses, exercise levels small houses. State shows in the look: locked
 * houses are muted and dark, open ones have lit windows and a lantern at night, finished ones fly a flag.
 */
export class Buildings {
  readonly meshes: THREE.InstancedMesh[] = [];

  constructor(private ctx: Ctx, world: { map: MapData; lift: TileLift }) {
    const { map, lift } = world;
    const big: Instance[] = [], small: Instance[] = [], flags: Instance[] = [], lanterns: Instance[] = [];

    for (const level of map.island.levels) {
      const ti = map.levelTile.get(level.id);
      if (ti === undefined) continue;
      const t = map.tiles[ti];
      const state = levelState(map, level.id);
      const yaw = doorYaw(map, ti);
      const at = (lx: number, lz: number, scale = 1) => {
        const m = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(scale, scale, scale));
        const c = Math.cos(yaw), s = Math.sin(yaw);
        // local +z is the door; rotate the local offset into world space
        m.setPosition(t.x + lx * c + lz * s, t.height, t.z - lx * s + lz * c);
        return m;
      };
      const base = { tile: ti, tint: TINT[state], lit: LIT[state] };
      (level.kind === "topic" ? big : small).push({ ...base, matrix: at(0, 0, 1.3) });
      if (state === "done") flags.push({ ...base, matrix: at(1.0, -0.6), lit: 0 });
      if (state === "available" || state === "learning") lanterns.push({ ...base, matrix: at(0.95, 1.0), lit: 1 });
    }

    this.build(bigHouseGeometry(), big, lift);
    this.build(smallHouseGeometry(), small, lift);
    this.build(flagGeometry(), flags, lift);
    this.build(lanternPostGeometry(), lanterns, lift);
  }

  private build(geometry: THREE.BufferGeometry, items: Instance[], lift: TileLift) {
    if (!items.length) return;
    const { ctx } = this;
    const n = items.length;
    const tileIdx = new Float32Array(n), lit = new Float32Array(n);
    const mesh = new THREE.InstancedMesh(geometry, undefined as any, n);
    items.forEach((it, i) => {
      mesh.setMatrixAt(i, it.matrix);
      mesh.setColorAt(i, new THREE.Color(...it.tint));
      tileIdx[i] = it.tile;
      lit[i] = it.lit;
    });
    const idx = instancedBufferAttribute(new THREE.InstancedBufferAttribute(tileIdx, 1), "float");
    const litNode = instancedBufferAttribute(new THREE.InstancedBufferAttribute(lit, 1), "float");

    const emissive = (vec3(1, 0.78, 0.4) as any).mul(attribute("glow", "float") as any).mul(litNode as any).mul(ctx.night).mul(2.6);
    const material = new DefaultMaterial(ctx, { vertexColors: true, instanceColors: true, emissiveNode: emissive });
    const position = positionLocal.add(vec3(0, lift.liftOf(idx), 0));
    material.positionNode = position;
    material.castShadowPositionNode = position;
    mesh.material = material;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    ctx.scene.add(mesh);
    this.meshes.push(mesh);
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
