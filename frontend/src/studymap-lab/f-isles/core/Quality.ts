import { Events } from "./Events";

/** 0 = highest (desktop), 1 = reduced (mobile / coarse pointer). */
export class Quality {
  events = new Events();
  level: 0 | 1;

  constructor() {
    const mobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    this.level = mobile || coarse ? 1 : 0;
  }

  changeLevel(level: 0 | 1) {
    if (level === this.level) return;
    this.level = level;
    this.events.trigger("change", [level]);
  }
}
