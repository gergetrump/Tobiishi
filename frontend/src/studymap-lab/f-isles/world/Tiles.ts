import * as THREE from "three/webgpu";
import { Fn, positionLocal, step, instancedBufferAttribute } from "three/tsl";
import type { Ctx } from "../context";
import type { MapData } from "../data/types";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { hexPrismGeometry } from "./geometry/tileGeometry";
import type { TileLift } from "./TileLift";

const TINT: Record<string, [number, number, number]> = {
  meadow: [1.0, 1.04, 0.9],
  forest: [0.93, 1.0, 0.86],
  pines: [0.92, 0.98, 0.9],
  rocky: [0.88, 0.9, 0.95],
  bare: [1.04, 1.0, 0.94],
  sand: [1.16, 1.04, 0.78],
  snow: [1.12, 1.15, 1.22],
};

/** All tiles as one instanced hex-prism mesh; heights and hover lift are applied in the vertex shader. */
export class Tiles {
  readonly mesh: THREE.InstancedMesh;

  constructor(ctx: Ctx, map: MapData, lift: TileLift) {
    const n = map.tiles.length;
    const geometry = hexPrismGeometry();
    const data = new Float32Array(n * 4); // x, height, z, index
    const colors = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    for (const t of map.tiles) {
      data.set([t.x, t.height, t.z, t.index], t.index * 4);
      const k = TINT[t.biome] ?? TINT.meadow;
      const v = 0.95 + 0.1 * hash(t.index);
      colors.setXYZ(t.index, k[0] * v, k[1] * v, k[2] * v);
    }
    const attr: any = instancedBufferAttribute(new THREE.InstancedBufferAttribute(data, 4), "vec4");

    const position = Fn(() => {
      const p = positionLocal.toVar();
      const top = step(-0.001, positionLocal.y); // top face + rim move with the height
      p.y.addAssign(top.mul(attr.y.add(lift.liftOf(attr.w))));
      p.x.addAssign(attr.x);
      p.z.addAssign(attr.z);
      return p;
    })();

    const material = new DefaultMaterial(ctx, { vertexColors: true, instanceColors: true, mistAmount: 0.45 });
    material.positionNode = position;
    material.castShadowPositionNode = position;

    this.mesh = new THREE.InstancedMesh(geometry, material, n);
    this.mesh.instanceColor = colors;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    ctx.scene.add(this.mesh);
  }
}

const hash = (i: number) => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
