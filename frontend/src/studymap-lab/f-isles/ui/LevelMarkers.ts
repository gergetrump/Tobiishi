import { levelState, type LevelState, type MapData } from "../data/types";

/** First number shown on badges (L1, L2, ... / E1, E2, ...). Set to 0 for zero-indexed names. */
export const LEVEL_NUMBER_BASE = 1;
/** Badges and rings are shown while zoom (0 close .. 1 far) is below this; a hovered level always shows. */
export const MARKER_MAX_ZOOM = 0.85;
/** Ring radius in world units (a hex tile has size 2). */
const RING_WORLD_RADIUS = 1.5;
/** Ring and badge anchor heights above the tile top. */
const RING_HEIGHT = 1.1;
const BADGE_HEIGHT = 0.1;

export const MARKER_CSS = `
.sm-badge{position:absolute;left:0;top:0;width:0;height:0;will-change:transform;transition:opacity .2s;z-index:1;
  font-family:"Bradley Hand","Segoe Print","Chalkboard SE","Marker Felt","Comic Sans MS",cursive}
.sm-badge[data-on=false],.sm-ring[data-on=false]{opacity:0;visibility:hidden}
.sm-badge[data-hover=true]{z-index:5}
.sm-dia{position:absolute;left:-15px;top:-15px;width:30px;height:30px;box-sizing:border-box;border:3.5px solid #0b0b0b;background:#fff;transform:rotate(45deg) rotate(-9deg);
  box-shadow:0 2px 5px rgba(0,0,0,.35);display:grid;place-items:center;transition:transform .18s}
.sm-badge[data-hover=true] .sm-dia{transform:rotate(45deg) rotate(-9deg) scale(1.12)}
.sm-lbl,.sm-ent{grid-area:1/1;transform:rotate(-45deg);font-size:13px;font-weight:700;line-height:1;color:#0b0b0b;letter-spacing:-.5px;transition:opacity .15s}
.sm-ent{opacity:0;width:15px;height:15px}
.sm-badge[data-hover=true] .sm-lbl{opacity:0}
.sm-badge[data-hover=true] .sm-ent{opacity:1}
.sm-badge[data-state=locked] .sm-dia{background:#b9b6b0;border-color:#4a4845;box-shadow:none}
.sm-badge[data-state=locked] .sm-lbl{color:#4a4845}
.sm-ban{position:absolute;left:0;top:-14px;height:28px;max-width:0;box-sizing:border-box;overflow:hidden;background:#0b0b0b;color:#fff;
  clip-path:polygon(0 0,100% 3%,98% 100%,0 96%);transition:max-width .22s ease-out;pointer-events:none}
.sm-badge[data-hover=true] .sm-ban{max-width:var(--bw,300px)}
.sm-badge[data-flip=true] .sm-ban{left:auto;right:0}
.sm-badge[data-flip=true] .sm-ban span{padding:0 24px 0 18px;text-align:right}
.sm-ban span{display:block;padding:0 18px 0 24px;line-height:28px;font-size:17px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sm-badge[data-state=locked] .sm-ban{background:#3b3a38;color:#d6d3cd}
.sm-ring{position:absolute;left:0;top:0;width:0;height:0;will-change:transform;transition:opacity .25s}
.sm-ring svg{position:absolute;left:-60px;top:-60px;width:120px;height:120px;overflow:visible}
.sm-ring .fill{filter:drop-shadow(0 0 3px #ffd21a) drop-shadow(0 0 9px rgba(255,190,0,.85));transition:stroke-dashoffset .8s ease-out,opacity .3s}
.sm-ring[data-state=locked]{opacity:.4}
`;

const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag: string, attrs: Record<string, string>) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
};

/** 0..1 progress of a level: answered / total, or reading when it has no questions. */
export function levelFraction(map: MapData, id: string) {
  const p = map.progress[id];
  if (!p) return 0;
  if (p.done) return 1;
  return Math.max(0, Math.min(1, p.total ? p.answered / p.total : p.reading));
}

interface Marker {
  tile: number;
  levelId: string;
  badge: HTMLElement;
  banText: HTMLElement;
  ring: HTMLElement;
  fill: SVGElement;
  hidden: boolean;
}

type Project = (x: number, y: number, z: number) => { x: number; y: number; front: boolean };

/**
 * Diamond badge + progress ring for every level building. DOM/SVG only; positions are written as transforms
 * from the shared tick, state (progress, lock) is refreshed by `refresh()`.
 */
export class LevelMarkers {
  private markers = new Map<number, Marker>();
  private hovered = -1;
  private map!: MapData;

  private rings = document.createElement("div");
  private badges = document.createElement("div");

  constructor(root: HTMLElement, private project: Project) {
    // Rings sit under every badge so a hovered badge is never covered by a neighbour's ring
    root.append(this.rings, this.badges);
  }

  /** Replace all markers for `map` (disposes the old ones). */
  build(map: MapData) {
    this.dispose();
    this.map = map;
    const count = { topic: LEVEL_NUMBER_BASE, exercise: LEVEL_NUMBER_BASE };
    for (const level of map.island.levels) {
      const n = count[level.kind]++;
      const tile = map.levelTile.get(level.id);
      if (tile === undefined) continue;

      const ring = document.createElement("div");
      ring.className = "sm-ring";
      ring.innerHTML =
        '<svg viewBox="-60 -60 120 120" aria-hidden="true"><defs><filter id="sm-blur-' + tile + '" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.6"/></filter></defs></svg>';
      const svg = ring.firstElementChild as SVGElement;
      // Arc of 270 degrees, open at the bottom (the gap faces the viewer), starting at bottom-left going clockwise
      const r = 46;
      const a0 = (135 * Math.PI) / 180, a1 = (405 * Math.PI) / 180;
      const arc = (rad: number) =>
        `M${rad * Math.cos(a0)} ${rad * Math.sin(a0)}A${rad} ${rad} 0 1 1 ${rad * Math.cos(a1)} ${rad * Math.sin(a1)}`;
      const common = { fill: "none", pathLength: "100" };
      svg.append(
        svgEl("path", { ...common, d: arc(r), stroke: "rgba(205,212,225,.38)", "stroke-width": "7", filter: `url(#sm-blur-${tile})` }),
        svgEl("path", { ...common, d: arc(r + 4.6), stroke: "rgba(235,240,250,.8)", "stroke-width": "1.3" }),
        svgEl("path", { ...common, d: arc(r - 4.6), stroke: "rgba(235,240,250,.65)", "stroke-width": "1.3" }),
      );
      const fill = svgEl("path", {
        ...common, class: "fill", d: arc(r), stroke: "#ffd21a", "stroke-width": "6", "stroke-linecap": "round",
        "stroke-dasharray": "100 100", "stroke-dashoffset": "100",
      });
      svg.append(fill);

      const badge = document.createElement("div");
      badge.className = "sm-badge";
      const ban = document.createElement("div");
      ban.className = "sm-ban";
      const banText = document.createElement("span");
      ban.append(banText);
      const dia = document.createElement("div");
      dia.className = "sm-dia";
      const lbl = document.createElement("span");
      lbl.className = "sm-lbl";
      lbl.textContent = `${level.kind === "topic" ? "L" : "E"}${n}`;
      const ent = svgEl("svg", { class: "sm-ent", viewBox: "0 0 16 16", fill: "none", stroke: "#0b0b0b", "stroke-width": "2.2", "stroke-linecap": "round", "stroke-linejoin": "round" });
      ent.append(svgEl("path", { d: "M13 3v6H4M7 6L4 9l3 3" }));
      dia.append(lbl, ent);
      badge.append(ban, dia);

      ring.dataset.on = badge.dataset.on = "false";
      this.rings.append(ring);
      this.badges.append(badge);
      this.markers.set(tile, { tile, levelId: level.id, badge, banText, ring, fill, hidden: true });
    }
    this.refresh(true);
  }

  /** Re-read progress and lock state from the map (animates the ring unless `instant`). */
  refresh(instant = false) {
    for (const m of this.markers.values()) {
      const f = levelFraction(this.map, m.levelId);
      const state: LevelState = levelState(this.map, m.levelId);
      const level = this.map.island.levels.find((l) => l.id === m.levelId)!;
      m.badge.dataset.state = m.ring.dataset.state = state;
      m.banText.textContent = `${Math.round(f * 100)}% : ${level.title}`;
      if (instant) m.fill.style.transition = "none";
      m.fill.setAttribute("stroke-dashoffset", String(100 - f * 100));
      m.fill.style.opacity = f > 0 ? "1" : "0";
      if (instant) { void m.fill.getBoundingClientRect(); m.fill.style.transition = ""; }
    }
  }

  setHover(tile: number) {
    this.hovered = tile;
    for (const m of this.markers.values()) m.badge.dataset.hover = String(m.tile === tile);
  }

  levelAt(tile: number) {
    return this.markers.get(tile)?.levelId;
  }

  update(map: MapData, liftOf: (tile: number) => number, zoom: number, dragging: boolean) {
    const showAll = zoom < MARKER_MAX_ZOOM && !dragging;
    for (const m of this.markers.values()) {
      const t = map.tiles[m.tile];
      const hovered = m.tile === this.hovered;
      const y = t.height + liftOf(m.tile);
      const c = this.project(t.x, y + RING_HEIGHT, t.z);
      const on = c.front && (showAll || hovered);
      if (on !== !m.hidden) {
        m.hidden = !on;
        m.badge.dataset.on = m.ring.dataset.on = String(on);
      }
      if (!on) continue;
      const e = this.project(t.x + RING_WORLD_RADIUS, y + RING_HEIGHT, t.z);
      const px = Math.hypot(e.x - c.x, e.y - c.y);
      // Ring radius in the svg is 46 units, so scale = wanted pixel radius / 46
      m.ring.style.transform = `translate(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px) scale(${(px / 46).toFixed(3)})`;
      const b = this.project(t.x, y + BADGE_HEIGHT, t.z);
      const bx = b.x + px * 0.55;
      m.badge.style.transform = `translate(${bx.toFixed(1)}px,${(b.y + px * 0.38).toFixed(1)}px)`;
      // Open the banner towards the side with more room, and cap it to that room
      const room = window.innerWidth;
      const flip = bx > room - bx;
      if (flip !== (m.badge.dataset.flip === "true")) m.badge.dataset.flip = String(flip);
      m.badge.style.setProperty("--bw", `${Math.max(60, Math.min(300, (flip ? bx : room - bx) - 6)).toFixed(0)}px`);
    }
  }

  dispose() {
    for (const m of this.markers.values()) { m.badge.remove(); m.ring.remove(); }
    this.markers.clear();
    this.hovered = -1;
  }
}
