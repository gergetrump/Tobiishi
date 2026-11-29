import { Events } from "./Events";

/** Size and pixel ratio of the canvas; `change` fires on every resize, `throttleChange` after resizing settles. */
export class Viewport {
  events = new Events();
  width = 1;
  height = 1;
  ratio = 1;
  /** Hard cap on the pixel ratio and on the total canvas pixels: browser zoom on a retina screen can reach 8+ MP. */
  pixelRatioMax = 1.5;
  maxPixels = 3_000_000;
  /** 0.6..1, lowered at runtime by `Rendering` when frames are slow. */
  adaptiveScale = 1;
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

  /** Pixel ratio the device and the pixel budget allow at the current size (before adaptive scaling). */
  get allowedRatio() {
    const budget = Math.sqrt(this.maxPixels / (this.width * this.height));
    return Math.max(0.75, Math.min(window.devicePixelRatio || 1, this.pixelRatioMax, budget));
  }

  measure() {
    const b = this.domElement.getBoundingClientRect();
    this.width = Math.max(1, b.width);
    this.height = Math.max(1, b.height);
    this.ratio = this.width / this.height;
    this.pixelRatio = this.allowedRatio * this.adaptiveScale;
  }
}
