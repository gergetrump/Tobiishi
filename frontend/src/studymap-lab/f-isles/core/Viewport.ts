import { Events } from "./Events";

/** Size and pixel ratio of the map's host element; `change` fires on every resize, `throttleChange` after resizing settles. */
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
  private timeout: number | undefined;
  private observer: ResizeObserver | null = null;
  private onResize = () => {
    const { width, height, pixelRatio } = this;
    this.measure();
    if (width === this.width && height === this.height && pixelRatio === this.pixelRatio) return;
    this.events.trigger("change");
    clearTimeout(this.timeout);
    this.timeout = window.setTimeout(() => this.events.trigger("throttleChange"), 400);
  };

  /** `domElement` is the element the canvas fills (the canvas itself gets a pixel size from the renderer). */
  constructor(public domElement: HTMLElement) {
    this.measure();
    addEventListener("resize", this.onResize);
    if (typeof ResizeObserver === "function") {
      this.observer = new ResizeObserver(this.onResize);
      this.observer.observe(domElement);
    }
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

  dispose() {
    removeEventListener("resize", this.onResize);
    this.observer?.disconnect();
    clearTimeout(this.timeout);
  }
}
