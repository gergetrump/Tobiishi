import * as THREE from "three/webgpu";
import {
  Fn, color, float, hash, instanceIndex, max, mix, mod, normalize, positionGeometry, rotateUV, sin, step,
  texture, uniform, vec2, vec3,
} from "three/tsl";
import type { Ctx } from "../context";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { MAX_STEP, STEP_HEIGHT } from "../constants";
import { clamp } from "../core/maths";
import type { LandField } from "./LandField";

/**
 * Autumn leaves blown over the ground by the wind. The leaves are stateless: every position is a closed-form
 * function of the instance index and the wind's accumulated time (no compute pass, no buffers), wrapping around
 * the visible area. Stronger gusts lift and tumble them; the number follows the season's `leaves` value.
 */
export class Leaves {
  readonly maxCount: number;
  mesh: THREE.InstancedMesh;
  scale = uniform(0.6);
  /** World units per unit of wind `localTime`. */
  driftSpeed = uniform(12);
  windFrequency = uniform(0.02);
  rotationFrequency = uniform(3);
  rotationElevationMultiplier = uniform(1.4);
  size = uniform(80);
  center = uniform(vec2(0, 0));
  private colorA = uniform(color(0x95513a));
  private colorB = uniform(color(0xf56a3a));
  private lastPower = -1;

  constructor(private ctx: Ctx, land: LandField) {
    this.maxCount = ctx.quality.level === 0 ? 2 ** 11 : 2 ** 9;
    this.size.value = ctx.optimalArea.radius * 2;

    const geometry = new THREE.PlaneGeometry(1, 1);
    const pos = geometry.attributes.position.array as Float32Array;
    pos[0] += 0.15; pos[3] += 0.15; pos[6] -= 0.15; pos[9] -= 0.15; // pinched like a leaf
    geometry.rotateX(-Math.PI * 0.5);

    const i = instanceIndex.toFloat();
    const material = new DefaultMaterial(ctx, {
      side: THREE.DoubleSide,
      colorNode: mix(this.colorA, this.colorB, hash(instanceIndex.add(99))),
      normalNode: normalize(vec3(hash(instanceIndex.add(5)).sub(0.5), 1, hash(instanceIndex.add(6)).sub(0.5))),
      hasWater: false,
      hasDropShadows: true,
    });

    const { wind } = ctx;
    const maxH = MAX_STEP * STEP_HEIGHT;
    material.positionNode = Fn(() => {
      const weight = hash(instanceIndex.add(7)).mul(0.5).add(0.5);

      // Position: random start, drifting with the wind, wrapped around the centre
      const start = vec2(hash(instanceIndex), hash(instanceIndex.add(1))).mul(this.size);
      const drift = wind.direction.mul(wind.localTime.mul(this.driftSpeed).mul(weight.mul(0.6).add(0.4)));
      const half = this.size.mul(0.5);
      const xz = mod(start.add(drift).sub(this.center).add(half), this.size).sub(half).add(this.center).toVar();

      // Gusts lift them
      const noise = texture(ctx.noises.perlin, xz.mul(this.windFrequency).add(wind.direction.mul(wind.localTime))).r;
      const gust = wind.strength.mul(1.2).sub(noise).max(0);
      const lift = gust.mul(weight).mul(3).min(1.5);

      // Ground height, nothing over the sea
      const ground = land.node(xz);
      const onLand = step(0.5, ground.a);
      const y = ground.r.mul(maxH).add(0.03).add(lift);

      // Local shape: tumble more the higher they fly
      const local = positionGeometry.mul(hash(instanceIndex.add(2)).mul(0.5).add(0.5)).mul(this.scale).mul(onLand).toVar();
      const rotationMultiplier = max(lift.mul(this.rotationElevationMultiplier), 0);
      const rotZ = sin(xz.x.mul(this.rotationFrequency)).mul(rotationMultiplier);
      const rotX = sin(xz.y.mul(this.rotationFrequency)).mul(rotationMultiplier);
      local.xy.assign(rotateUV(local.xy, rotZ, vec2(0)));
      local.yz.assign(rotateUV(local.yz, rotX, vec2(0)));
      local.xz.assign(rotateUV(local.xz, i.mul(6.2831).mul(hash(instanceIndex.add(3))), vec2(0)));
      return local.add(vec3(xz.x, y, xz.y));
    })();

    this.mesh = new THREE.InstancedMesh(geometry, material, this.maxCount);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 2;
    ctx.scene.add(this.mesh);

    ctx.ticker.events.on("tick", () => this.update(), 10);
    ctx.viewport.events.on("throttleChange", () => { this.size.value = ctx.optimalArea.radius * 2; }, 2);
    this.update();
  }

  update() {
    this.center.value.set(this.ctx.optimalArea.center.x, this.ctx.optimalArea.center.z);
    // 2^7 leaves at the season's lowest, up to 2^11 in full autumn
    const leaves = this.ctx.yearCycles.properties.leaves.value;
    const power = Math.round(clamp(7 + ((leaves - 0.25) / 0.75) * 4, 5, 11));
    if (power !== this.lastPower) {
      this.lastPower = power;
      this.mesh.count = Math.min(2 ** power, this.maxCount);
    }
  }
}
