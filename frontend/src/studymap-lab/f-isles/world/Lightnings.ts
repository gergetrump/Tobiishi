import * as THREE from "three/webgpu";
import {
  attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, color, cross, floor, Fn, luminance, mix, modelWorldMatrix,
  mul, positionGeometry, positionWorld, step, uniform, vec3, vec4, vertexIndex,
} from "three/tsl";
import type { Ctx } from "../context";
import { LineGeometry } from "./LineGeometry";

/** Small seeded generator (mulberry32) so a given second always gives the same dice. */
const rngFrom = (seed: number) => {
  let a = (seed >>> 0) + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/**
 * Thunderstorms. Once per second the odds are `clouds * electricField * humidity` (night storms mostly); on a
 * hit a jagged bolt strikes near the middle of the view: the whole scene flashes (light and sky) and the bolt
 * thins out over 3 s. One reused bolt mesh, one extra draw call only while it is visible.
 */
export class Lightnings {
  /** Current hit chance per second (0..1), before any debug override. */
  hitChances = 0;
  /** 0..1 flash strength; decays quickly after a strike. */
  flash = uniform(0);
  flashStrength = 0;
  intensity = uniform(3);
  colorA = uniform(color("#ff4c00"));
  colorB = uniform(color("#5180ff"));
  arcDuration = 3;
  mesh: THREE.Mesh;

  private progress = uniform(1);
  private time = Infinity;
  private currentSecond = Math.floor(Date.now() / 1000);
  private center = new THREE.Vector3();

  constructor(private ctx: Ctx) {
    // Jagged bolt: 15 points up a 15 m column
    const rng = rngFrom(1234);
    const points: THREE.Vector3[] = [];
    const count = 15;
    for (let i = 0; i < count; i++) points.push(new THREE.Vector3((rng() - 0.5) * 1, (i * 15) / (count - 1), (rng() - 0.5) * 1));
    const geometry = new LineGeometry(points);

    const thickness = uniform(0.1);
    const easeOut = uniform(5);
    const drift = uniform(1);

    const material = new THREE.MeshBasicNodeMaterial({ transparent: true });
    const origin = uniform(new THREE.Vector3());
    const mixStrength = positionWorld.sub(origin).length().div(8).min(1);
    const mixed = mix(this.colorA, this.colorB, mixStrength);
    material.colorNode = mixed.div(luminance(mixed)).mul(this.intensity);
    material.fog = false;
    material.depthWrite = false;
    material.vertexNode = Fn(() => {
      const ratio = attribute("ratio", "float");
      const tipness = step(ratio, 0.01);
      const p = positionGeometry.toVar();
      p.xz.mulAssign(this.progress.oneMinus().pow(easeOut).oneMinus().mul(tipness.oneMinus()).mul(drift).add(1));

      const world = modelWorldMatrix.mul(vec4(p, 1)).toVar();
      const toCamera = world.xyz.sub(cameraPosition).normalize();
      const nextWorld = modelWorldMatrix.mul(vec4(positionGeometry.add(attribute("direction", "vec3")), 1));
      const nextDelta = nextWorld.xyz.sub(world.xyz).normalize();
      const tangent = cross(nextDelta, toCamera).normalize();

      const final = mul(thickness, ratio.mul(10).min(1), this.progress.oneMinus());
      const sideStep = floor(vertexIndex.toFloat().mul(3).sub(2).div(3).mod(2)).sub(0.5);
      world.addAssign(vec4(tangent.mul(sideStep.mul(final)), 0));
      return cameraProjectionMatrix.mul(cameraViewMatrix.mul(world));
    })();
    (this as any).originUniform = origin;

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
    ctx.scene.add(this.mesh);

    ctx.ticker.events.on("tick", () => this.update(), 12);
  }

  /** Strike at a ground point now. */
  strike(x: number, z: number) {
    const rng = rngFrom(Math.floor(Date.now()));
    this.center.set(x, 0, z);
    this.mesh.position.copy(this.center);
    this.mesh.rotation.y = rng() * Math.PI * 2;
    (this as any).originUniform.value.copy(this.center);
    this.mesh.visible = true;
    this.time = 0;
    this.flashStrength = 1;
  }

  update() {
    const { ctx } = this;
    const w = ctx.weather;

    // Dice once per wall-clock second
    const second = Math.floor(Date.now() / 1000);
    if (second !== this.currentSecond) {
      this.currentSecond = second;
      this.hitChances = Math.max(0, w.clouds.value) * Math.max(0, w.electricField.value) * w.humidity.value;
      const chance = w.lightningOverride ?? this.hitChances;
      const rng = rngFrom(second);
      if (this.time >= this.arcDuration && rng() < chance) {
        const r = ctx.optimalArea.radius;
        this.strike(ctx.optimalArea.center.x + (rng() - 0.5) * r, ctx.optimalArea.center.z + (rng() - 0.5) * r);
      }
    }

    // Bolt
    if (this.mesh.visible) {
      this.time += ctx.ticker.deltaScaled;
      this.progress.value = Math.min(this.time / this.arcDuration, 1);
      if (this.time >= this.arcDuration) this.mesh.visible = false;
    }

    // Flash: sharp rise, quick fall with a flicker; lights the scene and the sky for a moment
    this.flashStrength = Math.max(0, this.flashStrength - ctx.ticker.delta * 3);
    const flicker = 0.75 + 0.25 * Math.sin(ctx.ticker.elapsed * 60);
    const f = this.flashStrength * this.flashStrength * flicker;
    this.flash.value = f;
    if (f > 0.001) {
      ctx.lighting.intensityUniform.value += f * 2.5;
      ctx.fog.colorA.value.lerp(WHITE, f * 0.5);
      ctx.fog.colorB.value.lerp(WHITE, f * 0.5);
    }
  }
}

const WHITE = new THREE.Color(1, 1, 1);
