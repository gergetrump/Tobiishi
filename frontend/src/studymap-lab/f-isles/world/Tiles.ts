import * as THREE from "three/webgpu";
import { Fn, float, min, positionLocal, step, instancedBufferAttribute } from "three/tsl";
import type { Ctx } from "../context";
import type { MapData } from "../data/types";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { hexPrismGeometry } from "./geometry/tileGeometry";
import type { Lift } from "./TileLift";

/** Top-face colour ranges per biome (sRGB); each tile picks a shade inside its range. */
const PALETTE: Record<string, string[]> = {
  meadow: ["#98d533", "#78c437", "#b4de45"],
  forest: ["#44a838", "#5cb83e", "#35963a"],
  pines: ["#3f9250", "#4f9f4a", "#5ba856"],
  rocky: ["#a7a9a8", "#96999c", "#b6b5b0"],
  bare: ["#c9b872", "#bfae6a", "#d3c27c"],
  sand: ["#ead59c", "#e0c98e", "#f0dda8"],
  snow: ["#eef2f6", "#e2e8ee", "#f7f9fb"],
};
const SAND_TOP = new THREE.Color("#e6cf94");
const GRASS_EDGE = new THREE.Color("#c9b565");
/** The top-face vertex colour of the tile geometry; instance colours are relative to it. */
const TOP_BASE = new THREE.Color("#b98a5e");

const pal = new Map<string, THREE.Color[]>();
const shades = (biome: string) => {
  let l = pal.get(biome);
  if (!l) pal.set(biome, (l = (PALETTE[biome] ?? PALETTE.meadow).map((h) => new THREE.Color(h))));
  return l;
};

/**
 * Top colour of a tile: a shade picked inside the biome's range (random per tile, nudged by slow patches so
 * neighbours drift together), sandy beach tiles on the shore with some grass-to-dry edge, a touch lighter on
 * higher ground. Returned relative to the geometry's top colour so the shader multiply gives the target.
 */
function tileColor(t: MapData["tiles"][number]): [number, number, number] {
  const list = shades(t.biome);
  // a number that belongs to the hex (not to the tile's index), so a tile keeps its shade when its island is rebuilt
  const id = t.hex.q * 37 + t.hex.r * 101;
  const patch = 0.5 + 0.5 * Math.sin(t.x * 0.23 + 1.3) * Math.sin(t.z * 0.19 + 0.4);
  const pick = Math.min(0.999, Math.max(0, hash(id) * 0.65 + patch * 0.35)) * (list.length - 1);
  const i = Math.floor(pick);
  const c = list[i].clone().lerp(list[Math.min(list.length - 1, i + 1)], pick - i);
  const shore = t.shore ?? 3;
  if (t.biome !== "snow" && t.biome !== "sand" && t.biome !== "rocky") {
    // beaches: most tiles touching the water turn sand, the next ring is dried-out grass
    const beach = shore <= 0 ? (hash(id + 33.1) < 0.7 ? 1 : 0.3) : shore === 1 ? (hash(id + 33.1) < 0.25 ? 0.8 : 0) : 0;
    const dry = shore === 2 ? (hash(id + 8.4) < 0.45 ? 0.55 : 0) : 0;
    c.lerp(GRASS_EDGE, dry);
    c.lerp(SAND_TOP, beach);
  } else if (t.biome === "rocky" && shore <= 1) c.lerp(SAND_TOP, 0.25);
  c.multiplyScalar(1.12 + (t.step - 1) * 0.035);
  return [c.r / TOP_BASE.r, c.g / TOP_BASE.g, c.b / TOP_BASE.b];
}

/** All tiles as one instanced hex-prism mesh; heights and hover lift are applied in the vertex shader. */
export class Tiles {
  readonly mesh: THREE.InstancedMesh;

  constructor(private ctx: Ctx, map: MapData, lift: Lift) {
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
      const l = lift.liftOf(attr.w);
      // a negative lift (a tile sunk below the sea) takes the whole column down, not only the top face
      p.y.addAssign(top.mul(attr.y.add(l)).add(float(1).sub(top).mul(min(l, 0))));
      p.x.addAssign(attr.x);
      p.z.addAssign(attr.z);
      return p;
    })();

    const material = new DefaultMaterial(ctx, { vertexColors: true, instanceColors: true, instanceColorsTopOnly: true });
    material.positionNode = position;
    material.castShadowPositionNode = position;

    this.mesh = new THREE.InstancedMesh(geometry, material, n);
    this.mesh.instanceColor = colors;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    ctx.scene.add(this.mesh);
  }

  dispose() {
    this.ctx.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

const hash = (i: number) => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
