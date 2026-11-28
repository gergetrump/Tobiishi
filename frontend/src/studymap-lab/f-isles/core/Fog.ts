import { color, mix, rangeFogFactor, uniform, vec2, viewportUV } from "three/tsl";
import type { Ctx } from "../context";

/** Distance fog plus the radial two-colour sky, both driven by the day cycle. */
export class Fog {
  colorA = uniform(color("#ff0000"));
  colorB = uniform(color("#0000ff"));
  radialCenter = uniform(vec2(0, 0));
  radialStart = uniform(0);
  radialEnd = uniform(1);
  color;
  near;
  far;
  /** 0 = clear, 1 = fully fogged. */
  strength;

  constructor(private ctx: Ctx) {
    const colorMix = vec2(viewportUV.xy).sub(this.radialCenter).length().smoothstep(this.radialStart, this.radialEnd);
    this.color = mix(this.colorA, this.colorB, colorMix);
    ctx.scene.backgroundNode = this.color;

    this.near = uniform(ctx.optimalArea.near);
    this.far = uniform(ctx.optimalArea.far);
    this.strength = rangeFogFactor(this.near, this.far);

    ctx.ticker.events.on("tick", () => this.update(), 10);
  }

  /** Blend a colour node toward the fog colour. */
  apply(colorNode: any) {
    return this.strength.mix(colorNode, this.color);
  }

  update() {
    const area = this.ctx.optimalArea;
    const amplitude = area.far - area.near;
    const p = this.ctx.dayCycles.properties;
    this.colorA.value.copy(p.fogColorA.value);
    this.colorB.value.copy(p.fogColorB.value);
    this.near.value = area.near + p.fogNearRatio.value * amplitude;
    this.far.value = area.near + p.fogFarRatio.value * amplitude;
  }
}
