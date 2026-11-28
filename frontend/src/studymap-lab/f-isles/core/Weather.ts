import type { Ctx } from "../context";
import { lerp, clamp } from "./maths";
import { tween } from "./tween";

export const remapClamp = (v: number, inMin: number, inMax: number, outMin: number, outMax: number) => {
  const t = clamp((v - inMin) / (inMax - inMin), 0, 1);
  return outMin + (outMax - outMin) * t;
};

export interface WeatherProperty {
  name: string;
  min: number;
  max: number;
  value: number;
  overrideValue: number | null;
}

export type WeatherName = "temperature" | "humidity" | "electricField" | "clouds" | "wind" | "rain" | "snow";

/**
 * Weather as smooth 1D noise of the day cycle's absolute progress (it keeps counting, so rain comes and goes over
 * the hour), added on top of the year (season) and day cycle values.
 */
export class Weather {
  properties: WeatherProperty[] = [];
  temperature!: WeatherProperty;
  humidity!: WeatherProperty;
  electricField!: WeatherProperty;
  clouds!: WeatherProperty;
  wind!: WeatherProperty;
  rain!: WeatherProperty;
  snow!: WeatherProperty;

  /** Added to the day cycle's absolute progress (for tests: jump the weather forward). */
  progressOffset = 0;
  /** Debug: pins the lightning hit chance per second (0..1); null = from clouds, electric field and humidity. */
  lightningOverride: number | null = null;
  /** 1 = overrides fully applied. Tweened by start/end. */
  override = { strength: 0 };
  private getters = new Map<WeatherProperty, () => number>();

  constructor(private ctx: Ctx) {
    const day = () => ctx.dayCycles.properties;
    const year = () => ctx.yearCycles.properties;
    const progress = () => ctx.dayCycles.absoluteProgress + this.progressOffset;

    this.add("temperature", -15, 40, () => {
      const variation = this.noise(progress() * 0.4) * 7.5;
      return year().temperature.value + day().temperature.value + variation;
    });
    this.add("humidity", 0, 1, () => year().humidity.value + this.noise(progress() * 0.36) * 0.2);
    this.add("electricField", -1, 1, () => day().electricField.value * this.noise(progress() * 0.53));
    this.add("clouds", -1, 1, () => this.noise(progress() * 0.44));
    this.add("wind", 0, 1, () => this.noise(progress()) * 0.5 + 0.5);
    this.add("rain", 0, 1, () => remapClamp(this.humidity.value, 0.65, 1, 0, 1) * remapClamp(this.clouds.value, 0, 1, 0, 1));
    this.add("snow", -1, 1, () => {
      const rainRatio = remapClamp(this.rain.value, 0.05, 0.3, 0, 1);
      const freezeRatio = remapClamp(this.temperature.value, 0, -5, 0, 1);
      const meltRatio = remapClamp(this.temperature.value, 0, 10, 0, -1);
      return rainRatio * freezeRatio + meltRatio;
    });

    this.update();
    ctx.ticker.events.on("tick", () => this.update(), 8);
  }

  noise(x: number) {
    return Math.sin(x) * Math.sin(x * 1.678) * Math.sin(x * 2.345);
  }

  private add(name: WeatherName, min: number, max: number, get: () => number) {
    const property: WeatherProperty = { name, min, max, value: 0, overrideValue: null };
    this[name] = property;
    this.getters.set(property, get);
    this.properties.push(property);
    property.value = get();
  }

  /** Pin some properties (e.g. `{ rain: 1, wind: 0.8 }`) blended in over `duration` seconds. Others stay automatic. */
  startOverride(values: Partial<Record<WeatherName, number>> = {}, duration = 5) {
    for (const p of this.properties) p.overrideValue = values[p.name as WeatherName] ?? null;
    tween(this.ctx.ticker, this.override, "strength", 1, duration);
  }

  endOverride(duration = 5) {
    tween(this.ctx.ticker, this.override, "strength", 0, duration);
  }

  /** Pin or release a single property. null = automatic. */
  setOverride(name: WeatherName, value: number | null) {
    this[name].overrideValue = value;
    if (value !== null && this.override.strength < 1) this.override.strength = 1;
  }

  update() {
    for (const p of this.properties) {
      let value = this.getters.get(p)!();
      if (this.override.strength > 0 && p.overrideValue !== null) value = lerp(value, p.overrideValue, this.override.strength);
      p.value = value;
    }
  }
}
