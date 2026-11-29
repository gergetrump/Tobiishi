import * as THREE from "three/webgpu";
import type { Ticker } from "./Ticker";
import { Events } from "./Events";
import { lerp, smoothstep } from "./maths";
import { tween } from "./tween";

export type CycleValue = number | THREE.Color;
export interface CycleStep<P> { properties: P; stop: number }

interface Property<V> { value: V; overrideValue: V | null }

/**
 * Looping keyframe animation on wall-clock time. Subclasses supply the keyframes; `properties`
 * holds the current interpolated values. `pin(progress)` freezes the loop at a given position.
 */
export abstract class Cycles<P extends Record<string, CycleValue>> {
  absoluteProgress: number;
  progress: number;
  progressDelta = 1;
  properties = {} as { [K in keyof P]: Property<P[K]> };
  events = new Events();
  pinned: number | null = null;
  override = { strength: 0, progress: null as number | null };

  private steps: CycleStep<P>[] = [];
  private punctualEvents = new Map<string, { name: string; progress: number }>();
  private intervalEvents = new Map<string, { name: string; start: number; end: number; inInterval: boolean }>();

  constructor(protected ticker: Ticker, public duration = 10) {
    this.absoluteProgress = Date.now() / 1000 / this.duration;
    this.progress = this.absoluteProgress % 1;
    this.setKeyframes(this.getKeyframes());
    for (const iv of this.getIntervals()) this.addIntervalEvent(iv.name, iv.start, iv.end);
    ticker.events.on("tick", () => this.update(), 8);
    this.update(true);
  }

  protected abstract getKeyframes(): CycleStep<P>[];
  protected getIntervals(): { name: string; start: number; end: number }[] { return []; }

  private setKeyframes(steps: CycleStep<P>[]) {
    steps = steps.map((s) => ({ ...s }));
    for (const key in steps[0].properties) {
      const v = steps[0].properties[key];
      (this.properties as any)[key] = { value: v instanceof THREE.Color ? v.clone() : v, overrideValue: null };
    }
    // Fake steps so the loop closes smoothly when stops do not span 0..1
    const first = steps[0];
    const last = steps[steps.length - 1];
    if (last.stop < 1) steps.push({ ...first, stop: 1 + first.stop });
    if (first.stop > 0) steps.unshift({ ...last, stop: -(1 - last.stop) });
    this.steps = steps;
  }

  /** Freeze the cycle at `progress` (0..1), or pass null to resume the wall-clock. */
  pin(progress: number | null) {
    this.pinned = progress === null ? null : ((progress % 1) + 1) % 1;
    this.update();
  }

  update(firstFrame = false) {
    const absolute = Date.now() / 1000 / this.duration;
    this.progressDelta = absolute - this.absoluteProgress;
    this.absoluteProgress = absolute;
    const newProgress = this.pinned ?? absolute % 1;

    const fire = (name: string, args: unknown[] = []) => {
      if (firstFrame) this.ticker.wait(1, () => this.events.trigger(name, args));
      else this.events.trigger(name, args);
    };

    this.punctualEvents.forEach((e) => {
      if (newProgress >= e.progress && this.progress < e.progress) fire(e.name);
    });
    this.intervalEvents.forEach((e) => {
      const inside = newProgress > e.start && newProgress < e.end;
      if (inside !== e.inInterval) {
        e.inInterval = inside;
        fire(e.name, [inside]);
      }
    });

    this.progress = newProgress % 1;
    if (this.override.strength > 0 && this.override.progress !== null)
      this.progress = lerp(this.progress, this.override.progress, this.override.strength);

    // Surrounding keyframes
    let prev = -1;
    this.steps.forEach((s, i) => { if (s.stop <= this.progress) prev = i; });
    const next = (prev + 1) % this.steps.length;
    const a = this.steps[prev];
    const b = this.steps[next];
    const mix = smoothstep(this.progress, a.stop, b.stop);

    for (const key in this.properties) {
      const prop = this.properties[key] as Property<CycleValue>;
      const va = a.properties[key];
      const vb = b.properties[key];
      if (prop.value instanceof THREE.Color) {
        prop.value.lerpColors(va as THREE.Color, vb as THREE.Color, mix);
        if (this.override.strength > 0 && prop.overrideValue)
          prop.value.lerpColors(prop.value, prop.overrideValue as THREE.Color, this.override.strength);
      } else {
        prop.value = lerp(va as number, vb as number, mix);
        if (this.override.strength > 0 && prop.overrideValue !== null)
          prop.value = lerp(prop.value, prop.overrideValue as number, this.override.strength);
      }
    }
  }

  /** Blend the cycle toward custom values (and optionally a progress) over `duration` seconds. */
  startOverride(values: Partial<P> & { progress?: number } = {}, duration = 5) {
    for (const key in this.properties)
      (this.properties[key] as Property<CycleValue>).overrideValue = (values[key] as CycleValue | undefined) ?? null;
    if (values.progress !== undefined) this.override.progress = values.progress;
    tween(this.ticker, this.override, "strength", 1, duration);
  }

  endOverride(duration = 5) {
    tween(this.ticker, this.override, "strength", 0, duration);
  }

  addPunctualEvent(name: string, progress: number) {
    this.punctualEvents.set(name, { name, progress });
  }

  addIntervalEvent(name: string, start: number, end: number) {
    this.intervalEvents.set(name, { name, start, end, inInterval: false });
  }
}
