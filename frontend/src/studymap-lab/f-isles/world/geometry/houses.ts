import * as THREE from "three";
import { MeshBuilder, col } from "./meshBuilder";

/* Pure geometry. Attributes: position, normal, uv, color (linear RGB), glow (1 on window / lantern quads). Origin: y = 0 ground, x/z centred. */

const WALL = col("#efe9dc");
const PLINTH = col("#cfc5ae");
const ROOF = col("#a8271b");
const ROOF_B = col("#8f2016");
const DOOR = col("#6a4325");
const STONE = col("#8d8a85");
const STONE_CAP = col("#5f5c58");
const WINDOW = col("#6f8fa6");
const WOOD = col("#8a5a35");

/** Tall white house, steep red pyramid roof, annex with its own small roof, chimney. About 2.6 tall, x in [-1.2, 1.0]. */
export function bigHouseGeometry(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  const cx = 0.25, W = 1.2, wallH = 1.5;
  b.box(cx, 0.1, 0, W + 0.06, 0.2, W + 0.06, PLINTH);
  b.box(cx, 0.2 + (wallH - 0.2) / 2, 0, W, wallH - 0.2, W, WALL);
  b.pyramid(cx, wallH, 0, W / 2 + 0.12, W / 2 + 0.12, 1.1, ROOF);
  // annex
  const ax = -0.72, az = -0.05, aw = 0.7, ah = 0.75;
  b.box(ax, 0.075, az, aw + 0.06, 0.15, aw + 0.06, PLINTH);
  b.box(ax, 0.15 + (ah - 0.15) / 2, az, aw, ah - 0.15, aw, WALL);
  b.pyramid(ax, ah, az, aw / 2 + 0.1, aw / 2 + 0.1, 0.55, ROOF_B);
  // door + windows
  b.panel("z", 1, W / 2, cx, 0.4, 0.3, 0.5, DOOR, 0, 0.03);
  b.box(cx, 0.72, W / 2 + 0.03, 0.4, 0.05, 0.12, WOOD); // little porch beam
  b.panel("z", 1, W / 2, cx - 0.33, 1.05, 0.2, 0.3, WINDOW, 1);
  b.panel("z", 1, W / 2, cx + 0.33, 1.05, 0.2, 0.3, WINDOW, 1);
  b.panel("z", 1, W / 2, cx, 1.28, 0.16, 0.2, WINDOW, 1);
  b.panel("x", 1, cx + W / 2, -0.2, 0.75, 0.2, 0.28, WINDOW, 1);
  b.panel("x", 1, cx + W / 2, 0.25, 1.1, 0.2, 0.28, WINDOW, 1);
  b.panel("z", 1, az + aw / 2, ax, 0.45, 0.2, 0.26, WINDOW, 1);
  b.panel("x", -1, ax - aw / 2, az, 0.42, 0.18, 0.24, WINDOW, 1);
  // chimney
  b.box(0.6, 2.1, -0.25, 0.18, 0.6, 0.18, STONE);
  b.box(0.6, 2.42, -0.25, 0.24, 0.06, 0.24, STONE_CAP);
  return b.build();
}

/** Small cottage with a gable roof, about 1.4 tall. */
export function smallHouseGeometry(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  const w = 1.0, d = 0.85, wallH = 0.8;
  b.box(0, 0.07, 0, w + 0.05, 0.14, d + 0.05, PLINTH);
  b.box(0, 0.14 + (wallH - 0.14) / 2, 0, w, wallH - 0.14, d, WALL);
  b.gable(0, wallH, 0, w, d, 0.6, 0.1, ROOF, WALL, "x");
  b.panel("z", 1, d / 2, 0.18, 0.34, 0.22, 0.45, DOOR, 0, 0.03);
  b.panel("z", 1, d / 2, -0.25, 0.5, 0.2, 0.22, WINDOW, 1);
  b.panel("x", 1, w / 2, 0, 0.5, 0.2, 0.22, WINDOW, 1);
  b.panel("x", -1, -w / 2, 0, 0.5, 0.2, 0.22, WINDOW, 1);
  b.box(-0.3, 1.24, -0.12, 0.14, 0.36, 0.14, STONE);
  b.box(-0.3, 1.43, -0.12, 0.19, 0.04, 0.19, STONE_CAP);
  return b.build();
}

/** Pole + pennant, about 1.5 tall, for done levels. Pennant streams toward +x, double sided. */
export function flagGeometry(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  const pole = col("#d8c9a8"), cloth = col("#c8312a"), gold = col("#e0b04a");
  b.frustum(0, 0, 0, 0.05, 0.035, 1.5, 6, pole);
  b.box(0, 1.53, 0, 0.1, 0.08, 0.1, gold);
  const top: [number, number, number] = [0.02, 1.45, 0], bot: [number, number, number] = [0.02, 1.07, 0], tip: [number, number, number] = [0.62, 1.22, 0.0];
  b.tri(top, bot, tip, cloth, 0, [0, 0, 1]);
  b.tri(top, bot, tip, cloth, 0, [0, 0, -1]);
  return b.build();
}

/** Post with a small glowing lantern, about 1.0 tall. */
export function lanternPostGeometry(): THREE.BufferGeometry {
  const b = new MeshBuilder();
  const post = col("#4a3224"), lamp = col("#ffd27a"), cap = col("#3a2a20");
  b.frustum(0, 0, 0, 0.06, 0.045, 0.75, 6, post);
  b.box(0.08, 0.72, 0, 0.16, 0.04, 0.04, post); // arm
  b.box(0.16, 0.6, 0, 0.14, 0.18, 0.14, lamp, 1);
  b.pyramid(0.16, 0.69, 0, 0.1, 0.1, 0.1, cap);
  return b.build();
}
