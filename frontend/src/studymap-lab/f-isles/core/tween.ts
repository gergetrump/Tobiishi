import type { Ticker } from "./Ticker";

export type Ease = (t: number) => number;
export const easeInOut: Ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export const easeOut: Ease = (t) => 1 - Math.pow(1 - t, 3);

const running = new WeakMap<object, Map<string, () => void>>();

/** Animate `target[key]` to `to` over `duration` seconds on the ticker. A new tween on the same property replaces the old one. */
export function tween<T extends object>(
  ticker: Ticker, target: T, key: keyof T & string, to: number, duration: number, ease: Ease = easeInOut,
) {
  const slots = running.get(target) ?? new Map<string, () => void>();
  running.set(target, slots);
  slots.get(key)?.();

  const from = target[key] as unknown as number;
  const set = (v: number) => { (target as any)[key] = v; };
  if (duration <= 0) { set(to); return; }

  let t = 0;
  const step = () => {
    t += ticker.delta / duration;
    if (t >= 1) { set(to); stop(); } else set(from + (to - from) * ease(t));
  };
  const stop = () => { ticker.events.off("tick", step); slots.delete(key); };
  slots.set(key, stop);
  ticker.events.on("tick", step, 7);
}

/** Damped spring toward `target`; call `update(dt)` each frame. */
export class Spring {
  value: number;
  velocity = 0;
  constructor(value = 0, public target = value, public stiffness = 120, public damping = 16) {
    this.value = value;
  }
  update(dt: number) {
    const steps = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.velocity += ((this.target - this.value) * this.stiffness - this.velocity * this.damping) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}
