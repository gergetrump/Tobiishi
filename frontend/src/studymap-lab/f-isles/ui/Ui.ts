import * as THREE from "three/webgpu";
import type { Ctx } from "../context";
import { levelState, type Level, type LevelState, type MapData, type ProgressByLevel, type ShipNote } from "../data/types";
import type { World } from "../world/World";
import { CourseBanners } from "./CourseBanners";
import { LevelMarkers, MARKER_CSS, levelFraction } from "./LevelMarkers";

type UiWorld = Pick<World, "map" | "view" | "picking" | "lift">;

const CSS = `
.sm-ui{position:fixed;inset:0;pointer-events:none;font:14px/1.45 system-ui,-apple-system,sans-serif;color:#2b2118;overflow:hidden}
.sm-card{position:absolute;left:16px;bottom:68px;width:min(340px,calc(100vw - 32px));max-height:min(55vh,420px);overflow-y:auto;pointer-events:auto;padding:14px 16px;border-radius:14px;
  background:#fbf4e6;box-shadow:0 8px 28px rgba(15,25,55,.35);overflow-wrap:anywhere}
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
.sm-ctl button{width:40px;height:40px;border-radius:12px;border:0;cursor:pointer;font-size:20px;font-weight:700;color:#2b2118;background:rgba(255,248,235,.92);box-shadow:0 2px 8px rgba(20,30,60,.3)}
.sm-note{position:absolute;left:0;top:0;width:min(260px,calc(100vw - 32px));max-height:min(40vh,260px);overflow-y:auto;pointer-events:auto;padding:10px 12px;border-radius:12px;background:#fbf4e6;
  box-shadow:0 6px 20px rgba(15,25,55,.35);overflow-wrap:anywhere;white-space:pre-wrap;transform:translate(-50%,-100%);margin-top:-14px}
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
  onMuteToggle: () => boolean = () => false;
  /** Hook for sound effects: "hover" when a level is hovered, "select" when one is opened. */
  onSound: (kind: "hover" | "conceal" | "select") => void = () => {};

  private root = document.createElement("div");
  private markers: LevelMarkers;
  private banners: CourseBanners;
  private world: UiWorld;
  private hoveredTile = -1;
  private card = document.createElement("div");
  private note = document.createElement("div");
  private noteAnchor: (() => THREE.Vector3) | null = null;
  private selected = -1;
  private v = new THREE.Vector3();

  constructor(private ctx: Ctx, world: UiWorld) {
    this.world = world;
    const style = document.createElement("style");
    style.textContent = CSS + MARKER_CSS;
    document.head.append(style);
    this.root.className = "sm-ui";
    this.root.style.visibility = "hidden";
    document.body.append(this.root);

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
    ctl.innerHTML = '<button data-a="in" aria-label="Zoom in">+</button><button data-a="out" aria-label="Zoom out">&minus;</button><button data-a="mute" aria-label="Toggle sound">&#9835;</button>';
    ctl.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest("button")?.dataset.a;
      if (a === "in") world.view.zoomBy(-0.15);
      if (a === "out") world.view.zoomBy(0.15);
      if (a === "mute") (e.target as HTMLElement).closest("button")!.style.opacity = this.onMuteToggle() ? "0.45" : "1";
    });
    this.root.append(ctl);

    this.listen(world);
    window.addEventListener("keydown", this.onKey);
    ctx.ticker.events.on("tick", () => this.update(), 30);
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
    this.selected = -1;
    this.card.hidden = true;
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

  /** Enter opens the hovered (else selected) level, except while typing. */
  private onKey = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName))) return;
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
    if (!level) { this.selected = -1; this.card.hidden = true; return; }
    this.selected = i;
    this.onSound("select");
    this.markers.pulse(i);
    this.renderCard(level, map);
  }

  private renderCard(level: Level, map: MapData) {
    const state = levelState(map, level.id);
    const missing = level.requires.filter((r) => !map.progress[r]?.done).map((r) => map.island.levels.find((l) => l.id === r)?.title ?? r);
    const pct = levelFraction(map, level.id);
    this.card.replaceChildren();
    const x = el("button", "sm-x", "×");
    x.setAttribute("aria-label", "Close");
    x.onclick = () => { this.selected = -1; this.card.hidden = true; };
    const h = el("h2", "", level.title);
    const meta = el("div", "sm-meta", `${level.kind === "topic" ? "Topic" : "Exercise"} · ${level.plannedMin} min · ${STATE_TEXT[state]}`);
    const sum = el("p", "", level.summary);
    const bar = el("div", "sm-bar");
    const fill = el("i");
    fill.style.width = `${Math.round(Math.min(1, pct) * 100)}%`;
    bar.append(fill);
    const btn = el("button", "sm-btn", state === "done" ? "Review level" : state === "learning" ? "Continue" : "Start level") as HTMLButtonElement;
    btn.disabled = state === "locked";
    btn.onclick = () => this.onOpen(level.id);
    this.card.append(x, h, meta, sum, bar, btn);
    if (state === "locked") this.card.append(el("p", "sm-meta", `Finish first: ${missing.join(", ")}`));
    this.card.hidden = false;
  }

  /** Show a ship's note anchored above the ship. */
  showNote(note: ShipNote, anchor: () => THREE.Vector3) {
    this.card.hidden = true;
    this.selected = -1;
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
    const { map, view, lift } = this.world;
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
