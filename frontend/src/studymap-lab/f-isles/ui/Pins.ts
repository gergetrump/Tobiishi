import * as THREE from "three/webgpu";
import type { Ctx } from "../context";
import { Spring } from "../core/tween";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { MeshBuilder, col } from "../world/geometry/meshBuilder";
import type { Lift } from "../world/TileLift";
import type { View } from "../view/View";

/** Where one pin stands: a ground point, the tile it rides on (-1 for none) and its colour. */
export interface PinSpec {
  key: string;
  x: number;
  y: number;
  z: number;
  tile: number;
  color: THREE.Color;
}

/** Pins the instanced mesh holds at first; it doubles whenever more are needed. */
const CAPACITY = 256;
/** Height of the middle of the pin head above its foot (pin scale 1). */
const HEAD_Y = 1.3;
/** Pins grow with the zoom so they stay readable from far away. */
const SCALE_NEAR = 0.9;
const SCALE_FAR = 3.2;
const HIT_PX = 20;

function pinGeometry() {
  const b = new MeshBuilder();
  const white = col("#ffffff");
  b.frustum(0, 0, 0, 0.03, 0.2, 0.9, 8, white, 0, 0, false);
  b.frustum(0, 0.9, 0, 0.2, 0.44, 0.28, 8, white, 0, 0, false);
  b.frustum(0, 1.18, 0, 0.44, 0.44, 0.24, 8, white, 0, 0, false);
  b.frustum(0, 1.42, 0, 0.44, 0.18, 0.26, 8, white);
  return b.build({ glow: false });
}

interface Pin extends PinSpec { hover: Spring; bounce: Spring }

/**
 * Placeholder pins for people on the map: one coloured instanced pin per member, standing on a tile and rising with
 * it. Same pattern as the ships: a hit test in screen space, a hover spring, positions readable from outside (so the
 * host can anchor a tag or a picture to the head).
 */
export class Pins {
  /** Replaced by a larger one when the pins outgrow it. */
  mesh: THREE.InstancedMesh;
  /** No springs (reduced motion). */
  instant = false;
  private pins: Pin[] = [];
  private hovered = -1;
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private tick = () => this.update();

  constructor(private ctx: Ctx, private world: { view: View; lift: Lift }) {
    const material = new DefaultMaterial(ctx, { vertexColors: true, instanceColors: true });
    this.mesh = this.makeMesh(pinGeometry(), material, CAPACITY);
    // The in-world pin stays invisible: the host draws a glowing DOM marker at its head instead. The instance
    // positions are still kept, because the markers are anchored to them.
    this.mesh.visible = false;
    ctx.scene.add(this.mesh);
    ctx.ticker.events.on("tick", this.tick, 9);
  }

  private makeMesh(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number) {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    return mesh;
  }

  /** Swap in a mesh with room for at least `n` pins (same geometry and material; `set` and `update` refill it). */
  private grow(n: number) {
    const old = this.mesh;
    let capacity = old.instanceMatrix.count;
    while (capacity < n) capacity *= 2;
    const mesh = this.makeMesh(old.geometry, old.material as THREE.Material, capacity);
    mesh.layers.mask = old.layers.mask;
    mesh.visible = old.visible;
    this.ctx.scene.remove(old);
    old.dispose();
    this.ctx.scene.add(mesh);
    this.mesh = mesh;
  }

  /** Replace all pins. Hover and bounce state carry over for pins that keep their key. */
  set(specs: PinSpec[]) {
    const old = new Map(this.pins.map((p) => [p.key, p]));
    const hoveredKey = this.pins[this.hovered]?.key;
    if (specs.length > this.mesh.instanceMatrix.count) this.grow(specs.length);
    this.pins = specs.map((s) => {
      const prev = old.get(s.key);
      return { ...s, hover: prev?.hover ?? new Spring(0, 0, 90, 10), bounce: prev?.bounce ?? new Spring(0, 0, 160, 9) };
    });
    this.hovered = this.pins.findIndex((p) => p.key === hoveredKey);
    this.mesh.count = this.pins.length;
    this.pins.forEach((p, i) => this.mesh.setColorAt(i, p.color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.update();
  }

  get count() { return this.pins.length; }
  keyAt(i: number): string | undefined { return this.pins[i]?.key; }
  indexOf(key: string) { return this.pins.findIndex((p) => p.key === key); }

  /** World position of the head of pin `i`, or null. */
  headOf(i: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const p = this.pins[i];
    if (!p) return null;
    return out.set(p.x, this.footY(p) + HEAD_Y * this.scaleOf(p), p.z);
  }

  /** World position of the foot of pin `i`, or null. */
  footOf(i: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const p = this.pins[i];
    return p ? out.set(p.x, this.footY(p), p.z) : null;
  }

  setHover(i: number) {
    if (i === this.hovered) return;
    this.hovered = i;
    this.pins.forEach((p, k) => { p.hover.target = k === i ? 1 : 0; });
  }

  /** A short hop (played when a pin is selected). */
  bounce(i: number) {
    const p = this.pins[i];
    if (p && !this.instant) p.bounce.velocity = 5;
  }

  /** Index of the pin whose head is nearest to the pointer (within a few pixels), or -1. */
  hitTest(clientX: number, clientY: number): number {
    const r = this.ctx.canvas.getBoundingClientRect();
    let best = -1, bestD = Infinity;
    for (let i = 0; i < this.pins.length; i++) {
      const head = this.headOf(i, this.v)!;
      const reach = this.scaleOf(this.pins[i]) * 0.45;
      const edge = this.p.copy(head).setY(head.y + reach).project(this.ctx.camera);
      const ey = (-edge.y * 0.5 + 0.5) * r.height;
      head.project(this.ctx.camera);
      if (head.z < -1 || head.z > 1) continue;
      const x = r.left + (head.x * 0.5 + 0.5) * r.width, y = r.top + (-head.y * 0.5 + 0.5) * r.height;
      const d = Math.hypot(clientX - x, clientY - y);
      const radius = Math.max(HIT_PX, Math.abs(y - r.top - ey) * 1.4);
      if (d < radius && d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  private footY(p: Pin) {
    return p.y + (p.tile >= 0 ? this.world.lift.value(p.tile) : 0) + p.bounce.value;
  }

  private scaleOf(p: Pin) {
    return THREE.MathUtils.lerp(SCALE_NEAR, SCALE_FAR, this.world.view.zoom) * (1 + p.hover.value * 0.22);
  }

  private update() {
    if (!this.pins.length) return;
    const dt = this.ctx.ticker.delta;
    this.pins.forEach((p, i) => {
      if (this.instant) { p.hover.value = p.hover.target; p.bounce.value = 0; p.bounce.velocity = 0; }
      else { p.hover.update(dt); p.bounce.update(dt); if (p.bounce.value < 0) { p.bounce.value = 0; p.bounce.velocity = Math.abs(p.bounce.velocity) * 0.35; } }
      this.s.setScalar(this.scaleOf(p));
      this.mesh.setMatrixAt(i, this.m.compose(this.p.set(p.x, this.footY(p), p.z), this.q, this.s));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.ctx.ticker.events.off("tick", this.tick);
    this.ctx.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
