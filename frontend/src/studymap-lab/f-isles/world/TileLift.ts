import * as THREE from "three/webgpu";
import { float, texture, vec2 } from "three/tsl";
import type { Ctx } from "../context";
import { Spring } from "../core/tween";
import { HOVER_LIFT } from "../constants";

/** What things standing on tiles need from the lift: the shader lookup, the hover switch and the current value. */
export interface Lift {
  liftOf(indexNode: any): any;
  /** TSL: growth of what stands on the tile (houses, trees, grass), 1 = full size, 0 = not grown. */
  growOf(indexNode: any): any;
  set(index: number, raised: boolean): void;
  value(index: number): number;
}

/**
 * Per-tile vertical offset (hover bob) kept in a small float texture. Everything standing on a tile (tile, houses,
 * trees, roads...) adds `liftOf(tileIndex)` to its height in the vertex shader, so they rise together without
 * touching any instance matrix.
 *
 * The texture has more slots than tiles: every island takes a block of slots (`alloc`) and gives it back when it is
 * rebuilt (`free`), so the slots of the other islands never move.
 *
 * Two more per-slot values serve scene transitions: an `offset` added to the lift without a spring (islands sinking
 * and rising) and a `grow` factor (second channel, stored as 1 - grow so a cleared slot means full size) that scales
 * houses, trees and grass on the tile around their foot.
 */
export class TileLift implements Lift {
  readonly texture: THREE.DataTexture;
  private data: Float32Array;
  private springs = new Map<number, Spring>();
  private raised = new Set<number>();
  private bias = new Map<number, number>();
  private offsets: Float32Array;
  private dirty = new Set<number>();
  private width: number;
  private blocks: { base: number; count: number }[] = [];
  private tick = () => this.update(this.ctx.ticker.delta);
  /** Skip the spring: values jump to their target (reduced motion). */
  instant = false;

  constructor(private ctx: Ctx, count: number) {
    this.width = Math.max(1, Math.ceil(Math.sqrt(count + 1)));
    // R = lift, G = 1 - grow
    this.data = new Float32Array(this.width * this.width * 2);
    this.offsets = new Float32Array(this.width * this.width);
    this.texture = new THREE.DataTexture(this.data, this.width, this.width, THREE.RGFormat, THREE.FloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
    ctx.ticker.events.on("tick", this.tick, 8);
  }

  /** Reserve `count` neighbouring slots; returns the first one, or -1 when the texture is full. */
  alloc(count: number): number {
    let base = 0;
    for (const b of this.blocks) {
      if (b.base - base >= count) break;
      base = b.base + b.count;
    }
    if (base + count > this.offsets.length) return -1;
    this.blocks.push({ base, count });
    this.blocks.sort((a, b) => a.base - b.base);
    return base;
  }

  free(base: number) {
    const i = this.blocks.findIndex((b) => b.base === base);
    if (i < 0) return;
    const { count } = this.blocks[i];
    this.blocks.splice(i, 1);
    for (let k = base; k < base + count; k++) {
      this.springs.delete(k);
      this.raised.delete(k);
      this.bias.delete(k);
      this.dirty.delete(k);
      this.offsets[k] = 0;
      this.data[k * 2] = 0;
      this.data[k * 2 + 1] = 0;
    }
    this.texture.needsUpdate = true;
  }

  /** The lift as seen by one island: its tile indices start at slot `base`. */
  block(base: number): Lift {
    return {
      liftOf: (indexNode: any) => this.liftOf(indexNode.add(base)),
      growOf: (indexNode: any) => this.growOf(indexNode.add(base)),
      set: (index, raised) => { if (index >= 0) this.set(base + index, raised); },
      value: (index) => this.value(base + index),
    };
  }

  /** Raise (true) or lower (false) a tile; the spring gives a small overshoot. */
  set(index: number, raised: boolean) {
    if (index < 0) return;
    if (raised) this.raised.add(index); else this.raised.delete(index);
    this.retarget(index);
  }

  /** Push a slot upward with `velocity` (world units per second); the spring brings it back with a bounce. */
  kick(index: number, velocity: number) {
    if (index < 0 || this.instant) return;
    this.retarget(index);
    this.springs.get(index)!.velocity += velocity;
  }

  /** Extra constant lift for a run of slots (an island that is highlighted as a whole); 0 removes it. */
  setBias(base: number, count: number, amount: number) {
    for (let k = base; k < base + count; k++) {
      if (amount) this.bias.set(k, amount); else this.bias.delete(k);
      this.retarget(k);
    }
  }

  /** Lift of a slot at rest (hover and bias, without the spring). */
  private rest(index: number) {
    return (this.raised.has(index) ? HOVER_LIFT : 0) + (this.bias.get(index) ?? 0);
  }

  private retarget(index: number) {
    const target = this.rest(index);
    let s = this.springs.get(index);
    if (!s) { s = new Spring(this.data[index * 2] - this.offsets[index], 0, 140, 13); this.springs.set(index, s); }
    s.target = target;
  }

  /** Extra lift of a slot that is applied as it is, without the spring (sinking and rising islands); 0 removes it. */
  setOffset(index: number, amount: number) {
    if (index < 0 || index >= this.offsets.length || this.offsets[index] === amount) return;
    this.offsets[index] = amount;
    this.dirty.add(index);
  }

  offset(index: number) {
    return this.offsets[index] ?? 0;
  }

  /** Growth of what stands on a slot: 1 full size (default), 0 not grown, above 1 for an overshoot. */
  setGrow(index: number, grow: number) {
    if (index < 0 || index >= this.offsets.length) return;
    const shrink = 1 - grow;
    if (this.data[index * 2 + 1] === shrink) return;
    this.data[index * 2 + 1] = shrink;
    this.texture.needsUpdate = true;
  }

  grow(index: number) {
    return 1 - (this.data[index * 2 + 1] ?? 0);
  }

  /** Current lift of a tile in world units (CPU side, for ships/labels). */
  value(index: number) {
    return this.data[index * 2] ?? 0;
  }

  private update(dt: number) {
    if (!this.springs.size && !this.dirty.size) return;
    for (const [i, s] of this.springs) {
      if (this.instant) { s.value = s.target; s.velocity = 0; }
      this.data[i * 2] = (this.instant ? s.target : s.update(dt)) + this.offsets[i];
      if (Math.abs(s.value - s.target) < 0.001 && Math.abs(s.velocity) < 0.01) {
        this.data[i * 2] = s.target + this.offsets[i];
        this.springs.delete(i);
      }
    }
    for (const i of this.dirty) if (!this.springs.has(i)) this.data[i * 2] = this.rest(i) + this.offsets[i];
    this.dirty.clear();
    this.texture.needsUpdate = true;
  }

  private sample(indexNode: any) {
    const w: any = float(this.width);
    const x = indexNode.mod(w).add(0.5);
    const y = indexNode.div(w).floor().add(0.5);
    return (texture(this.texture, vec2(x, y).div(w)) as any).level(0);
  }

  /** TSL: lift of the tile whose index is `indexNode` (a float node). Safe to use in vertex shaders. */
  liftOf(indexNode: any) {
    return this.sample(indexNode).r;
  }

  /** TSL: growth (see `setGrow`) of the tile whose index is `indexNode`. */
  growOf(indexNode: any) {
    return float(1).sub(this.sample(indexNode).g);
  }

  dispose() {
    this.ctx.ticker.events.off("tick", this.tick);
    this.texture.dispose();
  }
}
