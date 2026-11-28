import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { MapData } from "../../data/types";
import { MeshBuilder, col, type V3 } from "./meshBuilder";

/* Pure geometry. Road + bridge attributes: position, normal, uv, color (no glow). All world space, deterministic. */

const ROAD = col("#e3dccb");
const PLANK_A = col("#8a5a35");
const PLANK_B = col("#7d4f2e");
const BEAM = col("#6e4527");

export const ROAD_LIFT = 0.03;
export const ROAD_WIDTH = 0.7;
/** Distance from a level tile's centre to where its road ends (the building door). */
export const DOOR_OFFSET = 0.9;
const HEIGHT_EPS = 0.01;

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Flat ribbon along a polyline. uv.u: 0 left edge .. 1 right edge; uv.v: arc length. Normals point up. */
export function roadRibbonGeometry(points: THREE.Vector3[], width: number, color: THREE.Color = ROAD): THREE.BufferGeometry {
  const b = new MeshBuilder();
  const n = points.length;
  const L: V3[] = [], R: V3[] = [], arc: number[] = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(i - 1, 0)], c = points[Math.min(i + 1, n - 1)];
    let tx = c.x - a.x, tz = c.z - a.z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    if (i > 0) s += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    arc.push(s);
    const p = points[i];
    L.push([p.x + tz * width / 2, p.y, p.z - tx * width / 2]);
    R.push([p.x - tz * width / 2, p.y, p.z + tx * width / 2]);
  }
  for (let i = 0; i < n - 1; i++) {
    const up: V3 = [0, 1, 0];
    b.tri(L[i], R[i], R[i + 1], color, 0, up, [[0, arc[i]], [1, arc[i]], [1, arc[i + 1]]]);
    b.tri(L[i], R[i + 1], L[i + 1], color, 0, up, [[0, arc[i]], [1, arc[i + 1]], [0, arc[i + 1]]]);
  }
  return b.build({ glow: false });
}

/** Plank deck between two points (a ramp when heights differ) with side rails and posts. */
export function bridgeGeometry(start: THREE.Vector3, end: THREE.Vector3): THREE.BufferGeometry {
  const b = new MeshBuilder();
  const d = end.clone().sub(start);
  const len = d.length();
  const u = d.clone().normalize();
  const side = new THREE.Vector3(-u.z, 0, u.x);
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
  side.normalize();
  const up = new THREE.Vector3().crossVectors(side, u).normalize();
  const U: V3 = [u.x, u.y, u.z], S: V3 = [side.x, side.y, side.z], N: V3 = [up.x, up.y, up.z];
  const at = (t: number, off = 0, sOff = 0): V3 => [
    start.x + u.x * t + up.x * off + side.x * sOff,
    start.y + u.y * t + up.y * off + side.y * sOff,
    start.z + u.z * t + up.z * off + side.z * sOff,
  ];
  const count = Math.max(2, Math.floor(len / 0.2));
  const pitch = len / count;
  const deckW = 0.8;
  for (let k = 0; k < count; k++) {
    b.obox(at(pitch * (k + 0.5), 0.035), U, N, S, pitch * 0.78, 0.05, deckW, k % 2 ? PLANK_B : PLANK_A);
  }
  for (const sg of [-1, 1]) {
    b.obox(at(len / 2, -0.01, sg * 0.3), U, N, S, len, 0.06, 0.06, BEAM);
    // rail
    b.obox(at(len / 2, 0.36, sg * 0.42), U, N, S, len, 0.04, 0.05, BEAM);
    const posts = Math.max(2, Math.round(len / 0.6) + 1);
    for (let k = 0; k < posts; k++) {
      const t = (len * k) / (posts - 1);
      const c = at(t, 0.2, sg * 0.42);
      b.obox(c, [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.06, 0.4, 0.06, BEAM);
    }
  }
  return b.build({ glow: false });
}

export interface BridgeDesc {
  fromTile: number;
  toTile: number;
  /** World points along the path order: the higher end sits at the higher tile's shared edge midpoint, the lower end is on the lower tile. */
  start: THREE.Vector3;
  end: THREE.Vector3;
}

export interface RoadTileGeometry {
  tileIndex: number;
  geometry: THREE.BufferGeometry;
}

export interface RoadMeshData {
  /** One merged ribbon geometry per tile that carries road (world space, sits at that tile's own top height). */
  tiles: RoadTileGeometry[];
  bridges: BridgeDesc[];
}

function bezier(p: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3, steps: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, a = (1 - t) * (1 - t), bb = 2 * (1 - t) * t, cc = t * t;
    out.push(v(a * p.x + bb * c.x + cc * n.x, a * p.y + bb * c.y + cc * n.y, a * p.z + bb * c.z + cc * n.z));
  }
  return out;
}

/**
 * Roads sit on top of each hex; there is no interpolation between heights. Where neighbouring tiles
 * differ in height, the road on the lower tile starts at the foot of a plank ramp (bridge) that leaves the
 * higher tile's edge midpoint. Level tiles (path ends) stop DOOR_OFFSET short of the centre.
 */
export function buildRoadMeshData(map: MapData, _hover?: never): RoadMeshData {
  const perTile = new Map<number, THREE.BufferGeometry[]>();
  const bridges: BridgeDesc[] = [];
  const add = (tile: number, g: THREE.BufferGeometry) => {
    const arr = perTile.get(tile) ?? [];
    arr.push(g);
    perTile.set(tile, arr);
  };
  map.roads.forEach((road, ri) => {
    const t = road.tiles;
    const n = t.length;
    if (n < 2) return;
    const lift = ROAD_LIFT + ri * 0.002;
    const tiles = t.map((i) => map.tiles[i]);
    const cen = tiles.map((tl) => v(tl.x, tl.height + lift, tl.z));
    const outPt: THREE.Vector3[] = new Array(n), inPt: THREE.Vector3[] = new Array(n);
    for (let i = 0; i < n - 1; i++) {
      const A = tiles[i], B = tiles[i + 1];
      const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
      const dx = B.x - A.x, dz = B.z - A.z, dl = Math.hypot(dx, dz) || 1;
      const ux = dx / dl, uz = dz / dl;
      const diff = A.height - B.height;
      if (Math.abs(diff) <= HEIGHT_EPS) {
        outPt[i] = v(mx, A.height + lift, mz);
        inPt[i + 1] = v(mx, B.height + lift, mz);
        continue;
      }
      let ramp = Math.min(1.4, Math.max(0.7, Math.abs(diff) * 0.9));
      if (i === 0 || i + 1 === n - 1) ramp = Math.min(ramp, 0.8);
      if (diff > 0) {
        // A higher: leave A's edge, land on B
        const e = v(mx, A.height + lift, mz);
        const land = v(mx + ux * ramp, B.height + lift, mz + uz * ramp);
        outPt[i] = e; inPt[i + 1] = land;
        bridges.push({ fromTile: t[i], toTile: t[i + 1], start: e.clone(), end: land.clone() });
      } else {
        const land = v(mx - ux * ramp, A.height + lift, mz - uz * ramp);
        const e = v(mx, B.height + lift, mz);
        outPt[i] = land; inPt[i + 1] = e;
        bridges.push({ fromTile: t[i], toTile: t[i + 1], start: land.clone(), end: e.clone() });
      }
    }
    for (let i = 0; i < n; i++) {
      let pts: THREE.Vector3[];
      if (i === 0 || i === n - 1) {
        const far = i === 0 ? outPt[0] : inPt[n - 1];
        const dir = far.clone().sub(cen[i]).setY(0);
        const dl = dir.length() || 1;
        const door = cen[i].clone().addScaledVector(dir, DOOR_OFFSET / dl);
        pts = i === 0 ? [door, door.clone().lerp(far, 0.5), far] : [far, far.clone().lerp(door, 0.5), door];
        pts[1].y = (pts[0].y + pts[2].y) / 2;
        if (pts[0].distanceTo(pts[2]) < 0.05) continue;
      } else {
        pts = bezier(inPt[i], cen[i], outPt[i], 6);
      }
      add(t[i], roadRibbonGeometry(pts, ROAD_WIDTH));
    }
  });
  const tiles: RoadTileGeometry[] = [...perTile.keys()]
    .sort((a, b) => a - b)
    .map((tileIndex) => {
      const list = perTile.get(tileIndex)!;
      return { tileIndex, geometry: list.length === 1 ? list[0] : mergeGeometries(list, false)! };
    });
  return { tiles, bridges };
}
