import { fromPixel, key } from "../../core/hex";
import { HEX_SIZE, STEP_HEIGHT, MAX_STEP } from "../constants";
import type { MapData } from "../data/types";
import { Events } from "../core/Events";
import type { Ctx } from "../context";
import type { View } from "./View";
import { Vector3 } from "three/webgpu";

/** Extra pick height above a tile that carries a building, so the roof counts as part of the tile. */
const BUILDING_PICK = { topic: 2.8, exercise: 1.6 } as const;

/**
 * Hex picking without mesh raycasts: walk horizontal planes from the top down and take the first one whose xz point
 * lies in a tile that is at least that tall. Emits `hover(tileIndex | -1)` and `tap(tileIndex)`.
 */
export class Picking {
  /** Events: hover(tile, prev), tap(tile, e), shipHover(ship), shipTap(ship). */
  readonly events = new Events();
  hovered = -1;
  shipHovered = -1;
  /** Optional ships layer: tested before tiles. */
  ships: { hitTest(x: number, y: number): number; setHover(i: number): void } | null = null;
  /** Optional pins layer (people on the map): tested first. Events: pinHover(pin), pinTap(pin, e). */
  pins: { hitTest(x: number, y: number): number; setHover(i: number): void } | null = null;
  pinHovered = -1;
  /** Off for a non-interactive map: nothing is hovered or tapped. */
  enabled = true;
  private kinds = new Map<string, "topic" | "exercise">();
  private kindsOf: unknown = null;
  private tmp = new Vector3();
  private pointer = { x: 0, y: 0, inside: false };

  constructor(private ctx: Ctx, private map: MapData, private view: View) {
    const el = ctx.canvas;
    el.addEventListener("pointermove", (e) => {
      if (!this.enabled) return;
      this.pointer = { x: e.clientX, y: e.clientY, inside: true };
      if (e.pointerType === "mouse") this.refresh();
    });
    el.addEventListener("pointerleave", () => { this.pointer.inside = false; this.set(-1); this.setShip(-1); this.setPin(-1); });
    view.events.on("pointerup", (e: PointerEvent) => {
      if (view.moved || !this.enabled) return;
      this.pointer = { x: e.clientX, y: e.clientY, inside: true };
      const pin = this.pins?.hitTest(e.clientX, e.clientY) ?? -1;
      if (pin >= 0) {
        this.set(-1);
        this.events.trigger("pinTap", [pin, e]);
        return;
      }
      const ship = this.ships?.hitTest(e.clientX, e.clientY) ?? -1;
      if (ship >= 0) {
        this.set(-1);
        this.events.trigger("tap", [-1, e]);
        this.events.trigger("shipTap", [ship, e]);
        return;
      }
      const i = this.pick(e.clientX, e.clientY);
      this.set(e.pointerType === "mouse" ? i : -1);
      this.events.trigger("tap", [i, e]);
    });
    // while the camera moves under a still pointer the hovered tile changes
    ctx.ticker.events.on("tick", () => { if (view.dragging || !this.enabled) { this.set(-1); this.setShip(-1); this.setPin(-1); } else if (this.pointer.inside) this.refresh(); }, 12);
  }

  private refresh() {
    if (this.view.dragging) return;
    const pin = this.pins?.hitTest(this.pointer.x, this.pointer.y) ?? -1;
    this.setPin(pin);
    const ship = pin >= 0 ? -1 : this.ships?.hitTest(this.pointer.x, this.pointer.y) ?? -1;
    this.setShip(ship);
    this.set(ship >= 0 || pin >= 0 ? -1 : this.pick(this.pointer.x, this.pointer.y));
  }

  private setPin(i: number) {
    if (i === this.pinHovered) return;
    this.pinHovered = i;
    this.pins?.setHover(i);
    this.events.trigger("pinHover", [i]);
  }

  /** The map was rebuilt: tile and pin indices are no longer valid, forget what was hovered. */
  reset() {
    this.set(-1);
    this.setPin(-1);
  }

  private setShip(i: number) {
    if (i === this.shipHovered) return;
    this.shipHovered = i;
    this.ships?.setHover(i);
    this.events.trigger("shipHover", [i]);
  }

  private set(i: number) {
    if (i === this.hovered) return;
    const prev = this.hovered;
    this.hovered = i;
    this.events.trigger("hover", [i, prev]);
  }

  pick(clientX: number, clientY: number): number {
    const top = MAX_STEP * STEP_HEIGHT + 3;
    for (let y = top; y >= 0; y -= STEP_HEIGHT * 0.5) {
      const p = this.view.worldAt(clientX, clientY, y, this.tmp);
      if (!p) return -1;
      const h = fromPixel(p.x, p.z, HEX_SIZE);
      const ti = this.map.byKey.get(key(h));
      if (ti === undefined) continue;
      const t = this.map.tiles[ti];
      const extra = t.levelId ? BUILDING_PICK[this.kindOf(t.levelId)] : 0;
      if (t.height + extra >= y) return ti;
    }
    return -1;
  }

  private kindOf(levelId: string) {
    const levels = this.map.island.levels;
    if (this.kindsOf !== levels) {
      this.kindsOf = levels;
      this.kinds = new Map(levels.map((l) => [l.id, l.kind]));
    }
    return this.kinds.get(levelId) ?? "topic";
  }
}
