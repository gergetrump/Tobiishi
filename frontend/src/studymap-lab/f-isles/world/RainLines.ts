import * as THREE from "three/webgpu";
import { attribute, Fn, fract, mod, step, uniform, vec2, vec3 } from "three/tsl";
import type { Ctx } from "../context";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { WATER_Y } from "../constants";
import { lerp } from "../core/maths";
import { remapClamp } from "../core/Weather";

/**
 * Falling rain as camera-independent streaks: a fixed set of vertical quads that wrap around the visible area
 * and fall in the vertex shader. Short, slow streaks of the same mesh double as snow. Costs nothing while dry.
 */
export class RainLines {
  count: number;
  speed = 0.25;
  thickness = uniform(0.015);
  elevation = uniform(20);
  incline = uniform(0.2);
  size = uniform(80);
  center = uniform(vec2(0, 0));
  length = uniform(2);
  localTime = uniform(0);
  visibleRatio = uniform(0);
  mesh: THREE.Mesh;

  constructor(private ctx: Ctx) {
    this.count = ctx.quality.level === 0 ? 2 ** 11 : 2 ** 10;
    this.size.value = ctx.optimalArea.radius * 2;

    const geometry = this.buildGeometry();
    const material = new DefaultMaterial(ctx, {
      normalNode: vec3(0, 1, 0),
      transparent: true,
      hasCoreShadows: true,
      hasDropShadows: false,
      hasFog: false,
      hasWater: false,
    });
    material.positionNode = this.positionNode();

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.position.y = WATER_Y;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    ctx.scene.add(this.mesh);

    ctx.ticker.events.on("tick", () => this.update(), 10);
    ctx.viewport.events.on("throttleChange", () => { this.size.value = ctx.optimalArea.radius * 2; }, 2);
  }

  private buildGeometry() {
    const n = this.count;
    const position = new Float32Array(n * 4 * 3);
    const offset = new Float32Array(n * 4 * 2);
    const random = new Float32Array(n * 4);
    const index = new Uint16Array(n * 6);
    for (let line = 0; line < n; line++) {
      const x = Math.random();
      const z = Math.random();
      const r = Math.random();
      for (let v = 0; v < 4; v++) {
        const p = (line * 4 + v) * 3;
        position[p] = x;
        position[p + 2] = z;
        const o = (line * 4 + v) * 2;
        offset[o] = v === 0 || v === 1 ? 1 : 0;
        offset[o + 1] = v === 0 || v === 3 ? 1 : 0;
        random[line * 4 + v] = r;
      }
      const b = line * 4;
      index.set([b, b + 3, b + 2, b + 2, b + 1, b], line * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("offset", new THREE.Float32BufferAttribute(offset, 2));
    g.setAttribute("random", new THREE.Float32BufferAttribute(random, 1));
    g.index = new THREE.Uint16BufferAttribute(index, 1);
    return g;
  }

  private positionNode() {
    return Fn(() => {
      const p = attribute("position", "vec3").toVar();
      const offset = attribute("offset", "vec2");
      const random = attribute("random", "float");
      const tangent = vec2(0.707, -0.707);

      // Wrap around the centre
      p.xz.mulAssign(this.size);
      p.xz.subAssign(this.center);
      const half = this.size.mul(0.5);
      p.x.assign(mod(p.x.add(half), this.size).sub(half));
      p.z.assign(mod(p.z.add(half), this.size).sub(half));
      p.xz.addAssign(this.center);

      // Thickness
      p.xz.addAssign(tangent.mul(offset.x.mul(this.thickness)));

      // Fall from the top, clamped to the ground
      const progress = this.localTime.add(random).mod(1);
      p.y.assign(this.elevation.add(this.length));
      p.y.subAssign(this.length.mul(offset.y.oneMinus()));
      p.y.subAssign(progress.mul(this.elevation.add(this.length)));
      p.y.assign(p.y.clamp(0, this.elevation));

      // Fewer streaks when the rain is light: hide the rest high above the sky
      const visible = step(this.visibleRatio, fract(random.mul(99)));
      p.y.addAssign(visible.mul(99));

      // Incline with the wind
      p.xz.addAssign(tangent.mul(p.y.mul(this.incline).mul(-1)));
      return p;
    })();
  }

  update() {
    const w = this.ctx.weather;
    const rain = w.rain.value;
    const snowRatio = 1 - Math.pow(1 - Math.max(w.snow.value, 0), 4);
    this.visibleRatio.value = Math.pow(rain, 2);
    this.length.value = lerp(remapClamp(rain, 0, 1, 1, 3), 0.03, snowRatio);
    this.speed = lerp(remapClamp(rain, 0, 1, 0.2, 0.4), 0.05, snowRatio);
    this.incline.value = remapClamp(w.wind.value, 0, 1, 0.1, 0.4);

    this.mesh.visible = this.visibleRatio.value > 0.00001;
    if (!this.mesh.visible) return;
    this.center.value.set(this.ctx.optimalArea.center.x, this.ctx.optimalArea.center.z);
    this.localTime.value += this.ctx.ticker.deltaScaled * this.speed;
  }
}
