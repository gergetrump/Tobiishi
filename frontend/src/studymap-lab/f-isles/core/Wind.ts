import { vec2, Fn, texture, uniform } from "three/tsl";
import type { Ctx } from "../context";
import { remapClamp } from "./Weather";

/** Scrolling perlin wind; its strength follows the weather.  `offsetNode(position.xy)` returns a vec2 push in the wind direction. */
export class Wind {
  angle = Math.PI * 0.6;
  direction = uniform(vec2(Math.sin(this.angle), Math.cos(this.angle)));
  positionFrequency = uniform(0.5);
  strength = uniform(0.5);
  localTime = uniform(0);
  timeFrequency = 0.1;
  offsetNode: (position: any) => any;

  constructor(private ctx: Ctx) {
    this.offsetNode = Fn(([position]: any[]) => {
      const p = position.mul(this.positionFrequency);

      const uv1 = p.xy.mul(0.2).add(this.direction.mul(this.localTime)).xy;
      const noise1 = texture(ctx.noises.perlin, uv1).r.sub(0.5);

      const uv2 = p.xy.mul(0.1).add(this.direction.mul(this.localTime.mul(0.2))).xy;
      const noise2 = texture(ctx.noises.perlin, uv2).r.sub(0.5);

      return vec2(this.direction.mul(noise2.add(noise1)).mul(this.strength));
    }) as any;

    ctx.ticker.events.on("tick", () => this.update(), 9);
  }

  update() {
    this.strength.value = remapClamp(this.ctx.weather.wind.value, 0, 1, 0.1, 1);
    this.localTime.value += this.ctx.ticker.deltaScaled * this.timeFrequency * this.strength.value;
  }
}
