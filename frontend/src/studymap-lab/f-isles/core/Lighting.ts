import * as THREE from "three/webgpu";
import { uniform, color, float } from "three/tsl";
import type { Ctx } from "../context";
import type { UniformNode } from "./uniformType";

/** One directional sun that follows the day cycle; the shadow frustum is centred on `ctx.optimalArea`. */
export class Lighting {
  useDayCycles = true;
  phi = 0.63;
  theta = 0.72;
  phiAmplitude = 0.62;
  thetaAmplitude = 1.25;
  near = 1;
  spherical: THREE.Spherical;
  direction = new THREE.Vector3();
  directionUniform: UniformNode<THREE.Vector3>;
  colorUniform = uniform(color("#ffffff"));
  intensityUniform = uniform(1);
  mapSize: number;
  shadowAmplitude: number;
  depth: number;
  shadowBias = -0.002;
  shadowNormalBias = 0.25;
  shadowRadius: number;

  shadowColor: UniformNode<THREE.Color>;
  coreShadowEdgeLow = uniform(float(-0.25));
  coreShadowEdgeHigh = uniform(float(1));

  light: THREE.DirectionalLight;

  constructor(private ctx: Ctx) {
    const radius = ctx.optimalArea.radius;
    this.spherical = new THREE.Spherical(radius + this.near, this.phi, this.theta);
    this.direction.setFromSpherical(this.spherical).normalize();
    this.directionUniform = uniform(this.direction);
    this.mapSize = ctx.quality.level === 0 ? 2048 : 512;
    this.shadowAmplitude = radius;
    this.depth = radius * 2;
    this.shadowRadius = ctx.quality.level === 0 ? 3 : 2;

    this.shadowColor = uniform(ctx.dayCycles.properties.shadowColor.value);

    this.light = new THREE.DirectionalLight(0xffffff, 5);
    this.light.position.setFromSpherical(this.spherical);
    this.light.castShadow = true;
    ctx.scene.add(this.light);
    ctx.scene.add(this.light.target);

    this.updateShadow();

    ctx.ticker.events.on("tick", () => this.update(), 9);
    ctx.viewport.events.on("throttleChange", () => this.refreshArea(), 3);
    ctx.quality.events.on("change", () => {
      this.mapSize = ctx.quality.level === 0 ? 2048 : 512;
      this.updateShadow();
    });
  }

  /** Re-read the optimal area radius (call after the camera framing changed). */
  refreshArea() {
    this.spherical.radius = this.ctx.optimalArea.radius;
    this.shadowAmplitude = this.ctx.optimalArea.radius;
    this.depth = this.ctx.optimalArea.radius * 2;
    this.updateShadow();
  }

  updateShadow() {
    const sh = this.light.shadow;
    sh.camera.top = this.shadowAmplitude;
    sh.camera.right = this.shadowAmplitude;
    sh.camera.bottom = -this.shadowAmplitude;
    sh.camera.left = -this.shadowAmplitude;
    sh.camera.near = this.near;
    sh.camera.far = this.near + this.depth;
    sh.bias = this.shadowBias;
    sh.normalBias = this.shadowNormalBias;
    sh.radius = this.shadowRadius;
    sh.camera.updateProjectionMatrix();
    sh.mapSize.set(this.mapSize, this.mapSize);
  }

  update() {
    const progress = this.ctx.dayCycles.progress;
    if (this.useDayCycles) {
      const offset = 9 / 16;
      this.spherical.theta = this.theta + Math.sin(-(progress + offset) * Math.PI * 2) * this.thetaAmplitude;
      this.spherical.phi = this.phi + Math.cos(-(progress + offset) * Math.PI * 2) * 0.5 * this.phiAmplitude;
    } else {
      this.spherical.theta = this.theta;
      this.spherical.phi = this.phi;
    }

    // Direction for shaders (towards the sun)
    this.direction.setFromSpherical(this.spherical).normalize();

    const center = this.ctx.optimalArea.center;
    this.light.position.setFromSpherical(this.spherical).add(center);
    this.light.target.position.copy(center);

    this.colorUniform.value.copy(this.ctx.dayCycles.properties.lightColor.value);
    this.intensityUniform.value = this.ctx.dayCycles.properties.lightIntensity.value;
  }
}
