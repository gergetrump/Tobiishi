import * as THREE from "three/webgpu";
import { Fn, attribute, mix, positionLocal, vec3 } from "three/tsl";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Ctx } from "../context";
import type { MapData } from "../data/types";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { bridgeGeometry, buildRoadMeshData } from "./geometry/roads";
import type { Lift } from "./TileLift";

/**
 * Roads sit on top of each tile at that tile's own height; plank bridges span the height steps. Everything is built
 * in world space once; the vertex shader adds the hover lift of the tile(s) a vertex belongs to.
 */
export class Roads {
  readonly meshes: THREE.Mesh[] = [];

  constructor(private ctx: Ctx, map: MapData, lift: Lift) {
    const data = buildRoadMeshData(map);

    // ribbons: one tile index per vertex
    const ribbons = data.tiles.map(({ tileIndex, geometry }) => {
      const g = geometry.index ? geometry.toNonIndexed() : geometry;
      g.setAttribute("tileA", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count).fill(tileIndex), 1));
      g.setAttribute("tileB", g.getAttribute("tileA"));
      g.setAttribute("span", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count), 1));
      return g;
    });

    // bridges: lift blends from the start tile to the end tile along the span
    const bridges = data.bridges.map((b) => {
      const g = bridgeGeometry(b.start, b.end);
      const ng = g.index ? g.toNonIndexed() : g;
      const pos = ng.getAttribute("position");
      const dir = b.end.clone().sub(b.start);
      const len2 = Math.max(dir.lengthSq(), 1e-6);
      const w = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        const p = new THREE.Vector3().fromBufferAttribute(pos, i).sub(b.start);
        w[i] = Math.min(1, Math.max(0, p.dot(dir) / len2));
      }
      ng.setAttribute("tileA", new THREE.BufferAttribute(new Float32Array(pos.count).fill(b.fromTile), 1));
      ng.setAttribute("tileB", new THREE.BufferAttribute(new Float32Array(pos.count).fill(b.toTile), 1));
      ng.setAttribute("span", new THREE.BufferAttribute(w, 1));
      return ng;
    });

    const make = (geos: THREE.BufferGeometry[]) => {
      if (!geos.length) return;
      for (const g of geos) for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color", "tileA", "tileB", "span"].includes(name)) g.deleteAttribute(name);
      const merged = mergeGeometries(geos, false);
      if (!merged) return;
      const material = new DefaultMaterial(ctx, { vertexColors: true });
      material.polygonOffset = true;
      material.polygonOffsetFactor = -2;
      material.polygonOffsetUnits = -2;
      const offset = Fn(() => {
        const a = lift.liftOf(attribute("tileA", "float"));
        const b = lift.liftOf(attribute("tileB", "float"));
        return positionLocal.add(vec3(0, mix(a, b, attribute("span", "float")), 0));
      })();
      material.positionNode = offset;
      material.castShadowPositionNode = offset;
      const mesh = new THREE.Mesh(merged, material);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      ctx.scene.add(mesh);
      this.meshes.push(mesh);
    };
    make(ribbons);
    make(bridges);
  }

  dispose() {
    for (const m of this.meshes) {
      this.ctx.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.meshes.length = 0;
  }
}
