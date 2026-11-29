import type { Ticker } from "../core/Ticker";
import type { Ease } from "../core/tween";
import type { TileLift } from "./TileLift";

/**
 * Eases for scene transitions, in the style of gsap (as used by Bruno Simon's folio-2025, MIT): `back.out(s)` for
 * things that surface or grow with an overshoot, `back.in(s)` for things that duck away, `power2` for plain moves.
 */
export const backOut = (s: number): Ease => (t) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
export const backIn = (s: number): Ease => (t) => t * t * ((s + 1) * t - s);
export const power2In: Ease = (t) => t * t;
export const power2Out: Ease = (t) => 1 - (1 - t) * (1 - t);
export const power1InOut: Ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const elasticOut = (amp: number, period: number): Ease => {
  const p1 = amp >= 1 ? amp : 1;
  const p2 = period / (amp < 1 ? amp : 1);
  const p3 = (p2 / (Math.PI * 2)) * (Math.asin(1 / p1) || 0);
  return (t) => (t >= 1 ? 1 : p1 * 2 ** (-10 * t) * Math.sin(((t - p3) * Math.PI * 2) / p2) + 1);
};

/** How far tiles go under: everything on them ends up below the seabed (same depth as the landing scene). */
export const SINK = -9;

type Channel = "offset" | "grow";

interface Job {
  slot: number;
  channel: Channel;
  /** Start value; read when the delay is over, so a job that follows another starts where that one is. */
  from: number | null;
  to: number;
  delay: number;
  dur: number;
  ease: Ease;
  t: number;
  batch: Batch;
}

interface Batch { left: number; resolve: () => void }

/**
 * Per-tile transition animations on top of the hover lift: the `offset` (sinking and rising) and the `grow` factor
 * (houses, trees and grass scaling around their foot) of single lift slots, each with a delay, a duration and an ease.
 * A new animation of the same slot and channel replaces the running one from where it is, so rapid repeats never
 * jump; `stop` ends everything at its target. With `instant` (reduced motion) every value is set at once.
 */
export class Choreo {
  instant = false;
  private jobs = new Map<number, Job>();
  private tick = () => this.update(this.ticker.delta);

  constructor(private ticker: Ticker, private store: TileLift) {
    // before the lift store (8), so its texture write in the same frame already carries the new values
    ticker.events.on("tick", this.tick, 7);
  }

  private get(slot: number, channel: Channel) {
    return channel === "offset" ? this.store.offset(slot) : this.store.grow(slot);
  }

  private set(slot: number, channel: Channel, v: number) {
    if (channel === "offset") this.store.setOffset(slot, v); else this.store.setGrow(slot, v);
  }

  /**
   * Animate many slots as one batch; resolves when every one of them has finished or was taken over by a later
   * animation (or the choreography was stopped).
   */
  run(items: { slot: number; channel: Channel; to: number; delay?: number; dur: number; ease: Ease; from?: number }[]): Promise<void> {
    return new Promise<void>((resolve) => {
      const batch: Batch = { left: 0, resolve };
      for (const it of items) {
        if (it.slot < 0) continue;
        const k = it.slot * 2 + (it.channel === "grow" ? 1 : 0);
        this.finish(this.jobs.get(k), false);
        if (it.from !== undefined) this.set(it.slot, it.channel, it.from);
        if (this.instant || (it.dur <= 0 && (it.delay ?? 0) <= 0)) {
          this.set(it.slot, it.channel, it.to);
          this.jobs.delete(k);
          continue;
        }
        batch.left++;
        this.jobs.set(k, { slot: it.slot, channel: it.channel, from: null, to: it.to, delay: it.delay ?? 0, dur: Math.max(1e-3, it.dur), ease: it.ease, t: 0, batch });
      }
      if (!batch.left) resolve();
    });
  }

  /** Set values at once (and cancel what was running on those slots). */
  setNow(slots: Iterable<number>, channel: Channel, v: number) {
    for (const slot of slots) {
      if (slot < 0) continue;
      const k = slot * 2 + (channel === "grow" ? 1 : 0);
      this.finish(this.jobs.get(k), false);
      this.jobs.delete(k);
      this.set(slot, channel, v);
    }
  }

  /** Whether any animation is running on these slots. */
  busy(slots: Iterable<number>) {
    for (const slot of slots) if (this.jobs.has(slot * 2) || this.jobs.has(slot * 2 + 1)) return true;
    return false;
  }

  /** Jump every running animation (or those of `slots`) to its end value and resolve the waiting batches. */
  stop(slots?: Iterable<number>) {
    const only = slots ? new Set(slots) : null;
    for (const [k, job] of this.jobs) {
      if (only && !only.has(job.slot)) continue;
      this.jobs.delete(k);
      this.finish(job, true);
    }
  }

  private finish(job: Job | undefined, apply: boolean) {
    if (!job) return;
    if (apply) this.set(job.slot, job.channel, job.to);
    if (--job.batch.left === 0) job.batch.resolve();
  }

  private update(dt: number) {
    if (!this.jobs.size) return;
    for (const [k, j] of this.jobs) {
      j.t += dt;
      const p = (j.t - j.delay) / j.dur;
      if (p < 0) continue;
      if (j.from === null) j.from = this.get(j.slot, j.channel);
      if (p >= 1) {
        this.jobs.delete(k);
        this.finish(j, true);
      } else {
        this.set(j.slot, j.channel, j.from + (j.to - j.from) * j.ease(p));
      }
    }
  }

  dispose() {
    this.ticker.events.off("tick", this.tick);
    this.stop();
  }
}

/** Resolves after `secs` of ticker time (or at once when `secs` <= 0); `cancel()` resolves it early. */
export function tickerWait(ticker: Ticker, secs: number): { done: Promise<void>; cancel: () => void } {
  let cancel = () => {};
  const done = new Promise<void>((resolve) => {
    if (secs <= 0) { resolve(); return; }
    let t = 0;
    const step = () => { t += ticker.delta; if (t >= secs) cancel(); };
    cancel = () => { ticker.events.off("tick", step); resolve(); };
    ticker.events.on("tick", step, 13);
  });
  return { done, cancel };
}
