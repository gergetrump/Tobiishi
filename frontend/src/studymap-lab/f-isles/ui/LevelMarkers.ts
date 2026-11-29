import * as THREE from "three/webgpu";
import { Fn, atan, color, cos, float, length, max, min, mix, select, sin, smoothstep, step, texture, uniform, uv, vec2, vec4 } from "three/tsl";
import type { Ctx } from "../context";
import { levelState, type LevelState, type MapData } from "../data/types";
import type { Lift } from "../world/TileLift";
import type { View } from "../view/View";

/*
 * In-scene level markers.
 * Diamond badge, label banner and enter-key icon are a port of Bruno Simon's InteractivePoints (folio-2025,
 * MIT, https://github.com/brunosimon/folio-2025): same shader, same reveal / conceal animation. The progress
 * ring is original: one flat ring lying on the tile, drawn in the scene so houses hide the part behind them.
 */

/** First number shown on badges (L1, L2, ... / E1, E2, ...). Set to 0 for zero-indexed names. */
export const LEVEL_NUMBER_BASE = 1;
/** Markers are shown while zoom (0 close .. 1 far) is below this; a hovered level always shows. */
export const MARKER_MAX_ZOOM = 0.9;
export const MARKER_CSS = "";

/** Label canvas height in pixels; text is drawn at this size so it stays sharp when the camera is close. */
const LABEL_PX = 160;
const NUM_PX = 512;
const MAX_TITLE = 30;
const FONT = `700 ${LABEL_PX}px "Amatic SC", "Bradley Hand", "Segoe Print", "Marker Felt", cursive`;
const BADGE_UP = 0.45;
/** Where the badge sits relative to the tile centre, towards the camera and to its right (world units). */
const BADGE_TOWARD = 1.45;
const BADGE_RIGHT = 0.75;
const RING_LIFT = 0.12;
/** Half the size of the ring plane in world units; the ring itself is RING_R of that. */
const RING_HALF = 3.2;
/** Ring centre radius and band half-width in world units (as fractions of RING_HALF below). */
const RING_R = 1.9 / RING_HALF;
const RING_HW = 0.25 / RING_HALF;
const GAP_HALF = (50 * Math.PI) / 180;
const TWO_PI = Math.PI * 2;

/** Waits (briefly) for the badge font so the label canvases are measured with the real glyphs. */
export async function loadMarkerFont() {
  try {
    await Promise.race([document.fonts.load('700 64px "Amatic SC"'), new Promise((r) => setTimeout(r, 1500))]);
  } catch { /* fallback font is used */ }
}

/** 0..1 progress of a level: answered / total, or reading when it has no questions. */
export function levelFraction(map: MapData, id: string) {
  const p = map.progress[id];
  if (!p) return 0;
  if (p.done) return 1;
  return Math.max(0, Math.min(1, p.total ? p.answered / p.total : p.reading));
}

/* ---------- small animator with gsap-style eases ---------- */

export type Ease = (t: number) => number;
export const pow2out: Ease = (t) => 1 - (1 - t) * (1 - t);
export const pow2in: Ease = (t) => t * t;
export const backIn = (s: number): Ease => (t) => t * t * ((s + 1) * t - s);
export const elasticOut = (amp: number, period: number): Ease => {
  const p1 = amp >= 1 ? amp : 1;
  const p2 = period / (amp < 1 ? amp : 1);
  const p3 = (p2 / TWO_PI) * (Math.asin(1 / p1) || 0);
  return (t) => (t >= 1 ? 1 : p1 * 2 ** (-10 * t) * Math.sin(((t - p3) * TWO_PI) / p2) + 1);
};

interface Job { obj: any; key: string; from: number; to: number; dur: number; delay: number; ease: Ease; t: number; done?: () => void }
export class Animator {
  private jobs: Job[] = [];
  to(obj: any, key: string, to: number, dur: number, ease: Ease, delay = 0, done?: () => void) {
    this.jobs = this.jobs.filter((j) => !(j.obj === obj && j.key === key));
    this.jobs.push({ obj, key, from: obj[key], to, dur, delay, ease, t: 0, done });
  }
  update(dt: number) {
    if (!this.jobs.length) return;
    const finished: Job[] = [];
    for (const j of this.jobs) {
      j.t += dt;
      const k = (j.t - j.delay) / j.dur;
      if (k < 0) continue;
      j.obj[j.key] = k >= 1 ? j.to : j.from + (j.to - j.from) * j.ease(k);
      if (k >= 1) finished.push(j);
    }
    if (finished.length) {
      this.jobs = this.jobs.filter((j) => !finished.includes(j));
      for (const j of finished) j.done?.();
    }
  }
}

/* ---------- shared resources ---------- */

interface Shared {
  plane: THREE.PlaneGeometry;
  label: THREE.PlaneGeometry;
  ring: THREE.PlaneGeometry;
  key: THREE.Texture;
  /** One texture per distinct badge text (L1, E3 ...), shared by every course. */
  numbers: Map<string, THREE.Texture>;
}

const ink = (hex: string) => new THREE.Color(hex);
/** Slightly over 1 so the lighting and tone mapping do not grey the white. */
const WHITE = new THREE.Color(1.12, 1.12, 1.12);
const COLORS: Record<"normal" | "locked", { back: THREE.Color; line: THREE.Color; ban: THREE.Color; banText: THREE.Color }> = {
  normal: { back: WHITE, line: ink("#000000"), ban: ink("#000000"), banText: WHITE },
  locked: { back: ink("#b9b6b0"), line: ink("#3f3d3a"), ban: ink("#3b3a38"), banText: ink("#d6d3cd") },
};

type Phase = "hidden" | "concealed" | "open";

interface Marker {
  tile: number;
  levelId: string;
  title: string;
  numberText: string;
  /** Where it was built (tile centre and height). */
  at: { x: number; z: number; h: number };
  group: THREE.Group;
  diamond: THREE.Mesh;
  label: THREE.Mesh;
  num: THREE.Mesh;
  keyIcon: THREE.Mesh;
  ring: THREE.Mesh;
  /** Animated scalars (copied to uniforms every frame). */
  a: { th: number; thick: number; label: number; key: number; num: number; ring: number; fill: number };
  u: {
    th: any; thick: any; back: any; line: any; labelOffset: any; ban: any; banText: any; ink: any; fill: any; ringAlpha: any; dim: any;
  };
  labelCanvas: HTMLCanvasElement;
  labelTexture: THREE.Texture;
  labelText: string;
  materials: THREE.Material[];
  phase: Phase;
  state: LevelState;
  basePos: THREE.Vector3;
  baseRing: THREE.Vector3;
}

/**
 * Diamond badge (L1, E2 ...) with a label banner on hover, plus a progress ring lying flat around every level
 * building. `build(map)` replaces all markers; `refresh()` re-reads progress and unlocks.
 */
export class LevelMarkers {
  private markers = new Map<number, Marker>();
  private anim = new Animator();
  private root = new THREE.Group();
  private hovered = -1;
  private enabled = false;
  private map!: MapData;
  private shared: Shared;
  private tick = () => this.update(this.ctx.ticker.delta);
  private toward = new THREE.Vector2();
  private right = new THREE.Vector2();

  constructor(private ctx: Ctx, private world: { view: View; lift: Lift }) {
    const label = new THREE.PlaneGeometry(1, 1);
    label.translate(0.5, 0, 0);
    const ring = new THREE.PlaneGeometry(RING_HALF * 2, RING_HALF * 2);
    ring.rotateX(-Math.PI / 2);
    const key = new THREE.TextureLoader().load("/studymap-lab/f/ui/key-enter.png");
    key.minFilter = key.magFilter = THREE.NearestFilter;
    key.generateMipmaps = false;
    this.shared = { plane: new THREE.PlaneGeometry(2, 2), label, ring, key, numbers: new Map() };
    this.root.visible = false;
    ctx.scene.add(this.root);

    // Direction of the camera on the ground: badges sit on the side of the house that faces the viewer
    const az = world.view.theta;
    this.toward.set(Math.sin(az), Math.cos(az));
    this.right.set(Math.cos(az), -Math.sin(az));

    ctx.ticker.events.on("tick", this.tick, 31);
  }

  /**
   * Make the markers match `map`. A marker whose level, number, title and place did not change is kept (no new
   * materials, no shader work); the others are created or disposed.
   */
  build(map: MapData) {
    const old = new Map([...this.markers.values()].map((m) => [m.levelId, m]));
    const fresh = new Set<Marker>();
    this.markers.clear();
    this.hovered = -1;
    this.map = map;
    // numbered per course: L1, L2 ... and E1, E2 ... restart on every island
    const counts = new Map<string, { topic: number; exercise: number }>();
    for (const level of map.island.levels) {
      const c = counts.get(level.course ?? "") ?? { topic: LEVEL_NUMBER_BASE, exercise: LEVEL_NUMBER_BASE };
      counts.set(level.course ?? "", c);
      const n = c[level.kind]++;
      const tile = map.levelTile.get(level.id);
      if (tile === undefined || map.fogged?.has(level.id)) continue; // not generated yet: hidden in mist
      const title = level.title.length > MAX_TITLE ? `${level.title.slice(0, MAX_TITLE - 1)}…` : level.title;
      const numberText = `${level.kind === "topic" ? "L" : "E"}${n}`;
      const t = map.tiles[tile];
      const prev = old.get(level.id);
      if (prev && prev.title === title && prev.numberText === numberText && prev.at.x === t.x && prev.at.z === t.z && prev.at.h === t.height) {
        old.delete(level.id);
        prev.tile = tile;
        this.markers.set(tile, prev);
      } else {
        const m = this.create(tile, level.id, title, numberText);
        fresh.add(m);
        this.markers.set(tile, m);
      }
    }
    for (const m of old.values()) this.remove(m);
    this.refresh(false, fresh);
  }

  private remove(m: Marker) {
    this.root.remove(m.group, m.ring);
    m.materials.forEach((x) => x.dispose());
    m.labelTexture.dispose();
  }

  private create(tile: number, levelId: string, title: string, numberText: string): Marker {
    const t = this.map.tiles[tile];
    const { shared } = this;
    const materials: THREE.Material[] = [];

    const a = { th: 0, thick: 0.12, label: 1, key: 0, num: 0, ring: 0, fill: 0 };
    const u = {
      th: uniform(0), thick: uniform(0.12), back: uniform(COLORS.normal.back.clone()), line: uniform(COLORS.normal.line.clone()),
      labelOffset: uniform(1), ban: uniform(COLORS.normal.ban.clone()), banText: uniform(COLORS.normal.banText.clone()),
      ink: uniform(COLORS.normal.line.clone()), fill: uniform(0), ringAlpha: uniform(0), dim: uniform(1),
    };

    const group = new THREE.Group();
    group.visible = false;

    /* label banner (canvas text, black plate, white letters) */
    const labelText = `100% : ${title.toUpperCase()}`;
    const height = LABEL_PX;
    const padLeft = LABEL_PX * 0.94, padRight = LABEL_PX * 0.22;
    const measure = document.createElement("canvas").getContext("2d")!;
    measure.font = FONT;
    const width = Math.ceil(measure.measureText(labelText).width) + padLeft + padRight + 2;
    const labelCanvas = document.createElement("canvas");
    labelCanvas.width = width;
    labelCanvas.height = height;
    const labelTexture = new THREE.Texture(labelCanvas);
    labelTexture.minFilter = THREE.LinearMipmapLinearFilter;
    labelTexture.magFilter = THREE.LinearFilter;
    labelTexture.generateMipmaps = true;
    labelTexture.anisotropy = 4;

    const labelMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false });
    // Bruno's label shader: slide the texture with `labelOffset`, discard outside 0..1
    labelMaterial.outputNode = Fn(() => {
      const ux = uv().x.sub(u.labelOffset);
      const text = texture(labelTexture, vec2(ux, uv().y)).r;
      ux.greaterThan(1).discard();
      ux.lessThan(0).discard();
      return vec4(mix(u.ban, u.banText, text), 1);
    })();
    materials.push(labelMaterial);
    const label = new THREE.Mesh(shared.label, labelMaterial);
    label.renderOrder = 6;
    label.scale.set((0.75 * width) / height, 0.75, 1);
    label.position.z = -0.01;
    label.visible = false;
    group.add(label);

    /* diamond (Bruno's shader; the ring line sits flush with the edge) */
    const diamondMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false });
    diamondMaterial.outputNode = Fn(() => {
      const d = max(uv().x.sub(0.5).abs(), uv().y.sub(0.5).abs()).mul(2);
      const lineDistance = u.th.sub(d).sub(u.thick.mul(0.5)).abs();
      const line = step(lineDistance, u.thick.mul(0.5));
      d.greaterThan(u.th).discard();
      return vec4(mix(u.back, u.line, line), 1);
    })();
    materials.push(diamondMaterial);
    const diamond = new THREE.Mesh(shared.plane, diamondMaterial);
    diamond.renderOrder = 7;
    diamond.rotation.z = Math.PI * 0.25;
    diamond.visible = false;
    group.add(diamond);

    /* number inside the diamond */
    let numTexture = shared.numbers.get(numberText);
    if (!numTexture) {
      const numCanvas = document.createElement("canvas");
      numCanvas.width = numCanvas.height = NUM_PX;
      const nctx = numCanvas.getContext("2d")!;
      nctx.fillStyle = "#000";
      nctx.fillRect(0, 0, NUM_PX, NUM_PX);
      nctx.fillStyle = "#fff";
      nctx.strokeStyle = "#fff";
      nctx.lineWidth = NUM_PX * 0.06;
      nctx.lineJoin = "round";
      nctx.font = `700 ${NUM_PX * (numberText.length > 2 ? 0.56 : 0.74)}px "Amatic SC", "Bradley Hand", "Segoe Print", cursive`;
      nctx.textAlign = "center";
      nctx.textBaseline = "middle";
      nctx.strokeText(numberText, NUM_PX / 2, NUM_PX * 0.54);
      nctx.fillText(numberText, NUM_PX / 2, NUM_PX * 0.54);
      numTexture = new THREE.CanvasTexture(numCanvas);
      numTexture.minFilter = THREE.LinearMipmapLinearFilter;
      numTexture.magFilter = THREE.LinearFilter;
      numTexture.generateMipmaps = true;
      numTexture.anisotropy = 4;
      shared.numbers.set(numberText, numTexture);
    }
    const numMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false });
    numMaterial.outputNode = Fn(() => {
      return vec4(u.ink, smoothstep(0.3, 0.7, texture(numTexture, uv()).r));
    })();
    materials.push(numMaterial);
    const num = new THREE.Mesh(shared.plane, numMaterial);
    num.renderOrder = 8;
    num.position.z = 0.01;
    num.rotation.z = -0.12;
    num.visible = false;
    group.add(num);

    /* enter-key icon, shown instead of the number while open */
    const keyMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false });
    keyMaterial.outputNode = Fn(() => {
      return vec4(u.ink, smoothstep(0.3, 0.7, texture(shared.key, uv()).r));
    })();
    materials.push(keyMaterial);
    const keyIcon = new THREE.Mesh(shared.plane, keyMaterial);
    keyIcon.renderOrder = 8;
    keyIcon.position.z = 0.01;
    keyIcon.scale.setScalar(0);
    keyIcon.visible = false;
    group.add(keyIcon);

    /* progress ring: one flat shader, track and fill share the same band so the fill is flush with the bar */
    const ringMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: true });
    const reveal = this.ctx.reveal;
    const RW = RING_R * RING_HALF, HWW = RING_HW * RING_HALF;
    const L = TWO_PI - 2 * GAP_HALF;
    /** Position along the arc (0 at one end, 1 at the other; outside 0..1 in the gap) and the plane coordinate. */
    const arcCoords = () => {
      const p = uv().sub(0.5);
      // angle measured from the gap, which faces the camera (towards +x +z on the ground)
      const raw = atan(p.y, p.x).add(Math.PI / 4);
      const d = raw.sub(raw.div(TWO_PI).round().mul(TWO_PI));
      const s = select(d.lessThan(0), d.negate().sub(GAP_HALF), d.negate().add(TWO_PI).sub(GAP_HALF)).div(L).toVar();
      return { p, s };
    };
    const fade = (a: number, b: number, x: any) => float(1).sub(smoothstep(a, b, x)); // 1 below a, 0 above b

    // Solid part (depth-tested, so houses hide what is behind them): track and fill share one band with flat ends
    ringMaterial.outputNode = Fn(() => {
      const { p, s } = arcCoords();
      const er = length(p).mul(2 * RING_HALF).sub(RW).abs().div(HWW).toVar();
      const shape = fade(0.94, 1.0, er).mul(smoothstep(0.0, 0.003, s)).mul(smoothstep(0.0, 0.003, float(1).sub(s)));
      // track: gentle translucent grey with a soft outline along both edges and across both ends
      const endDist = min(s, float(1).sub(s)).mul(L * RW);
      const border = max(smoothstep(0.62, 0.9, er), fade(0.045, 0.1, endDist));
      const trackAlpha = mix(float(0.14), float(0.5), border);
      const trackColor = mix(color("#c4cee2"), color("#e6ecfa"), border);
      // fill: the map's reveal glow, white-hot core; its leading end fades softly instead of stopping dead
      const fill = u.fill.toVar();
      const filled = fade(0, 0.024, s.sub(fill).add(0.012)).mul(step(0.002, fill));
      const core = fade(0, 0.6, er);
      const glow = reveal.color.mul(reveal.intensity).mul(mix(float(0.22), float(0.85), core));
      return vec4(mix(trackColor, glow, filled), shape.mul(mix(trackAlpha, float(1), filled)).mul(u.ringAlpha).mul(u.dim));
    })();
    materials.push(ringMaterial);
    const ring = new THREE.Mesh(shared.ring, ringMaterial);
    ring.renderOrder = 3;
    ring.visible = false;
    this.root.add(ring);

    // Glow (additive, depth-tested so houses block it): measured from the filled part only, so it wraps around
    // the leading end and fades out smoothly
    const glowMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending });
    glowMaterial.outputNode = Fn(() => {
      const { p, s } = arcCoords();
      const fill = u.fill.toVar();
      const sf = s.clamp(0, fill);
      const ac = sf.mul(-L).sub(GAP_HALF).sub(Math.PI / 4);
      const q = vec2(cos(ac), sin(ac)).mul(RING_R * 0.5);
      const eh = length(p.sub(q)).mul(2 * RING_HALF).div(HWW).toVar();
      const f = float(1).sub(eh.div(3.4).clamp(0, 1));
      const a = f.mul(f).mul(f).mul(step(0.002, fill));
      const col = reveal.color.mul(reveal.intensity.mul(0.1).add(0.6));
      return vec4(col, a.mul(0.7).mul(u.ringAlpha).mul(u.dim));
    })();
    materials.push(glowMaterial);
    const glow = new THREE.Mesh(shared.ring, glowMaterial);
    glow.renderOrder = 4;
    ring.add(glow);
    this.root.add(group);

    const basePos = new THREE.Vector3(
      t.x + this.toward.x * BADGE_TOWARD + this.right.x * BADGE_RIGHT,
      t.height + BADGE_UP,
      t.z + this.toward.y * BADGE_TOWARD + this.right.y * BADGE_RIGHT,
    );
    const baseRing = new THREE.Vector3(t.x, t.height + RING_LIFT, t.z);
    group.position.copy(basePos);
    ring.position.copy(baseRing);

    return {
      tile, levelId, title, numberText, at: { x: t.x, z: t.z, h: t.height }, group, diamond, label, num, keyIcon, ring, a, u, labelCanvas, labelTexture, labelText: "",
      materials, phase: "hidden", state: "available", basePos, baseRing,
    };
  }

  /* ---------- state ---------- */

  /** Re-read progress and lock state from the map (animates the ring unless `instant`). */
  refresh(instant = false, alsoInstant?: Set<unknown>) {
    for (const m of this.markers.values()) {
      const jump = instant || !!alsoInstant?.has(m);
      const f = levelFraction(this.map, m.levelId);
      const state = levelState(this.map, m.levelId);
      m.state = state;
      const c = COLORS[state === "locked" ? "locked" : "normal"];
      m.u.back.value.copy(c.back);
      m.u.line.value.copy(c.line);
      m.u.ink.value.copy(c.line);
      m.u.ban.value.copy(c.ban);
      m.u.banText.value.copy(c.banText);
      m.u.dim.value = state === "locked" ? 0.45 : 1;
      this.drawLabel(m, `${Math.round(f * 100)}% : ${m.title.toUpperCase()}`);
      if (jump) { m.a.fill = f; m.u.fill.value = f; }
      else this.anim.to(m.a, "fill", f, 0.9, pow2out);
    }
  }

  private drawLabel(m: Marker, text: string) {
    if (m.labelText === text) return;
    m.labelText = text;
    const c = m.labelCanvas, g = c.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, c.width, c.height);
    g.font = FONT;
    g.fillStyle = "#fff";
    g.textAlign = "start";
    g.textBaseline = "middle";
    g.fillText(text, LABEL_PX * 0.95, c.height * 0.5 + LABEL_PX * 0.03);
    m.labelTexture.needsUpdate = true;
  }

  setHover(tile: number) {
    this.hovered = this.markers.has(tile) ? tile : -1;
  }

  levelAt(tile: number) {
    return this.markers.get(tile)?.levelId;
  }

  /** Markers appear (with their pop-in animation) once the map is revealed. */
  setEnabled(on: boolean) {
    this.enabled = on;
    this.root.visible = true;
  }

  /** The little bounce Bruno plays when a point is used. */
  pulse(tile: number) {
    const m = this.markers.get(tile);
    if (!m || m.phase !== "open") return;
    this.anim.to(m.a, "th", 0.68, 0.1, pow2out, 0, () => this.anim.to(m.a, "th", 0.58, 1.5, elasticOut(1.3, 0.6)));
  }

  private setPhase(m: Marker, phase: Phase) {
    if (m.phase === phase) return;
    const from = m.phase;
    m.phase = phase;
    const an = this.anim, a = m.a;
    if (phase === "open") {
      m.diamond.visible = m.label.visible = m.group.visible = m.ring.visible = true;
      an.to(a, "th", 0.58, 1.5, elasticOut(1.3, 0.4));
      an.to(a, "thick", 0.1, 1.5, elasticOut(1.3, 0.4));
      an.to(a, "label", 0, 0.6, pow2out, 0.2);
      an.to(a, "num", 0, 0.2, pow2in);
      an.to(a, "key", 0.34, 1.5, elasticOut(1.3, 0.8), 0.6);
      an.to(a, "ring", 1, 0.4, pow2out);
    } else if (phase === "concealed") {
      m.diamond.visible = m.group.visible = m.ring.visible = true;
      const ease = from === "hidden" ? pow2out : backIn(4.5);
      an.to(a, "th", 0.5, 0.6, ease, 0.2);
      an.to(a, "thick", 0.12, 0.6, ease, 0.2);
      an.to(a, "label", -1, 0.6, pow2in);
      an.to(a, "key", 0, 0.5, pow2in);
      an.to(a, "num", 1, 1.2, elasticOut(1.3, 0.8), from === "hidden" ? 0.35 : 0.5);
      an.to(a, "ring", 1, 0.5, pow2out, 0.2);
    } else {
      an.to(a, "th", 0, 0.6, backIn(4.5), 0, () => { if (m.phase === "hidden") m.group.visible = false; });
      an.to(a, "thick", 0.15, 0.6, backIn(4.5));
      an.to(a, "label", 1, 0.6, pow2in);
      an.to(a, "key", 0, 0.4, pow2in);
      an.to(a, "num", 0, 0.3, pow2in);
      an.to(a, "ring", 0, 0.4, pow2in, 0, () => { if (m.phase === "hidden") m.ring.visible = false; });
    }
  }

  private update(dt: number) {
    this.anim.update(dt);
    const { view, lift } = this.world;
    const showAll = this.enabled && view.zoom < MARKER_MAX_ZOOM;
    const q = this.ctx.camera.quaternion;
    for (const m of this.markers.values()) {
      const hovered = m.tile === this.hovered && this.enabled;
      this.setPhase(m, hovered ? "open" : showAll ? "concealed" : "hidden");
      const { a, u } = m;
      u.th.value = a.th;
      u.thick.value = a.thick;
      u.labelOffset.value = a.label;
      u.fill.value = a.fill;
      u.ringAlpha.value = a.ring;
      m.label.visible = Math.abs(a.label) < 0.999 && m.phase !== "hidden";
      m.diamond.visible = a.th > 0.002;
      m.num.visible = a.num > 0.01;
      m.num.scale.setScalar(a.num * 0.4);
      m.keyIcon.visible = a.key > 0.01;
      m.keyIcon.scale.setScalar(a.key);
      if (!m.group.visible && !m.ring.visible) continue;
      const up = lift.value(m.tile);
      m.group.position.set(m.basePos.x, m.basePos.y + up, m.basePos.z);
      m.group.quaternion.copy(q);
      m.ring.position.set(m.baseRing.x, m.baseRing.y + up, m.baseRing.z);
    }
  }

  /** World position of the badge above a level tile (for anchoring host UI), or null without a marker. */
  positionOf(tile: number, out = new THREE.Vector3()) {
    const m = this.markers.get(tile);
    return m ? out.copy(m.basePos) : null;
  }

  dispose() {
    for (const m of this.markers.values()) this.remove(m);
    this.markers.clear();
    this.hovered = -1;
    for (const t of this.shared.numbers.values()) t.dispose();
    this.shared.numbers.clear();
  }
}
