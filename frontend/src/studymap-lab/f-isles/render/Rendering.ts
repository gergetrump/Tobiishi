import * as THREE from "three/webgpu";
import { pass, renderOutput } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { cheapDOF } from "./cheapDOF";
import type { Ctx } from "../context";

/** Create and initialise the renderer on `canvas` (WebGPU, falling back to WebGL2 on its own). */
export async function createRenderer(canvas: HTMLCanvasElement, width: number, height: number, pixelRatio: number) {
  const renderer = new THREE.WebGPURenderer({
    canvas,
    powerPreference: "high-performance",
    forceWebGL: false,
    antialias: pixelRatio < 2,
  });
  renderer.setSize(width, height);
  renderer.setPixelRatio(pixelRatio);
  renderer.sortObjects = false;
  renderer.shadowMap.enabled = true;
  renderer.setOpaqueSort((a, b) => (a.renderOrder ?? 0) - (b.renderOrder ?? 0));
  renderer.setTransparentSort((a, b) => (a.renderOrder ?? 0) - (b.renderOrder ?? 0));
  await renderer.init();
  return renderer;
}

/** Scene pass + bloom (+ tilt-shift blur on quality 0). Rendered from the ticker at the end of every frame. */
export class Rendering {
  pipeline: THREE.RenderPipeline;
  bloomPass: any;
  cheapDOFPass: any;

  constructor(private ctx: Ctx) {
    const { renderer, scene, camera, quality, viewport, ticker } = ctx;
    this.pipeline = new THREE.RenderPipeline(renderer);

    const scenePass = pass(scene, camera);
    const scenePassColor = scenePass.getTextureNode("output");

    this.bloomPass = bloom(scenePassColor);
    this.bloomPass._nMips = quality.level === 0 ? 5 : 2;
    this.bloomPass.threshold.value = 1;
    this.bloomPass.strength.value = 0.25;
    this.bloomPass.smoothWidth.value = 1;

    this.cheapDOFPass = cheapDOF(renderOutput(scenePass));

    const apply = (level: number) => {
      this.pipeline.outputNode = level === 0 ? this.cheapDOFPass.add(this.bloomPass) : scenePassColor.add(this.bloomPass);
      this.pipeline.needsUpdate = true;
    };
    apply(quality.level);
    quality.events.on("change", apply);

    ticker.events.on("tick", () => this.render(), 998);
    viewport.events.on("change", () => this.resize());
    this.governor();
  }

  resize() {
    const { renderer, viewport } = this.ctx;
    renderer.setSize(viewport.width, viewport.height);
    renderer.setPixelRatio(viewport.pixelRatio);
  }

  /**
   * Adaptive resolution: when frames stay slow, drop the pixel ratio a little (down to 60% of the allowed ratio);
   * when they stay fast again, give it back. Wide hysteresis (slow < 24 fps, fast > 52 fps) avoids oscillation.
   */
  private governor() {
    const { viewport, ticker } = this.ctx;
    let slow = 0, fast = 0;
    ticker.events.on("tick", () => {
      const dt = ticker.delta;
      if (dt > 1 / 24) { slow++; fast = 0; } else if (dt < 1 / 52) { fast++; slow = 0; } else { slow = fast = 0; }
      let scale = viewport.adaptiveScale;
      if (slow >= 20 && scale > 0.6) { scale = Math.max(0.6, scale - 0.12); slow = 0; }
      else if (fast >= 300 && scale < 1) { scale = Math.min(1, scale + 0.08); fast = 0; }
      if (scale === viewport.adaptiveScale) return;
      viewport.adaptiveScale = scale;
      viewport.measure();
      this.ctx.renderer.setPixelRatio(viewport.pixelRatio);
    }, 997);
  }

  render() {
    this.pipeline.render();
  }

  dispose() {
    this.bloomPass?.dispose?.();
    this.cheapDOFPass?.dispose?.();
    (this.pipeline as any).dispose?.();
  }
}
