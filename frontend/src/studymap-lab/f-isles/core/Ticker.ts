import { uniform } from "three/tsl";
import { Events } from "./Events";

/** Frame clock. Driven by the renderer's animation loop through `update(timeMs)`. */
export class Ticker {
  elapsed = 0;
  delta = 1 / 60;
  maxDelta = 1 / 30;
  /** Simulation speed multiplier for "scaled" time (wind, water). */
  scale = 2;
  deltaScaled = this.delta * this.scale;
  elapsedScaled = 0;
  deltaAverage = 1 / 60;
  private waits: [number, () => void][] = [];
  private lastDeltas: number[] = [];

  elapsedUniform = uniform(0);
  deltaUniform = uniform(this.delta);
  elapsedScaledUniform = uniform(0);
  deltaScaledUniform = uniform(this.deltaScaled);

  events = new Events();

  update(timeMs: number) {
    const seconds = timeMs / 1000;
    this.delta = Math.min(seconds - this.elapsed, this.maxDelta);
    this.elapsed = seconds;
    this.deltaScaled = this.delta * this.scale;
    this.elapsedScaled += this.deltaScaled;

    this.lastDeltas.unshift(this.delta);
    if (this.lastDeltas.length > 30) this.lastDeltas.length = 30;
    this.deltaAverage = this.lastDeltas.reduce((a, b) => a + b, 0) / this.lastDeltas.length;

    this.elapsedUniform.value = this.elapsed;
    this.deltaUniform.value = this.delta;
    this.elapsedScaledUniform.value = this.elapsedScaled;
    this.deltaScaledUniform.value = this.deltaScaled;

    for (let i = 0; i < this.waits.length; i++) {
      const w = this.waits[i];
      if (--w[0] === 0) {
        w[1]();
        this.waits.splice(i, 1);
        i--;
      }
    }

    this.events.trigger("tick");
  }

  /** Run `callback` after `frames` ticks. */
  wait(frames: number, callback: () => void) {
    this.waits.push([frames, callback]);
  }
}
