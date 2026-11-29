import { Fn, float, hash, texture, uniform } from "three/tsl";
import type { Ctx } from "../context";
import { remapClamp } from "../core/Weather";

/** Weather inputs for the water mask. Plug `splashesNode` / `iceNode` into Water's detail mask (max them in). */
export interface WaterWeather {
  /** 1 = ripples visible; fades out when the temperature drops below 0 (the sea freezes). */
  ripplesRatio: any;
  /** Rain drops on the surface, rain squared. */
  splashesRatio: any;
  /** 0 = open water, 1 = frozen out to the full depth. */
  iceRatio: any;
  /** Expanding rain rings (0/1 mask). `position` is a vec2 in world xz. */
  splashesNode: (position: any) => any;
  /** Ice plates (0/1 mask). `depth01` is how deep the water is (0 shore .. 1 deep); the ice grows from the shore. */
  iceNode: (position: any, depth01?: any) => any;
}

const cache = new WeakMap<Ctx, WaterWeather>();

/** The shared water-weather helpers of this context, created on first use. */
export function waterWeather(ctx: Ctx): WaterWeather {
  const existing = cache.get(ctx);
  if (existing) return existing;

  const ripplesRatio = uniform(1);
  const splashesRatio = uniform(0);
  const iceRatio = uniform(0);

  // Ice
  const iceNoiseFrequency = uniform(0.3);
  const iceNode = Fn(([position, depth01]: any[]) => {
    const voronoi = texture(ctx.noises.voronoi, position.mul(iceNoiseFrequency)).g;
    const ice = depth01.remapClamp(0, iceRatio, 0, 1).toVar();
    return voronoi.step(ice);
  });

  // Splashes
  const noiseFrequency = uniform(0.33);
  const timeFrequency = uniform(6);
  const thickness = uniform(0.3);
  const edgeLow = uniform(0.14);
  const edgeHigh = uniform(1);
  const splashesNode = Fn(([position]: any[]) => {
    const voronoi = texture(ctx.noises.voronoi, position.mul(noiseFrequency));
    const perlin = texture(ctx.noises.perlin, position.mul(noiseFrequency.mul(0.25))).r;

    const splash = voronoi.r.toVar();
    const timeRandom = hash(voronoi.b.mul(123456)).add(perlin);
    const time = ctx.wind.localTime.mul(timeFrequency).add(timeRandom);
    splash.assign(splash.sub(time).mod(1));

    const edge = voronoi.g.remapClamp(edgeLow, edgeHigh, 0, 1);
    splash.assign(splash.step(thickness.mul(edge)).oneMinus());

    const visible = hash(voronoi.b.mul(654321)).add(perlin).mod(1);
    splash.assign(splash.mul(splashesRatio.step(visible)));
    return splash;
  });

  const result: WaterWeather = {
    ripplesRatio, splashesRatio, iceRatio,
    splashesNode: (position) => splashesNode(position),
    iceNode: (position, depth01 = float(1)) => iceNode(position, depth01),
  };
  cache.set(ctx, result);

  ctx.ticker.events.on("tick", () => {
    const w = ctx.weather;
    ripplesRatio.value = remapClamp(w.temperature.value, 0, -3, 1, 0);
    iceRatio.value = remapClamp(w.temperature.value, 0, -5, 0, 1);
    splashesRatio.value = Math.pow(w.rain.value, 2);
  }, 9);

  return result;
}
