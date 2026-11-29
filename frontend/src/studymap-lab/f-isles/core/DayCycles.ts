import * as THREE from "three/webgpu";
import { Cycles, type CycleStep } from "./Cycles";
import type { Ticker } from "./Ticker";

export interface DayProps {
  [key: string]: number | THREE.Color;
  revealColor: THREE.Color;
  revealIntensity: number;
  electricField: number;
  temperature: number;
  lightColor: THREE.Color;
  lightIntensity: number;
  shadowColor: THREE.Color;
  fogColorA: THREE.Color;
  fogColorB: THREE.Color;
  fogNearRatio: number;
  fogFarRatio: number;
}

const c = (hex: string) => new THREE.Color(hex);

export const dayPresets: Record<"day" | "dusk" | "night" | "dawn", DayProps> = {
  day:   { revealColor: c("#5f7dff"), revealIntensity: 12,   electricField: 0,    temperature: 5,    lightColor: c("#ffd2c2"), lightIntensity: 1.2, shadowColor: c("#6d3fff"), fogColorA: c("#00ffff"), fogColorB: c("#9b89ff"), fogNearRatio: 0.315, fogFarRatio: 1.25 },
  dusk:  { revealColor: c("#ff86d9"), revealIntensity: 5.55, electricField: 0.25, temperature: 0,    lightColor: c("#ff8181"), lightIntensity: 1.2, shadowColor: c("#4e009c"), fogColorA: c("#3e53ff"), fogColorB: c("#ff4ce4"), fogNearRatio: 0,     fogFarRatio: 1.25 },
  night: { revealColor: c("#b678ff"), revealIntensity: 10,   electricField: 1,    temperature: -7.5, lightColor: c("#3240ff"), lightIntensity: 3.8, shadowColor: c("#2f00db"), fogColorA: c("#10266f"), fogColorB: c("#490a42"), fogNearRatio: -0.85, fogFarRatio: 1 },
  dawn:  { revealColor: c("#ff9d9d"), revealIntensity: 4.85, electricField: 0.25, temperature: 0,    lightColor: c("#ffa882"), lightIntensity: 1.2, shadowColor: c("#db004f"), fogColorA: c("#f885ff"), fogColorB: c("#ff7d24"), fogNearRatio: 0.3,   fogFarRatio: 1.25 },
};

/** The 240 s day loop: day, dusk, night, dawn. */
export class DayCycles extends Cycles<DayProps> {
  constructor(ticker: Ticker) {
    super(ticker, 4 * 60);
  }

  get presets() { return dayPresets; }

  protected getKeyframes(): CycleStep<DayProps>[] {
    const p = dayPresets;
    return [
      { properties: p.day, stop: 0.0 },
      { properties: p.day, stop: 0.15 },
      { properties: p.dusk, stop: 0.25 },
      { properties: p.night, stop: 0.35 },
      { properties: p.night, stop: 0.6 },
      { properties: p.dawn, stop: 0.8 },
      { properties: p.day, stop: 0.9 },
    ];
  }

  protected getIntervals() {
    return [
      { name: "night", start: 0.25, end: 0.7 },
      { name: "deepNight", start: 0.35, end: 0.6 },
    ];
  }
}
