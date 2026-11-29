import * as THREE from "three/webgpu";
import { float, texture, vec2 } from "three/tsl";
import type { Ctx } from "../context";
import { Spring } from "../core/tween";
import { HOVER_LIFT } from "../constants";

/**
 * Per-tile vertical offset (hover bob) kept in a small float texture. Everything standing on a tile (tile, houses,
 * trees, roads...) adds `liftOf(tileIndex)` to its height in the vertex shader, so they rise together without
 * touching any instance matrix.
 */
export class TileLift {
  readonly texture: THREE.DataTexture;
  private data: Float32Array;
  private springs = new Map<number, Spring>();
  private width: number;

  constructor(ctx: Ctx, count: number) {
    this.width = Math.max(1, Math.ceil(Math.sqrt(count + 1)));
    this.data = new Float32Array(this.width * this.width);
    this.texture = new THREE.DataTexture(this.data, this.width, this.width, THREE.RedFormat, THREE.FloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
    ctx.ticker.events.on("tick", () => this.update(ctx.ticker.delta), 8);
  }

  /** Raise (true) or lower (false) a tile; the spring gives a small overshoot. */
  set(index: number, raised: boolean) {
    if (index < 0) return;
    let s = this.springs.get(index);
    if (!s) { s = new Spring(this.data[index], 0, 140, 13); this.springs.set(index, s); }
    s.target = raised ? HOVER_LIFT : 0;
  }

  /** Current lift of a tile in world units (CPU side, for ships/labels). */
  value(index: number) {
    return this.data[index] ?? 0;
  }

  private update(dt: number) {
    if (!this.springs.size) return;
    for (const [i, s] of this.springs) {
      this.data[i] = s.update(dt);
      if (s.target === 0 && Math.abs(s.value) < 0.001 && Math.abs(s.velocity) < 0.01) {
        this.data[i] = 0;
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
}
