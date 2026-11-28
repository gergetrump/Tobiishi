import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Procedural low-poly props with baked vertex colours (no external assets).
const piece = (g: THREE.BufferGeometry, hex: number, m?: (g: THREE.BufferGeometry) => void) => {
  const x = g.index ? g.toNonIndexed() : g; m?.(x);
  const c = new THREE.Color(hex), n = x.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  x.setAttribute("color", new THREE.BufferAttribute(a, 3)); x.deleteAttribute("uv"); return x;
};
const merge = (ps: THREE.BufferGeometry[]) => mergeGeometries(ps, false)!;

export const tree = () => merge([
  piece(new THREE.CylinderGeometry(0.035, 0.05, 0.14, 5), 0x8a6a4a, (g) => g.translate(0, 0.07, 0)),
  piece(new THREE.ConeGeometry(0.16, 0.28, 6), 0x7fae78, (g) => g.translate(0, 0.27, 0)),
  piece(new THREE.ConeGeometry(0.115, 0.24, 6), 0x93be86, (g) => g.translate(0, 0.43, 0)),
]);
export const house = () => merge([
  piece(new THREE.BoxGeometry(0.2, 0.14, 0.17), 0xf2e8d0, (g) => g.translate(0, 0.07, 0)),
  piece(new THREE.ConeGeometry(0.17, 0.12, 4), 0xd98f72, (g) => { g.rotateY(Math.PI / 4); g.translate(0, 0.2, 0); }),
]);
export const rock = () => merge([
  piece(new THREE.IcosahedronGeometry(0.1, 0), 0xb4b1a6, (g) => { g.scale(1, 0.65, 0.85); g.translate(0, 0.05, 0); }),
]);
export const gem = () => piece(new THREE.OctahedronGeometry(0.11, 0), 0xf3c969, (g) => g.scale(0.8, 1.2, 0.8));
