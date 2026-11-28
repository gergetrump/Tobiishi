/** Tiny ordered event emitter: callbacks run by ascending `order`, then by registration. */
type Callback = (...args: any[]) => void;

export class Events {
  private callbacks = new Map<string, { order: number; fn: Callback }[]>();

  on(name: string, fn: Callback, order = 1) {
    const list = this.callbacks.get(name) ?? [];
    list.push({ order, fn });
    list.sort((a, b) => a.order - b.order);
    this.callbacks.set(name, list);
    return this;
  }

  off(name: string, fn?: Callback) {
    if (!fn) this.callbacks.delete(name);
    else {
      const list = this.callbacks.get(name);
      if (list) this.callbacks.set(name, list.filter((c) => c.fn !== fn));
    }
    return this;
  }

  trigger(name: string, args: unknown[] = []) {
    const list = this.callbacks.get(name);
    if (list) for (const c of [...list]) c.fn(...args);
    return this;
  }
}
