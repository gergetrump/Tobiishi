import * as THREE from "three/webgpu";
import { Fn, atan, positionLocal, uniform, vec4 } from "three/tsl";
import type { Ctx } from "../context";
import { easeOut, tween } from "../core/tween";
import type { View } from "../view/View";

/**
 * Loading visuals: a glowing ring on the ground that fills as the scene is prepared, then shrinks away while a
 * circular reveal spreads over the whole map and the camera eases in. Nothing here waits for input.
 */
export class Intro {
  private progress = uniform(0);
  private smooth = 0;
  private target = 0;
  private ring: THREE.Mesh;
  /** The loading ring (the only thing drawn while the scene is being built). */
  get ringObject() { return this.ring; }

  constructor(private ctx: Ctx) {
    ctx.reveal.distance.value = 0;
    const centre = ctx.focus;
    ctx.reveal.position2Uniform.value.set(centre.x, centre.z);

    const geometry = new THREE.RingGeometry(3.5, 3.5 + 0.12, 96, 1).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicNodeMaterial({ transparent: false });
    material.colorNode = Fn(() => {
      const angle = atan(positionLocal.x, positionLocal.z).div(Math.PI * 2).add(0.5);
      angle.greaterThan(this.progress).discard();
      return vec4(ctx.reveal.color.mul(ctx.reveal.intensity), 1);
    })();
    this.ring = new THREE.Mesh(geometry, material);
    this.ring.position.set(centre.x, 0.05, centre.z);
    ctx.scene.add(this.ring);

    ctx.ticker.events.on("tick", () => {
      this.smooth += (this.target - this.smooth) * Math.min(1, ctx.ticker.delta * 6);
      this.progress.value = this.smooth;
    }, 11);
  }

  /** 0..1 loading progress. */
  set(p: number) {
    this.target = Math.min(1, Math.max(0, p));
  }

  /** Finish without any animation (reduced motion): the map is simply there. */
  skip() {
    const ring = this.ring;
    this.ctx.reveal.distance.value = 99999;
    this.ctx.scene.remove(ring);
    ring.geometry.dispose();
    (ring.material as THREE.Material).dispose();
  }

  /** Finish without the circular reveal (the islands rise instead): the scene shows at once, the ring shrinks away. */
  close() {
    const { ctx } = this;
    const ring = this.ring;
    ctx.reveal.distance.value = 99999;
    const state = { s: 1 };
    tween(ctx.ticker, state, "s", 0.001, 0.45, easeOut);
    let t = 0;
    ctx.ticker.events.on("tick", function step() {
      ring.scale.setScalar(Math.max(state.s, 0.001));
      t += ctx.ticker.delta;
      if (t < 0.5) return;
      ctx.ticker.events.off("tick", step);
      ctx.scene.remove(ring);
      ring.geometry.dispose();
      (ring.material as THREE.Material).dispose();
    }, 12);
  }

  /** Finish: fill the ring, shrink it, reveal the map and ease the camera in. Resolves when done. */
  async reveal(view: View) {
    const { ctx } = this;
    this.target = 1;
    await wait(ctx, 0.35);

    const ring = this.ring;
    const state = { s: 1, d: 0 };
    const start = view.zoom;
    view.zoom = view.zoomTarget = Math.max(start, 0.95);
    const end = Math.min(start, 0.7);
    view.zoomTarget = end;
    tween(ctx.ticker, state, "s", 0.001, 0.5, easeOut);
    tween(ctx.ticker, state, "d", 320, 3.4, easeOut);
    ctx.ticker.events.on("tick", function step() {
      ring.scale.setScalar(Math.max(state.s, 0.001));
      ctx.reveal.distance.value = state.d;
      if (state.d >= 319.5) {
        ctx.reveal.distance.value = 99999;
        ctx.ticker.events.off("tick", step);
      }
    }, 12);
    await wait(ctx, 3.4);
    ctx.scene.remove(ring);
    ring.geometry.dispose();
    (ring.material as THREE.Material).dispose();
  }
}

const wait = (ctx: Ctx, secs: number) => new Promise<void>((resolve) => {
  let t = 0;
  ctx.ticker.events.on("tick", function step() {
    t += ctx.ticker.delta;
    if (t >= secs) { ctx.ticker.events.off("tick", step); resolve(); }
  }, 13);
});
