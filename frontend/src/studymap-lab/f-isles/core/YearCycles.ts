import { Cycles, type CycleStep } from "./Cycles";
import type { Ticker } from "./Ticker";

export interface YearProps {
  [key: string]: number;
  leaves: number;
  temperature: number;
  humidity: number;
  clouds: number;
  wind: number;
}

const presets: Record<"winter" | "spring" | "summer" | "fall", YearProps> = {
  winter: { leaves: 0.25, temperature: 5, humidity: 0.8, clouds: 0.65, wind: 0.3 },
  spring: { leaves: 0, temperature: 15, humidity: 0.65, clouds: 0.45, wind: 0.2 },
  summer: { leaves: 0.25, temperature: 25, humidity: 0.5, clouds: 0.3, wind: 0.1 },
  fall: { leaves: 1, temperature: 15, humidity: 0.65, clouds: 0.65, wind: 0.25 },
};

/**
 * The one-year loop (seasons) on wall-clock time. Winter is centred at 0.125, spring 0.375, summer 0.625, fall 0.875.
 * Pin it with `pin(0..1)` or the `?year=` URL parameter.
 */
export class YearCycles extends Cycles<YearProps> {
  constructor(ticker: Ticker) {
    super(ticker, 60 * 60 * 24 * 365);
    const forced = new URLSearchParams(location.search).get("year");
    if (forced !== null && forced !== "" && !Number.isNaN(Number(forced))) this.pin(Number(forced));
  }

  get presets() { return presets; }

  protected getKeyframes(): CycleStep<YearProps>[] {
    return [
      { properties: presets.winter, stop: 0.125 },
      { properties: presets.spring, stop: 0.375 },
      { properties: presets.summer, stop: 0.625 },
      { properties: presets.fall, stop: 0.875 },
    ];
  }
}
