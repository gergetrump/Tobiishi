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
  renderer.setPixelRatio(Math.min(pixelRatio, 2));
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
  }

  resize() {
    const { renderer, viewport } = this.ctx;
    renderer.setSize(viewport.width, viewport.height);
    renderer.setPixelRatio(Math.min(viewport.pixelRatio, 2));
  }

  render() {
    this.pipeline.render();
  }
}
