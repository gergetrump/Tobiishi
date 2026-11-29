import { ShipTags, SHIP_TAG_CSS } from "./ShipTags";
import * as THREE from "three/webgpu";
import type { Ctx } from "../context";
import { levelState, type Level, type LevelState, type MapData, type ProgressByLevel, type ShipNote } from "../data/types";
import type { World } from "../world/World";
import { HEX_SIZE } from "../constants";
import { CourseBanners } from "./CourseBanners";
import { LevelMarkers, MARKER_CSS, levelFraction } from "./LevelMarkers";

type UiWorld = Pick<World, "map" | "view" | "picking" | "lift">;

export interface UiOptions {
  /** Element the overlay is added to (it must be a positioning context; the map host is). */
  host: HTMLElement;
  /** Listen for Enter (open the hovered level) and Escape (close the card) on the window. */
  keyboard: boolean;
  /** Zoom buttons. */
  controls: boolean;
  /** Sound toggle next to the zoom buttons. */
  mute: boolean;
  /** Show the level card on tap. Without it a tap only reports `onSelect`. */
  card: boolean;
}

const STYLE_ID = "sm-ui-style";

const CSS = `
.sm-ui{position:absolute;inset:0;pointer-events:none;font:14px/1.45 system-ui,-apple-system,sans-serif;color:#2b2118;overflow:hidden}
.sm-card{position:absolute;left:16px;bottom:68px;width:min(340px,calc(100vw - 32px));max-height:min(55vh,420px);overflow-y:auto;pointer-events:auto;padding:14px 16px;border-radius:14px;
  background:rgba(255,250,242,.62);border:1px solid rgba(255,255,255,.62);-webkit-backdrop-filter:blur(14px) saturate(1.5);backdrop-filter:blur(14px) saturate(1.5);box-shadow:0 8px 30px rgba(20,24,60,.24),inset 0 1px 0 rgba(255,255,255,.7);overflow-wrap:anywhere}
.sm-card[hidden]{display:none}
.sm-card h2{margin:0 0 2px;font-size:17px;line-height:1.25}
.sm-card .sm-meta{font-size:12px;color:#7a6a58;margin-bottom:8px}
.sm-card p{margin:0 0 10px;white-space:pre-wrap}
.sm-bar{height:6px;border-radius:3px;background:#e4d7bf;margin:6px 0 12px;overflow:hidden}
.sm-bar>i{display:block;height:100%;background:#4f9d69}
.sm-btn{pointer-events:auto;appearance:none;border:0;cursor:pointer;font:inherit;font-weight:600;padding:8px 14px;border-radius:10px;background:#a8271b;color:#fff8ee}
.sm-btn:disabled{background:#bfb4a2;cursor:not-allowed}
.sm-x{position:absolute;right:8px;top:6px;width:28px;height:28px;border-radius:8px;border:0;background:transparent;font-size:18px;cursor:pointer;color:#7a6a58;pointer-events:auto}
.sm-ctl{position:absolute;right:16px;top:16px;display:grid;gap:8px;pointer-events:auto}
.sm-ctl button{width:40px;height:40px;border-radius:14px;cursor:pointer;font-size:20px;font-weight:700;color:#2a2030;background:rgba(255,250,242,.46);border:1px solid rgba(255,255,255,.62);-webkit-backdrop-filter:blur(14px) saturate(1.5);backdrop-filter:blur(14px) saturate(1.5);box-shadow:0 8px 30px rgba(20,24,60,.24),inset 0 1px 0 rgba(255,255,255,.7)}
.sm-note{position:absolute;left:0;top:0;width:min(260px,calc(100vw - 32px));max-height:min(40vh,260px);overflow-y:auto;pointer-events:auto;padding:10px 12px;border-radius:12px;background:rgba(255,250,242,.62);border:1px solid rgba(255,255,255,.62);-webkit-backdrop-filter:blur(14px) saturate(1.5);backdrop-filter:blur(14px) saturate(1.5);
  box-shadow:0 6px 24px rgba(20,24,60,.28);overflow-wrap:anywhere;white-space:pre-wrap;transform:translate(-50%,-100%);margin-top:-14px}
.sm-note[hidden]{display:none}
.sm-note b{display:block;font-size:12px;color:#7a6a58;margin-bottom:2px}
`;

const STATE_TEXT: Record<LevelState, string> = {
  locked: "Locked", available: "Ready to start", learning: "In progress", done: "Completed",
};

/**
 * Overlay: level badges + progress rings (ui/LevelMarkers.ts), level card, ship note card and map buttons. */
export class Ui {
  /** Called when the person presses "Open level". */
  onOpen: (levelId: string) => void = () => {};
  /** Called when a level that is not hidden in mist is tapped. */
  onSelect: (levelId: string) => void = () => {};
  /** Shown on the card of a level that cannot be opened, instead of the list of prerequisites. */
  lockedText: string | null = null;
  onMuteToggle: () => boolean = () => false;
  /** Hook for sound effects: "hover" when a level is hovered, "select" when one is opened. */
  onSound: (kind: "hover" | "conceal" | "select") => void = () => {};

  private root = document.createElement("div");
  readonly markers: LevelMarkers;
  private banners: CourseBanners;
  private opts: UiOptions;
  private tick = () => this.update();
  private world: UiWorld;
  private hoveredTile = -1;
  private card = document.createElement("div");
  private note = document.createElement("div");
  private noteAnchor: (() => THREE.Vector3) | null = null;
  private selected = -1;
  private selectedId: string | null = null;
  private v = new THREE.Vector3();

  constructor(private ctx: Ctx, world: UiWorld, options: Partial<UiOptions> = {}) {
    this.world = world;
    const opts = this.opts = { host: document.body, keyboard: true, controls: true, mute: true, card: true, ...options };
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS + MARKER_CSS + SHIP_TAG_CSS;
      document.head.append(style);
    }
    this.root.className = "sm-ui";
    this.root.style.visibility = "hidden";
    if (opts.host === document.body) this.root.style.position = "fixed";
    opts.host.append(this.root);

    this.markers = new LevelMarkers(ctx, world);
    this.markers.build(world.map);
    this.banners = new CourseBanners(ctx, world);
    this.banners.build(world.map);

    this.card.className = "sm-card";
    this.card.hidden = true;
    this.note.className = "sm-note";
    this.note.hidden = true;
    this.root.append(this.card, this.note);

    const ctl = document.createElement("div");
    ctl.className = "sm-ctl";
    ctl.innerHTML = '<button type="button" data-a="in" aria-label="Zoom in">+</button><button type="button" data-a="out" aria-label="Zoom out">&minus;</button>' +
      (opts.mute ? '<button type="button" data-a="mute" aria-label="Toggle sound">&#9835;</button>' : "");
    ctl.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest("button")?.dataset.a;
      if (a === "in") this.zoomIn();
      if (a === "out") this.world.view.zoomBy(0.15);
      if (a === "mute") (e.target as HTMLElement).closest("button")!.style.opacity = this.onMuteToggle() ? "0.45" : "1";
    });
    if (opts.controls) this.root.append(ctl);

    this.listen(world);
    if (opts.keyboard) window.addEventListener("keydown", this.onKey);
    ctx.ticker.events.on("tick", this.tick, 30);
  }

  /**
   * Zoom button: zoom towards land. When the screen centre is over open water, the focus first moves to the land
   * tile nearest the middle of the land in view (or the nearest land at all), so zooming in always ends on an island.
   */
  private zoomIn() {
    const { view, map } = this.world;
    const { focus, optimalArea } = this.ctx;
    const nearest = (x: number, z: number, within = Infinity) => {
      let best: (typeof map.tiles)[number] | undefined, bd = within * within;
      for (const t of map.tiles) {
        const d = (t.x - x) ** 2 + (t.z - z) ** 2;
        if (d < bd) { bd = d; best = t; }
      }
      return best;
    };
    if (map.tiles.length && !nearest(focus.x, focus.z, HEX_SIZE * 1.5)) {
      let x = 0, z = 0, n = 0;
      for (const t of map.tiles) {
        if (Math.hypot(t.x - optimalArea.center.x, t.z - optimalArea.center.z) > optimalArea.radius * 0.7) continue;
        x += t.x; z += t.z; n++;
      }
      const to = n ? nearest(x / n, z / n) : nearest(focus.x, focus.z);
      if (to) view.flyTo(to.x, to.z);
    }
    view.zoomBy(-0.15);
  }

  /** The map data changed (levels, fog, islands): bring badges, rings and banners in line with it. */
  refresh() {
    const { map } = this.world;
    this.hoveredTile = -1;
    const open = this.selectedId && !this.card.hidden ? map.island.levels.find((l) => l.id === this.selectedId) : undefined;
    this.markers.build(map);
    this.banners.build(map);
    const tile = open ? map.levelTile.get(open.id) : undefined;
    if (open && tile !== undefined && !map.fogged?.has(open.id)) { this.selected = tile; this.renderCard(open, map); }
    else this.close();
  }

  /** Close the level card. */
  close() {
    this.selected = -1;
    this.selectedId = null;
    this.card.hidden = true;
  }

  /** Remove the overlay, its listeners and its scene objects. */
  destroy() {
    this.unlisten();
    window.removeEventListener("keydown", this.onKey);
    this.ctx.ticker.events.off("tick", this.tick);
    this.markers.dispose();
    this.banners.dispose();
    this.shipTags?.dispose();
    this.root.remove();
  }

  private listen(world: UiWorld) {
    const hover = (i: number) => this.hover(i);
    const tap = (i: number) => this.select(i);
    world.picking.events.on("hover", hover);
    world.picking.events.on("tap", tap);
    this.unlisten = () => { world.picking.events.off("hover", hover); world.picking.events.off("tap", tap); };
  }
  private unlisten = () => {};

  /**
   * Rebuild after the map was regenerated: pass the new world. Disposes and recreates every badge and ring,
   * closes the open card and rebinds hover / tap to the new picking.
   */
  rebuild(world: UiWorld) {
    this.unlisten();
    this.world = world;
    this.hoveredTile = -1;
    this.close();
    this.hideNote();
    this.markers.build(world.map);
    this.banners.build(world.map);
    this.listen(world);
  }

  /**
   * Update progress live without regenerating the map. Unlocks are recomputed (a level is available when all
   * of its `requires` are done) unless `available` is given. Rings animate; an open card is re-rendered.
   */
  setProgress(progress: ProgressByLevel, available?: Set<string>) {
    const { map } = this.world;
    map.progress = progress;
    map.available = available ?? new Set(map.island.levels.filter((l) => l.requires.every((r) => progress[r]?.done)).map((l) => l.id));
    this.markers.refresh();
    const sel = this.selected >= 0 ? map.tiles[this.selected].levelId : undefined;
    const level = sel ? map.island.levels.find((l) => l.id === sel) : undefined;
    if (level && !this.card.hidden) this.renderCard(level, map);
  }

  /**
   * Enter opens the hovered (else selected) level, Escape closes the card; never while typing. Only bound when the
   * `keyboard` option is on, and Escape is left alone unless a card is open.
   */
  private onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName))) return;
    if (e.key === "Escape") {
      if (this.card.hidden && this.note.hidden) return;
      this.close();
      this.hideNote();
      e.preventDefault();
      return;
    }
    if (e.key !== "Enter") return;
    const ti = this.hoveredTile >= 0 && this.markers.levelAt(this.hoveredTile) ? this.hoveredTile : this.selected;
    const id = ti >= 0 ? this.markers.levelAt(ti) : undefined;
    if (!id) return;
    if (levelState(this.world.map, id) === "locked") { this.select(ti); return; }
    this.onSound("select");
    this.markers.pulse(ti);
    this.onOpen(id);
  };

  /** The overlay stays hidden while the map loads. */
  show(visible = true) {
    this.root.style.visibility = visible ? "visible" : "hidden";
    this.markers.setEnabled(visible);
  }

  private hover(i: number) {
    if (i === this.hoveredTile) return;
    const hadLevel = this.hoveredTile >= 0 && !!this.markers.levelAt(this.hoveredTile);
    this.hoveredTile = i;
    this.markers.setHover(i);
    if (i >= 0 && this.markers.levelAt(i)) this.onSound("hover");
    else if (hadLevel) this.onSound("conceal");
  }

  /** Open the card for the level on tile `i` (or close it). */
  select(i: number) {
    const { map } = this.world;
    const level = i >= 0 && map.tiles[i].levelId && !map.fogged?.has(map.tiles[i].levelId!) ? map.island.levels.find((l) => l.id === map.tiles[i].levelId) : undefined;
    this.hideNote();
    if (!level) { this.close(); return; }
    this.selected = i;
    this.selectedId = level.id;
    this.onSound("select");
    this.markers.pulse(i);
    this.onSelect(level.id);
    if (this.opts.card) this.renderCard(level, map);
  }

  private renderCard(level: Level, map: MapData) {
    const state = levelState(map, level.id);
    const missing = level.requires.filter((r) => !map.progress[r]?.done).map((r) => map.island.levels.find((l) => l.id === r)?.title ?? r);
    const pct = levelFraction(map, level.id);
    this.card.replaceChildren();
    const x = el("button", "sm-x", "×");
    x.setAttribute("aria-label", "Close");
    x.onclick = () => this.close();
    const h = el("h2", "", level.title);
    const stateText = state === "locked" && this.lockedText ? this.lockedText
      : state === "learning" && pct > 0 ? `${STATE_TEXT[state]} \u00b7 ${Math.round(pct * 100)}%` : STATE_TEXT[state];
    const meta = el("div", "sm-meta", [level.kind === "topic" ? "Topic" : "Exercise", level.plannedMin ? `${level.plannedMin} min` : "", stateText].filter(Boolean).join(" · "));
    const sum = el("p", "", level.summary);
    const bar = el("div", "sm-bar");
    const fill = el("i");
    fill.style.width = `${Math.round(Math.min(1, pct) * 100)}%`;
    bar.append(fill);
    const btn = el("button", "sm-btn", state === "done" ? "Review level" : state === "learning" ? "Continue" : "Start level") as HTMLButtonElement;
    btn.disabled = state === "locked";
    btn.onclick = () => this.onOpen(level.id);
    this.card.append(x, h, meta, sum, bar, btn);
    if (state === "locked" && !this.lockedText && missing.length) this.card.append(el("p", "sm-meta", `Finish first: ${missing.join(", ")}`));
    this.card.hidden = false;
  }

  private shipTags: ShipTags | null = null;
  /** Focusable labels over the community ships (hover tooltip, keyboard activation). */
  addShipTags(ships: ConstructorParameters<typeof ShipTags>[1], onSelect: (i: number) => void) {
    this.shipTags?.dispose();
    return this.shipTags = new ShipTags(this.ctx, ships, this.root, onSelect);
  }

  /** Show a ship's note anchored above the ship. */
  showNote(note: ShipNote, anchor: () => THREE.Vector3) {
    this.close();
    this.note.replaceChildren(el("b", "", `${note.author} · ${new Date(note.at).toLocaleDateString()}`), document.createTextNode(note.text));
    this.noteAnchor = anchor;
    this.note.hidden = false;
  }
  hideNote() {
    this.note.hidden = true;
    this.noteAnchor = null;
  }

  private screen(x: number, y: number, z: number) {
    this.v.set(x, y, z).project(this.ctx.camera);
    return {
      x: (this.v.x * 0.5 + 0.5) * this.ctx.viewport.width,
      y: (-this.v.y * 0.5 + 0.5) * this.ctx.viewport.height,
      front: this.v.z > -1 && this.v.z < 1,
    };
  }

  private update() {
    if (this.noteAnchor) {
      const p = this.noteAnchor();
      const s = this.screen(p.x, p.y + 1.6, p.z);
      this.note.style.transform = `translate(${s.x}px,${s.y}px) translate(-50%,-100%)`;
    }
  }
}

function el(tag: string, cls = "", text = "") {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
