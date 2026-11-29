import * as THREE from "three/webgpu";
import { color, uniform, vec2 } from "three/tsl";
import type { UniformNode } from "./core/uniformType";
import { Ticker } from "./core/Ticker";
import { Quality } from "./core/Quality";
import { Viewport } from "./core/Viewport";
import { DayCycles } from "./core/DayCycles";
import { Noises } from "./core/Noises";
import { Lighting } from "./core/Lighting";
import { Fog } from "./core/Fog";
import { Wind } from "./core/Wind";
import { Mist } from "./core/Mist";
import { YearCycles } from "./core/YearCycles";
import { Weather } from "./core/Weather";
import { Rendering, createRenderer } from "./render/Rendering";

/** The region of ground the camera currently sees; the view module keeps it up to date. */
export interface OptimalArea {
  /** Ground point at the middle of the visible area. */
  center: THREE.Vector3;
  /** Radius of the visible ground area (sizes shadows). */
  radius: number;
  /** Camera distance to the nearest / farthest visible ground (sizes fog). */
  near: number;
  far: number;
}

/** Shared uniforms of the radial reveal (see DefaultMaterial.hasReveal). Distance 99999 = fully revealed. */
export interface Reveal {
  position2Uniform: UniformNode<THREE.Vector2>;
  distance: UniformNode<number>;
  thickness: UniformNode<number>;
  color: UniformNode<THREE.Color>;
  intensity: UniformNode<number>;
}

/**
 * Everything the modules share, built once and passed explicitly to constructors.
 * Create it with `Ctx.create(canvas)`.
 */
export class Ctx {
  /** Point the map is centred on (a later view module moves it). */
  focus = new THREE.Vector3();
  optimalArea: OptimalArea = { center: new THREE.Vector3(), radius: 40, near: 50, far: 110 };
  reveal: Reveal = {
    position2Uniform: uniform(vec2(0, 0)),
    distance: uniform(99999),
    thickness: uniform(0.05),
    color: uniform(color("#e88eff")),
    intensity: uniform(5.5),
  };

  /** Resources shared by several modules of this renderer (textures); disposed with it. */
  cache = new Map<string, { dispose(): void }>();

  /** 0 by day, 1 in deep night (smooth); drives lit windows, lanterns, glow. */
  night = uniform(0);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(25, 1, 0.1, 400);
  ticker = new Ticker();
  quality = new Quality();
  viewport!: Viewport;
  dayCycles!: DayCycles;
  noises!: Noises;
  lighting!: Lighting;
  fog!: Fog;
  yearCycles!: YearCycles;
  weather!: Weather;
  wind!: Wind;
  mist!: Mist;
  rendering!: Rendering;

  private constructor(public canvas: HTMLCanvasElement, public renderer: THREE.WebGPURenderer) {}

  /** `host` is the element the canvas fills; sizes are read from it. */
  static async create(canvas: HTMLCanvasElement, host: HTMLElement = canvas.parentElement ?? canvas) {
    const viewport = new Viewport(host);
    const renderer = await createRenderer(canvas, viewport.width, viewport.height, viewport.pixelRatio);
    const ctx = new Ctx(canvas, renderer);

    ctx.viewport = viewport;
    ctx.camera.aspect = viewport.ratio;
    ctx.camera.updateProjectionMatrix();
    viewport.events.on("change", () => {
      ctx.camera.aspect = viewport.ratio;
      ctx.camera.updateProjectionMatrix();
    });

    ctx.dayCycles = new DayCycles(ctx.ticker);
    ctx.yearCycles = new YearCycles(ctx.ticker);
    ctx.weather = new Weather(ctx);
    ctx.noises = new Noises(renderer);
    ctx.lighting = new Lighting(ctx);
    ctx.fog = new Fog(ctx);
    ctx.wind = new Wind(ctx);
    ctx.mist = new Mist(ctx);
    ctx.rendering = new Rendering(ctx);

    // Reveal ring colour follows the day cycle
    ctx.ticker.events.on("tick", () => {
      const p = ctx.dayCycles.properties;
      ctx.reveal.color.value.copy(p.revealColor.value);
      ctx.reveal.intensity.value = p.revealIntensity.value;
    }, 10);

    ctx.ticker.events.on("tick", () => {
      const p = ctx.dayCycles.progress;
      const s = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      ctx.night.value = Math.min(s(0.2, 0.33, p), 1 - s(0.6, 0.78, p));
    }, 10);

    // The renderer's animation loop drives the ticker
    renderer.setAnimationLoop((time) => ctx.ticker.update(time));
    return ctx;
  }

  /** Stop the frame loop and free every GPU resource. The context cannot be used afterwards. */
  destroy() {
    const { renderer, scene } = this;
    renderer.setAnimationLoop(null);
    this.viewport.dispose();
    const materials = new Set<THREE.Material>();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) materials.add(mat);
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    });
    for (const mat of materials) {
      (mat as any).map?.dispose?.();
      mat.dispose();
    }
    for (const r of this.cache.values()) r.dispose();
    this.cache.clear();
    this.mist.texture.dispose();
    this.noises.perlin.dispose();
    this.rendering.dispose();
    scene.clear();
    try { renderer.dispose(); } catch (e) { console.warn("studymap: renderer dispose failed", e); }
  }
}
