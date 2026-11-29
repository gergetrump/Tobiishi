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

const SAND: [number, number, number] = [1.14, 1.04, 0.82];

/**
 * Tile tint: the biome colour, pulled towards sand on the shore and a little deeper and greener inland, lighter on
 * higher ground, plus a random per-tile wobble and slow patches so neighbouring tiles drift together.
 */
function tileColor(t: MapData["tiles"][number]): [number, number, number] {
  const base = TINT[t.biome] ?? TINT.meadow;
  const shore = t.shore ?? 3;
  const near = Math.exp(-shore * 0.9);
  const inland = Math.min(1, shore / 5);
  let [r, g, b] = base;
  if (t.biome !== "snow" && t.biome !== "sand") {
    const k = 0.34 * near;
    r += (SAND[0] - r) * k; g += (SAND[1] - g) * k; b += (SAND[2] - b) * k;
    r *= 1 - 0.05 * inland; g *= 1 + 0.06 * inland; b *= 1 - 0.02 * inland;
  }
  const patch = Math.sin(t.x * 0.21 + 1.3) * Math.sin(t.z * 0.17 + 0.4);
  const lift = 1 + (t.step - 1) * 0.04;
  r *= (1 + (hash(t.index) - 0.5) * 0.16 + patch * 0.05) * lift;
  g *= (1 + (hash(t.index + 91.7) - 0.5) * 0.13 - patch * 0.02) * lift;
  b *= (1 + (hash(t.index + 17.3) - 0.5) * 0.17 - patch * 0.05) * lift;
  return [r, g, b];
}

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
      const [r, g, b] = tileColor(t);
      colors.setXYZ(t.index, r, g, b);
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
