/*
 * Full-screen cover for the gap between the landing scene and the map (only one renderer runs at a time, and the map
 * needs one to a few seconds to start). Hexagon cells grow in from one corner and shrink away towards the other: a
 * port of the diagonal pattern wipe of Bruno Simon's folio-2025 `Overlay` (MIT, Copyright (c) 2025 Bruno Simon),
 * drawn with Canvas 2D in the sea's colours, with a calm progress ring while the map loads.
 */

const CSS = `
.tt-cover{position:fixed;inset:0;z-index:60;pointer-events:auto;overflow:hidden}
.tt-cover canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.tt-cover-wait{position:absolute;left:50%;top:50%;display:flex;flex-direction:column-reverse;align-items:center;gap:20px;
  transform:translate(-50%,-50%);color:#f3f8fb;font:600 15px/1.3 system-ui,sans-serif;letter-spacing:.02em;text-align:center;
  max-width:calc(100vw - 32px);opacity:0;transition:opacity .35s ease}
.tt-cover-wait[data-on]{opacity:1}
.tt-cover-text{position:relative;isolation:isolate;padding:12px 24px;border-radius:999px;color:#2a2030;white-space:nowrap;
  background:rgba(255,250,242,.62);border:1px solid rgba(255,255,255,.62);-webkit-backdrop-filter:blur(14px) saturate(1.5);backdrop-filter:blur(14px) saturate(1.5);
  box-shadow:0 8px 30px rgba(20,24,60,.28),inset 0 1px 0 rgba(255,255,255,.7)}
.tt-cover-ring{width:44px;height:44px;border-radius:50%;border:3px solid rgba(243,248,251,.28);border-top-color:#f3f8fb;
  animation:tt-spin 1.1s linear infinite}
@keyframes tt-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion: reduce){.tt-cover-ring{animation:none;border-color:#f3f8fb}}
`;

/** Sea colours: deep in the far corner, shallow in the near one (close to the map's daytime sea). */
const DEEP = "#173f63";
const SHALLOW = "#2f8fb8";
const CELL = 64;
const DIAGONAL = 0.5;

const power1InOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export interface Cover {
  /** Resolves when the screen is fully covered. */
  shown: Promise<void>;
  /** Show the loading ring and its text (after a short while, so quick mounts never flash it). */
  waiting(text: string): void;
  /** Uncover and remove; resolves when gone. Safe to call more than once. */
  hide(): Promise<void>;
}

export function showCover(reduced: boolean): Cover {
  const root = document.createElement("div");
  root.className = "tt-cover";
  const style = document.createElement("style");
  style.textContent = CSS;
  const canvas = document.createElement("canvas");
  const wait = document.createElement("div");
  wait.className = "tt-cover-wait";
  wait.setAttribute("role", "status");
  wait.innerHTML = '<span class="tt-cover-ring" aria-hidden="true"></span><span class="tt-cover-text"></span>';
  root.append(style, canvas, wait);
  document.body.append(root);
  const g = canvas.getContext("2d")!;

  let progress = 0;
  /** Cells fill from the top left (in) or empty towards the bottom right (out). */
  let inverted = false;
  let raf = 0;
  let waitTimer = 0;
  let hiding: Promise<void> | null = null;

  const draw = () => {
    const w = innerWidth, h = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, SHALLOW);
    grad.addColorStop(1, DEEP);
    g.fillStyle = grad;
    if (progress >= 1) { g.fillRect(0, 0, w, h); return; }
    if (progress <= 0) return;
    // pointy-top hexagons in rows; each grows once the diagonal front reaches it
    const rx = CELL / 2, ry = CELL / Math.sqrt(3);
    const diag = Math.hypot(w, h);
    g.beginPath();
    for (let row = -1, y = 0; y < h + CELL; row++, y = row * ry * 1.5) {
      for (let x = row % 2 ? rx : 0; x < w + CELL; x += CELL) {
        let d = Math.hypot(x, y) / diag;
        if (inverted) d = 1 - d;
        const k = Math.max(0, Math.min(1, (progress - d * DIAGONAL) * (1 + DIAGONAL * 2)));
        if (k <= 0) continue;
        const s = k * 1.08;
        for (let i = 0; i < 6; i++) {
          const a = (Math.PI / 3) * i - Math.PI / 2;
          const px = x + Math.cos(a) * ry * s, py = y + Math.sin(a) * ry * s;
          if (i) g.lineTo(px, py); else g.moveTo(px, py);
        }
        g.closePath();
      }
    }
    g.fill();
  };

  const animate = (from: number, to: number, secs: number) => new Promise<void>((resolve) => {
    cancelAnimationFrame(raf);
    if (reduced || secs <= 0) {
      progress = to;
      root.style.transition = "opacity .2s ease";
      root.style.opacity = to >= 1 ? "1" : "0";
      draw();
      setTimeout(resolve, reduced ? 200 : 0);
      return;
    }
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / (secs * 1000));
      progress = from + (to - from) * power1InOut(k);
      draw();
      if (k < 1) raf = requestAnimationFrame(step);
      else resolve();
    };
    raf = requestAnimationFrame(step);
  });

  const onResize = () => draw();
  addEventListener("resize", onResize);
  if (reduced) root.style.opacity = "0";
  const shown = animate(0, 1, 0.7);

  return {
    shown,
    waiting(text) {
      (wait.lastElementChild as HTMLElement).textContent = text;
      clearTimeout(waitTimer);
      waitTimer = window.setTimeout(() => wait.setAttribute("data-on", ""), 600);
    },
    hide() {
      hiding ??= (async () => {
        await shown;
        clearTimeout(waitTimer);
        wait.removeAttribute("data-on");
        inverted = true;
        root.style.pointerEvents = "none";
        await animate(1, 0, 0.8);
        cancelAnimationFrame(raf);
        removeEventListener("resize", onResize);
        root.remove();
      })();
      return hiding;
    },
  };
}
