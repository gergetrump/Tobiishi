import { Events } from "./Events";

/** Size and pixel ratio of the canvas; `change` fires on every resize, `throttleChange` after resizing settles. */
export class Viewport {
  events = new Events();
  width = 1;
  height = 1;
  ratio = 1;
  pixelRatioMax = 2;
  pixelRatio = 1;

  constructor(public domElement: HTMLElement) {
    this.measure();
    let timeout: number | undefined;
    addEventListener("resize", () => {
      this.measure();
      this.events.trigger("change");
      clearTimeout(timeout);
      timeout = window.setTimeout(() => this.events.trigger("throttleChange"), 400);
    });
  }

  measure() {
    const b = this.domElement.getBoundingClientRect();
    this.width = Math.max(1, b.width);
    this.height = Math.max(1, b.height);
    this.ratio = this.width / this.height;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.pixelRatioMax);
  }
}
