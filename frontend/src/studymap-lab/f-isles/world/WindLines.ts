import * as THREE from "three/webgpu";
import {
  attribute, cameraProjectionMatrix, cameraViewMatrix, Fn, floor, modelWorldMatrix, mul, positionGeometry,
  uniform, vec3, vec4, vertexIndex,
} from "three/tsl";
import type { Ctx } from "../context";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { LineGeometry, windLinePoints } from "./LineGeometry";
import { remapClamp } from "../core/Weather";

interface WindLine {
  mesh: THREE.Mesh;
  progress: any;
  /** Seconds left; 0 = free. */
  time: number;
  duration: number;
  from: THREE.Vector3;
}

/**
 * A few thin white streaks that drift across the map along the wind direction, one every 0.3 to 2 seconds
 * (pool of four, reused). Stronger wind makes them faster.
 */
export class WindLines {
  intervalRange = { min: 0.3, max: 2 };
  duration = 4;
  translation = 1;
  thickness = 0.15;
  height = 3.5;
  private pool: WindLine[] = [];
  private nextIn = 1;

  constructor(private ctx: Ctx) {
    const geometry = new LineGeometry(windLinePoints());
    for (let i = 0; i < 4; i++) this.pool.push(this.createLine(geometry));
    ctx.ticker.events.on("tick", () => this.update(), 10);
  }

  private createLine(geometry: THREE.BufferGeometry): WindLine {
    const thickness = uniform(this.thickness);
    const progress = uniform(0);
    const tangent = vec3(0, 1, -1).normalize();

    const material = new DefaultMaterial(this.ctx, {
      colorNode: vec3(1, 1, 1),
      normalNode: vec3(0, 1, 0),
      transparent: true,
      hasCoreShadows: false,
      hasDropShadows: false,
      hasFog: false,
      hasWater: false,
    });
    material.vertexNode = Fn(() => {
      const worldPosition = modelWorldMatrix.mul(vec4(positionGeometry, 1)).toVar();
      const ratio = attribute("ratio", "float");
      const baseThickness = ratio.sub(0.5).abs().mul(2).oneMinus().smoothstep(0, 1);
      const remapedProgress = progress.mul(3).sub(1);
      const progressThickness = ratio.sub(remapedProgress).abs().oneMinus().smoothstep(0, 1);
      const finalThickness = mul(thickness, baseThickness, progressThickness);

      const sideStep = floor(vertexIndex.toFloat().mul(3).sub(2).div(3).mod(2)).sub(0.5);
      worldPosition.addAssign(vec4(tangent.mul(sideStep.mul(finalThickness)), 0));
      return cameraProjectionMatrix.mul(cameraViewMatrix.mul(worldPosition));
    })();

    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    mesh.visible = false;
    this.ctx.scene.add(mesh);
    return { mesh, progress, time: 0, duration: 1, from: new THREE.Vector3() };
  }

  private display() {
    const line = this.pool.find((l) => l.time <= 0);
    if (!line) return;
    const { center, radius } = this.ctx.optimalArea;
    line.duration = line.time = remapClamp(this.ctx.weather.wind.value, 0, 1, 8, 2);
    line.from.set(
      center.x + (Math.random() - 0.5) * radius,
      this.height,
      center.z + (Math.random() - 0.5) * radius,
    );
    line.mesh.rotation.y = this.ctx.wind.angle;
    line.mesh.position.copy(line.from);
    line.mesh.visible = true;
  }

  update() {
    const dt = this.ctx.ticker.delta;
    this.nextIn -= dt;
    if (this.nextIn <= 0) {
      this.display();
      this.nextIn = this.intervalRange.min + Math.random() * (this.intervalRange.max - this.intervalRange.min);
    }

    const angle = this.ctx.wind.angle;
    for (const line of this.pool) {
      if (line.time <= 0) continue;
      line.time -= dt;
      const t = Math.min(1, Math.max(0, 1 - line.time / line.duration));
      if (line.time <= 0) { line.mesh.visible = false; continue; }
      line.progress.value = t;
      line.mesh.position.set(
        line.from.x + Math.sin(angle) * this.translation * t,
        this.height,
        line.from.z + Math.cos(angle) * this.translation * t,
      );
    }
  }
}
