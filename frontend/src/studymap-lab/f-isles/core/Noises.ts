import * as THREE from "three/webgpu";
import {
  If, vec2, vec3, vec4, mod, Fn, dot, sin, fract, length, mul, float, uv, floor, ceil, smoothstep, int, mix, Loop, viewportUV,
} from "three/tsl";

/* Shader noise helpers (all return TSL nodes). */

export const hash = Fn(([p_immutable]: any[]) => {
  const p = vec2(p_immutable).toVar();
  p.assign(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))));
  return fract(sin(p).mul(43758.5453123));
}).setLayout({ name: "hash", type: "vec2", inputs: [{ name: "p", type: "vec2" }] }) as any;

/** vec3(distance to nearest cell point, distance to edge, cell id). */
export const voronoiNode = Fn(([uv_immutable, repeat_immutable]: any[]) => {
  const repeat = float(repeat_immutable).toVar();
  const p = vec2(uv_immutable).toVar();
  const cellId = vec2(0.0).toVar();
  p.mulAssign(repeat);
  const i = vec2(floor(p)).toVar();
  const f = vec2(fract(p)).toVar();
  const minDist = float(1.0).toVar();
  const minEdge = float(1.0).toVar();
  const bestId = vec2(0.0).toVar();

  Loop({ start: int(-1), end: int(1), name: "y", condition: "<=" } as any, ({ y }: any) => {
    Loop({ start: int(-1), end: int(1), name: "x", condition: "<=" } as any, ({ x }: any) => {
      const neighbor = vec2(x, y).toVar();
      const cell = vec2(mod(i.add(neighbor), repeat)).toVar();
      const point = vec2(hash(cell)).toVar();
      const diff = vec2(neighbor.add(point.sub(f))).toVar();
      const dist = float(length(diff)).toVar();

      If(dist.lessThan(minDist), () => {
        minEdge.assign(minDist);
        minDist.assign(dist);
        bestId.assign(i.add(neighbor));
      }).ElseIf(dist.lessThan(minEdge), () => {
        minEdge.assign(dist);
      });
    });
  });

  cellId.assign(fract(bestId.div(repeat)));
  return vec3(minDist, minEdge.sub(minDist), hash(cellId).x);
}).setLayout({
  name: "voronoi",
  type: "vec3",
  inputs: [{ name: "uv", type: "vec2" }, { name: "repeat", type: "float" }],
}) as any;

export const modulo = Fn(([divident_immutable, divisor_immutable]: any[]) => {
  const divisor = vec2(divisor_immutable).toVar();
  const divident = vec2(divident_immutable).toVar();
  const positive = vec2(mod(divident, divisor).add(divisor)).toVar();
  return mod(positive, divisor);
}).setLayout({
  name: "modulo",
  type: "vec2",
  inputs: [{ name: "divident", type: "vec2" }, { name: "divisor", type: "vec2" }],
}) as any;

export const random = Fn(([value_immutable]: any[]) => {
  const value = vec2(value_immutable).toVar();
  value.assign(vec2(dot(value, vec2(127.1, 311.7)), dot(value, vec2(269.5, 183.3))));
  return float(-1.0).add(mul(2.0, fract(sin(value).mul(43758.5453123))));
}).setLayout({ name: "random", type: "vec2", inputs: [{ name: "value", type: "vec2" }] }) as any;

/** Tileable gradient noise in 0..1 (roughly). */
export const perlinNode = Fn(([uv_immutable, cell_amount_immutable, period_immutable]: any[]) => {
  const period = vec2(period_immutable).toVar();
  const cellAmount = float(cell_amount_immutable).toVar();
  const p = vec2(uv_immutable).toVar();
  p.assign(p.mul(float(cellAmount)));
  const cellsMin = vec2(floor(p)).toVar();
  const cellsMax = vec2(ceil(p)).toVar();
  const uvFract = vec2(fract(p)).toVar();
  cellsMin.assign(modulo(cellsMin, period));
  cellsMax.assign(modulo(cellsMax, period));
  const blur = vec2(smoothstep(0.0, 1.0, uvFract)).toVar();
  const ll = vec2(random(vec2(cellsMin.x, cellsMin.y))).toVar();
  const lr = vec2(random(vec2(cellsMax.x, cellsMin.y))).toVar();
  const ul = vec2(random(vec2(cellsMin.x, cellsMax.y))).toVar();
  const ur = vec2(random(vec2(cellsMax.x, cellsMax.y))).toVar();
  const fraction = vec2(fract(p)).toVar();

  return mix(
    mix(dot(ll, fraction.sub(vec2(int(0), int(0)))), dot(lr, fraction.sub(vec2(int(1), int(0)))), blur.x),
    mix(dot(ul, fraction.sub(vec2(int(0), int(1)))), dot(ur, fraction.sub(vec2(int(1), int(1)))), blur.x),
    blur.y,
  ).mul(0.8).add(0.5);
}).setLayout({
  name: "perlinNode",
  type: "float",
  inputs: [{ name: "uv", type: "vec2" }, { name: "cell_amount", type: "float" }, { name: "period", type: "vec2" }],
}) as any;

/** Small repeating noise textures baked once at start-up (voronoi, perlin, hash). */
export class Noises {
  resolution = 128;
  voronoi: THREE.Texture;
  perlin: THREE.Texture;
  hash: THREE.Texture;
  private quad = new (THREE.QuadMesh as any)() as THREE.QuadMesh;

  constructor(private renderer: THREE.WebGPURenderer) {
    this.voronoi = this.bake(vec4(voronoiNode(uv(), 8), 0), {});
    this.perlin = this.bake(
      vec4(perlinNode(uv(), 6.0, 6.0).remap(0.1, 0.9, 0.0, 1.0), hash(uv().mul(128).floor().div(128)).x, 0, 0),
      { format: THREE.RedFormat },
    );
    this.hash = this.bake(vec4(hash(viewportUV).x, 0, 0, 0), { format: THREE.RedFormat }, true);
  }

  private bake(output: any, options: { format?: THREE.PixelFormat }, nearest = false) {
    const target = new THREE.RenderTarget(this.resolution, this.resolution, {
      depthBuffer: false,
      type: THREE.HalfFloatType,
      ...options,
    });
    const texture = target.texture;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    if (nearest) {
      texture.minFilter = THREE.NearestFilter;
      texture.magFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
    }

    const material = new THREE.MeshBasicNodeMaterial();
    material.outputNode = output;
    this.quad.material = material;

    const state = THREE.RendererUtils.resetRendererState(this.renderer, undefined as any);
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
    this.renderer.setRenderTarget(null);
    THREE.RendererUtils.restoreRendererState(this.renderer, state);
    return texture;
  }
}
