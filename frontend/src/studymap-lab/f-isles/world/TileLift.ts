import * as THREE from "three/webgpu";
import { float, texture, vec2 } from "three/tsl";
import type { Ctx } from "../context";
import { Spring } from "../core/tween";
import { HOVER_LIFT } from "../constants";

/** What things standing on tiles need from the lift: the shader lookup, the hover switch and the current value. */
export interface Lift {
  liftOf(indexNode: any): any;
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
 */
export class TileLift implements Lift {
  readonly texture: THREE.DataTexture;
  private data: Float32Array;
  private springs = new Map<number, Spring>();
  private raised = new Set<number>();
  private bias = new Map<number, number>();
  private width: number;
  private blocks: { base: number; count: number }[] = [];
  private tick = () => this.update(this.ctx.ticker.delta);
  /** Skip the spring: values jump to their target (reduced motion). */
  instant = false;

  constructor(private ctx: Ctx, count: number) {
    this.width = Math.max(1, Math.ceil(Math.sqrt(count + 1)));
    this.data = new Float32Array(this.width * this.width);
    this.texture = new THREE.DataTexture(this.data, this.width, this.width, THREE.RedFormat, THREE.FloatType);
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
    if (base + count > this.data.length) return -1;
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
      this.data[k] = 0;
    }
    this.texture.needsUpdate = true;
  }

  /** The lift as seen by one island: its tile indices start at slot `base`. */
  block(base: number): Lift {
    return {
      liftOf: (indexNode: any) => this.liftOf(indexNode.add(base)),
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

  private retarget(index: number) {
    const target = (this.raised.has(index) ? HOVER_LIFT : 0) + (this.bias.get(index) ?? 0);
    let s = this.springs.get(index);
    if (!s) { s = new Spring(this.data[index], 0, 140, 13); this.springs.set(index, s); }
    s.target = target;
  }

  /** Current lift of a tile in world units (CPU side, for ships/labels). */
  value(index: number) {
    return this.data[index] ?? 0;
  }

  private update(dt: number) {
    if (!this.springs.size) return;
    for (const [i, s] of this.springs) {
      if (this.instant) { s.value = s.target; s.velocity = 0; }
      this.data[i] = this.instant ? s.target : s.update(dt);
      if (Math.abs(s.value - s.target) < 0.001 && Math.abs(s.velocity) < 0.01) {
        this.data[i] = s.target;
        this.springs.delete(i);
      }
    }
    this.texture.needsUpdate = true;
  }

  /** TSL: lift of the tile whose index is `indexNode` (a float node). Safe to use in vertex shaders. */
  liftOf(indexNode: any) {
    const w: any = float(this.width);
    const x = indexNode.mod(w).add(0.5);
    const y = indexNode.div(w).floor().add(0.5);
    return (texture(this.texture, vec2(x, y).div(w)) as any).level(0).r;
  }

  dispose() {
    this.ctx.ticker.events.off("tick", this.tick);
    this.texture.dispose();
  }
}
