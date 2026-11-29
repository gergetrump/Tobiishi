import * as THREE from "three/webgpu";
import { instancedBufferAttribute, positionLocal, vec3 } from "three/tsl";
import type { Ctx } from "../studymap-lab/f-isles/context";
import { WATER_Y } from "../studymap-lab/f-isles/constants";
import { DefaultMaterial } from "../studymap-lab/f-isles/material/DefaultMaterial";
import { bushGeometry, pineGeometry } from "../studymap-lab/f-isles/world/geometry/nature";
import { shipHullGeometry } from "../studymap-lab/f-isles/world/geometry/ships";
import type { TileLift } from "../studymap-lab/f-isles/world/TileLift";
import type { Water } from "../studymap-lab/f-isles/world/Water";

export interface PropSpot { x: number; y: number; z: number; slot: number; scale: number; yaw: number; kind: "pine" | "bush" }

/**
 * The few extra things on the two pedestal hexes (the map's own pine and bush geometry and material) and a small boat
 * bobbing beside the front hex. Props ride on their hex's lift slot like everything else on a tile.
 */
export class HeroProps {
  private meshes: THREE.InstancedMesh[] = [];
  readonly boat: THREE.Mesh;
  /** Boat position on the water and heading; the scene moves it when the island grows. */
  boatAt = new THREE.Vector3();
  boatHeading = 0;
  private tick = () => this.update();

  constructor(private ctx: Ctx, lift: TileLift, spots: PropSpot[], private water: Water) {
    for (const kind of ["pine", "bush"] as const) {
      const list = spots.filter((s) => s.kind === kind);
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(kind === "pine" ? pineGeometry() : bushGeometry(), undefined as any, list.length);
      const slots = new Float32Array(list.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
      list.forEach((s, i) => {
        mesh.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromAxisAngle(up, s.yaw), new THREE.Vector3(s.scale, s.scale, s.scale)));
        mesh.setColorAt(i, new THREE.Color(1, 1, 1));
        slots[i] = s.slot;
      });
      const idx = instancedBufferAttribute(new THREE.InstancedBufferAttribute(slots, 1), "float");
      const material = new DefaultMaterial(ctx, { vertexColors: true, instanceColors: true });
      const position = positionLocal.add(vec3(0, lift.liftOf(idx), 0));
      material.positionNode = position;
      material.castShadowPositionNode = position;
      mesh.material = material;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      ctx.scene.add(mesh);
      this.meshes.push(mesh);
    }

    const boatMaterial = new DefaultMaterial(ctx, { vertexColors: true });
    this.boat = new THREE.Mesh(shipHullGeometry(), boatMaterial);
    this.boat.castShadow = true;
    this.boat.receiveShadow = true;
    this.boat.scale.setScalar(1.25);
    ctx.scene.add(this.boat);
    ctx.ticker.events.on("tick", this.tick, 9);
  }

  /** All meshes (so the scene can hide them until their shaders are compiled). */
  get all(): THREE.Object3D[] {
    return [...this.meshes, this.boat];
  }

  private update() {
    const t = this.ctx.ticker.elapsed;
    const b = this.boat;
    b.position.set(this.boatAt.x, WATER_Y + Math.sin(t * 0.9) * 0.05, this.boatAt.z);
    // same convention as the map's ships: yaw `heading` (bow along +x turned by it), then roll and pitch
    b.rotation.set(Math.sin(t * 0.7) * 0.04, this.boatHeading, Math.sin(t * 0.8 + 1) * 0.03, "YXZ");
    this.water.ships[0].set(this.boatAt.x, this.boatAt.z, this.boatHeading, 0.8);
  }

  dispose() {
    this.ctx.ticker.events.off("tick", this.tick);
    this.water.ships[0].set(0, 0, 0, 0);
    for (const m of [...this.meshes, this.boat]) {
      this.ctx.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose();
    }
    this.meshes = [];
  }
}
