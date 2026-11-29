import * as THREE from "three/webgpu";
import type { Ctx } from "../context";
import type { ShipNote } from "../data/types";

/**
 * Focusable labels over the community ships: a small pennant chip that follows its ship, with a tooltip (title and
 * "Community upload · status") on hover or keyboard focus. Activating a chip (click, Enter, Space) calls `onSelect`.
 * Note ships get no chip: they keep their note card.
 */
interface ShipSource {
  shipNote(i: number): ShipNote | undefined;
  positionOf(i: number, out?: THREE.Vector3): THREE.Vector3;
  readonly notes: ShipNote[];
}

const LIFT = 1.5; // chip height above the waterline, world units
const MARGIN = 8; // keep the tooltip this far from the screen edges

export const SHIP_TAG_CSS = `
.sm-ui .sm-ship{position:absolute;left:0;top:0;pointer-events:auto;appearance:none;margin:0;padding:0;width:30px;height:30px;border-radius:50%;cursor:pointer;
  display:grid;place-items:center;min-height:0;box-sizing:border-box;color:#fff;background:rgba(14,116,144,.78);border:1px solid rgba(255,255,255,.7);box-shadow:0 3px 12px rgba(20,24,60,.35);
  -webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);font:inherit}
.sm-ui .sm-ship:hover:not(:disabled){background:rgba(8,145,178,.92)}
.sm-ui .sm-ship.off{visibility:hidden}
.sm-ui .sm-ship:focus-visible{outline:3px solid #ffd27a;outline-offset:2px}
.sm-ui .sm-ship-flag{width:0;height:0;border-style:solid;border-width:6px 0 6px 13px;border-color:transparent transparent transparent #fff8ee;transform:translateX(2px)}
.sm-ui .sm-ship-tip{position:absolute;left:50%;bottom:calc(100% + 8px);width:max-content;max-width:min(240px,calc(100vw - 32px));padding:8px 10px;border-radius:12px;text-align:left;
  background:rgba(255,250,242,.9);color:#2b2118;border:1px solid rgba(255,255,255,.7);box-shadow:0 6px 24px rgba(20,24,60,.28);
  overflow-wrap:anywhere;font-weight:400;white-space:normal;opacity:0;pointer-events:none;transform:translateX(calc(-50% + var(--dx,0px)))}
.sm-ui .sm-ship:hover .sm-ship-tip,.sm-ui .sm-ship:focus-visible .sm-ship-tip,.sm-ui .sm-ship.hot .sm-ship-tip{opacity:1}
@media (prefers-reduced-motion:no-preference){.sm-ui .sm-ship-tip{transition:opacity .15s}}
.sm-ui .sm-ship-tip b{display:block;font-size:13px;line-height:1.3}
.sm-ui .sm-ship-tip small{display:block;font-size:11px;color:#6b5b49;margin-top:2px}
`;

export class ShipTags {
  private tags: { el: HTMLButtonElement; index: number; x: number; y: number; dx: number; off: boolean }[] = [];
  private v = new THREE.Vector3();
  private hot = -1;
  private tick = () => this.update();

  constructor(private ctx: Ctx, private ships: ShipSource, host: HTMLElement, onSelect: (i: number) => void) {
    ships.notes.forEach((note, index) => {
      const c = note.community;
      if (!c) return;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "sm-ship off";
      el.setAttribute("aria-label", `Community dashboard: ${c.title}. ${c.status}. Opens in a sandbox.`);
      const flag = document.createElement("span");
      flag.className = "sm-ship-flag";
      flag.setAttribute("aria-hidden", "true");
      const tip = document.createElement("span");
      tip.className = "sm-ship-tip";
      tip.setAttribute("aria-hidden", "true");
      const title = document.createElement("b");
      title.textContent = c.title;
      const meta = document.createElement("small");
      meta.textContent = `Community upload · ${c.status}`;
      tip.append(title, meta);
      el.append(flag, tip);
      el.addEventListener("click", () => onSelect(index));
      host.append(el);
      this.tags.push({ el, index, x: NaN, y: NaN, dx: 0, off: true });
    });
    ctx.ticker.events.on("tick", this.tick, 31);
    this.update();
  }

  /** Highlight the chip of the ship under the pointer (index into the ships; -1 clears). */
  setHot(i: number) {
    if (i === this.hot) return;
    this.hot = i;
    for (const t of this.tags) t.el.classList.toggle("hot", t.index === i);
  }

  private update() {
    const { width, height } = this.ctx.viewport;
    for (const t of this.tags) {
      this.ships.positionOf(t.index, this.v);
      this.v.y += LIFT;
      this.v.project(this.ctx.camera);
      const off = !(this.v.z > -1 && this.v.z < 1) || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1;
      if (off !== t.off) { t.off = off; t.el.classList.toggle("off", off); }
      if (off) continue;
      const x = Math.round((this.v.x * 0.5 + 0.5) * width * 2) / 2;
      const y = Math.round((-this.v.y * 0.5 + 0.5) * height * 2) / 2;
      if (x !== t.x || y !== t.y) {
        t.x = x; t.y = y;
        t.el.style.transform = `translate(${x - 15}px,${y - 15}px)`;
        // shift the tooltip so it stays on screen
        const half = Math.min(120, (width - 32) / 2);
        const dx = Math.round(Math.max(MARGIN + half - x, Math.min(width - MARGIN - half - x, 0)));
        if (dx !== t.dx) { t.dx = dx; t.el.style.setProperty("--dx", `${dx}px`); }
      }
    }
  }

  dispose() {
    this.ctx.ticker.events.off("tick", this.tick);
    for (const t of this.tags) t.el.remove();
    this.tags = [];
  }
}
