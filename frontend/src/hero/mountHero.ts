import "@fontsource-variable/fraunces";
import * as THREE from "three/webgpu";
import { fromPixel, key } from "../studymap-lab/core/hex";
import { rng } from "../studymap-lab/core/rng";
import { Ctx } from "../studymap-lab/f-isles/context";
import { HEX_SIZE, MAX_STEP, STEP_HEIGHT } from "../studymap-lab/f-isles/constants";
import { easeInOut, easeOut, type Ease } from "../studymap-lab/f-isles/core/tween";
import { mergePieces, sharePieceState } from "../studymap-lab/f-isles/data/generateMap";
import type { Tile } from "../studymap-lab/f-isles/data/types";
import { backIn } from "../studymap-lab/f-isles/ui/LevelMarkers";
import { View } from "../studymap-lab/f-isles/view/View";
import { Grass } from "../studymap-lab/f-isles/world/Grass";
import { Leaves } from "../studymap-lab/f-isles/world/Leaves";
import { Lightnings } from "../studymap-lab/f-isles/world/Lightnings";
import { RainLines } from "../studymap-lab/f-isles/world/RainLines";
import { WindLines } from "../studymap-lab/f-isles/world/WindLines";
import { worldSteps, type World } from "../studymap-lab/f-isles/world/World";
import { Choreo, power2In } from "../studymap-lab/f-isles/world/Choreo";
import { HeroLabel, WaterTitle, loadTitleFont } from "./heroDecals";
import { buildHeroLayout, type HeroLayout, type HeroTarget } from "./heroMap";
import { HeroProps, type PropSpot } from "./heroProps";

export type { HeroTarget } from "./heroMap";

export type HeroEvent =
  | { type: "choose"; target: HeroTarget }
  | { type: "ready" }
  | { type: "grown"; target: HeroTarget };

export interface HeroHandle {
  on(cb: (e: HeroEvent) => void): () => void;
  /** After `choose`: the bounce and grow into a calm backdrop (islands in the background, form area free); resolves when done. */
  growInto(target: HeroTarget): Promise<void>;
  /** Reverse back to the two-hex hero. */
  shrinkBack(): Promise<void>;
  /**
   * Leave the scene (before `destroy`, e.g. when the map takes over): every island sinks from the middle outwards
   * while its trees and houses shrink, the boat sails off and the word mark fades. Resolves when all is under water;
   * with reduced motion the canvas fades out instead.
   */
  sinkAway(): Promise<void>;
  /** Screen rectangle (CSS px relative to the host element) where a form card can sit once grown. */
  formArea(): { x: number; y: number; width: number; height: number };
  destroy(): void;
}

export interface HeroOptions {
  /** Fade instead of springs and camera flights (default: the `prefers-reduced-motion` media query). */
  reducedMotion?: boolean;
  /** Freeze the day cycle at 0..1 (0 day, 0.45 night); by default it follows the same clock as the map. */
  timeOfDay?: number;
  /** Text of the visually hidden page heading the hero adds, or false for none (default "TOBiiSHi"). */
  heading?: string | false;
  /** Accessible names of the two hexes. */
  labels?: { login?: string; signup?: string };
  /** Cancel a mount that is still loading (the promise rejects with an AbortError). */
  signal?: AbortSignal;
  seed?: number;
}

/* ---------- tuning ---------- */

const WORDMARK = "TOBiiSHi";
const HERO_PHI = 0.34 * Math.PI;
const MAP_PHI = 0.3 * Math.PI;
/** How far tiles go under: everything on them (houses, trees) ends up below the seabed. */
const SINK = -9;
/** Label banner height on screen (CSS px) and its height above the hex top (world units). */
const LABEL_PX = 30;
const LABEL_Y = 2.25;
const TITLE_INNER = 3.0;
const TITLE_OUTER = 4.75;
/** Below this width the form card takes the lower part of the screen, otherwise the right half. */
const NARROW = 760;

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const backOut = (s: number): Ease => (t) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

interface Pose { fx: number; fz: number; zoom: number; phi: number }
interface Rect { x: number; y: number; width: number; height: number }
type State = "hero" | "growing" | "grown" | "shrinking" | "leaving";

const CSS = `
.tbh-ui{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.tbh-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.tbh-hex{position:absolute;left:0;top:0;margin:0;padding:0;border:0;background:transparent;color:transparent;font-size:1px;
  border-radius:16px;pointer-events:none;outline:none;cursor:pointer}
.tbh-hex:focus-visible{outline:3px solid #fff;outline-offset:2px;box-shadow:0 0 0 7px rgba(10,40,70,.55)}
.tbh-hex[hidden]{display:none}
`;

/**
 * Landing scene: two pedestal hexes on the map's sea, "Log in" in front and "Sign up" just behind, the word mark
 * curved on the water around the front one. Hover lifts a hex, a click bounces it and emits `choose`; `growInto`
 * then raises an island around it and a few islands in the background while the camera eases back, leaving
 * `formArea()` free for a form card. Built from the map engine's own parts (renderer context, sea, tiles, houses,
 * trees, grass, weather, day cycle, mist); one renderer, freed again by `destroy()`.
 */
export async function mountHero(el: HTMLElement, opts: HeroOptions = {}): Promise<HeroHandle> {
  const reduced = opts.reducedMotion ?? (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const listeners = new Set<(e: HeroEvent) => void>();
  const emit = (e: HeroEvent) => { for (const cb of [...listeners]) cb(e); };
  const aborted = () => !!opts.signal?.aborted;
  const abortError = () => new DOMException("Hero mount aborted", "AbortError");

  const layout: HeroLayout = buildHeroLayout(opts.seed ?? 7);
  const { map, pieces, hero } = layout;
  const targets = ["login", "signup"] as const;
  const pedestal = (t: HeroTarget): Tile => hero.map.tiles[layout.hex[t]];

  /* ----- DOM ----- */

  let restorePosition: string | null = null;
  if (getComputedStyle(el).position === "static") { restorePosition = el.style.position; el.style.position = "relative"; }
  const canvas = document.createElement("canvas");
  canvas.style.cssText = `display:block;width:100%;height:100%;touch-action:none;opacity:0;transition:opacity ${reduced ? 0.25 : 0.6}s ease`;
  el.append(canvas);
  const ui = document.createElement("div");
  ui.className = "tbh-ui";
  const style = document.createElement("style");
  style.textContent = CSS;
  ui.append(style);
  if (opts.heading !== false) {
    const h1 = document.createElement("h1");
    h1.className = "tbh-sr";
    h1.textContent = opts.heading ?? WORDMARK;
    ui.append(h1);
  }
  const names: Record<HeroTarget, string> = { login: opts.labels?.login ?? "Log in", signup: opts.labels?.signup ?? "Sign up" };
  const buttons = {} as Record<HeroTarget, HTMLButtonElement>;
  for (const t of targets) {
    const b = buttons[t] = document.createElement("button");
    b.type = "button";
    b.className = "tbh-hex";
    b.textContent = names[t];
    b.hidden = true;
    ui.append(b);
  }
  el.append(ui);

  let ctx: Ctx | null = null;
  let world: World | null = null;
  let view: View | null = null;
  let grass: Grass | null = null;
  let props: HeroProps | null = null;
  let title: WaterTitle | null = null;
  const labels = {} as Record<HeroTarget, HeroLabel>;
  let destroyed = false;
  const cleanups: (() => void)[] = [];
  const pendingWaits = new Set<() => void>();

  const teardown = () => {
    destroyed = true;
    for (const r of [...pendingWaits]) r();
    pendingWaits.clear();
    for (const fn of cleanups) fn();
    cleanups.length = 0;
    for (const l of Object.values(labels)) l.dispose();
    title?.dispose();
    props?.dispose();
    grass?.dispose();
    view?.dispose();
    for (const island of world?.islands.values() ?? []) island.dispose();
    world?.land.dispose();
    world?.liftStore.dispose();
    ctx?.destroy();
    canvas.remove();
    ui.remove();
    if (restorePosition !== null) el.style.position = restorePosition;
    listeners.clear();
  };

  try {
    /* ----- build (the canvas stays transparent until every shader is compiled) ----- */
    const fontReady = loadTitleFont();
    ctx = await Ctx.create(canvas, el);
    if (aborted()) throw abortError();
    if (opts.timeOfDay !== undefined) ctx.dayCycles.pin(opts.timeOfDay);
    ctx.mist.setHexRegion(map.tiles);
    // keep the labels and the word mark out of the tilt-shift blur at the screen edges
    const dof = (ctx.rendering as any).cheapDOFPass;
    if (dof?.start) { dof.start.value = 0.36; dof.end.value = 0.62; }
    view = new View(ctx, map);
    view.enabled = false;
    view.instant = true;
    view.phi = HERO_PHI;
    ctx.lighting.refreshArea();
    ctx.lighting.update();

    sharePieceState(map, pieces);
    const steps = worldSteps(ctx, map, pieces, view);
    for (;;) {
      const r = steps.next();
      if (r.done) { world = r.value; break; }
      await frame();
      if (aborted()) throw abortError();
    }
    const w = world!;
    w.picking.enabled = false; // the hero does its own picking
    w.liftStore.instant = reduced;
    mergePieces(pieces, map);
    for (const island of w.islands.values()) {
      island.addDecor();
      await frame();
      if (aborted()) throw abortError();
    }
    grass = new Grass(ctx, { map, lift: w.liftStore, land: w.land, view });
    const effects = [new RainLines(ctx), new WindLines(ctx), new Leaves(ctx, w.land), new Lightnings(ctx)];
    void effects; // they live in the scene and are freed with it

    /* ----- lift slots ----- */
    const heroSlot = (local: number) => hero.liftBase + local;
    const slotOf = { login: heroSlot(layout.hex.login), signup: heroSlot(layout.hex.signup) };
    const growthSlots = (t: HeroTarget) => layout.growth[t].map((g) => ({ slot: heroSlot(g.tile), ring: g.ring, tile: hero.map.tiles[g.tile] }));
    const bgSlots = layout.background.map((p) => p.map.tiles.map((t) => ({ slot: p.liftBase + t.index, tile: t })));
    const allSlots = [...hero.map.tiles.map((t) => heroSlot(t.index)), ...bgSlots.flat().map((s) => s.slot)];

    // Every tile starts below the sea; the bias is the lift the scene animates (hover adds on top of it)
    const bias = new Map<number, number>();
    const setBias = (slot: number, v: number) => { bias.set(slot, v); w.liftStore.setBias(slot, 1, v); };
    w.liftStore.instant = true;
    for (const s of allSlots) setBias(s, SINK);

    /* ----- props, word mark, labels ----- */
    const theta = view.theta;
    const toward = { x: Math.sin(theta), z: Math.cos(theta) };
    const right = { x: Math.cos(theta), z: -Math.sin(theta) };
    const spots: PropSpot[] = [];
    const yawOf = (local: number) => (local % 6) * (Math.PI / 3) + 0.4; // Buildings' door yaw without roads
    const local = (t: Tile, yaw: number, lx: number, lz: number) => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      return { x: t.x + lx * c + lz * s, z: t.z - lx * s + lz * c };
    };
    const propPlan: Record<HeroTarget, [number, number, number, "pine" | "bush"][]> = {
      login: [[-1.05, -0.45, 1.05, "pine"], [-0.45, -1.15, 0.85, "pine"], [-1.2, 0.55, 0.9, "bush"]],
      signup: [[-1.0, -0.6, 1.15, "pine"], [-0.2, -1.2, 0.95, "pine"], [0.55, -1.0, 0.8, "pine"]],
    };
    for (const t of targets) {
      const tile = pedestal(t), yaw = yawOf(layout.hex[t]);
      for (const [lx, lz, scale, kind] of propPlan[t]) {
        const p = local(tile, yaw, lx, lz);
        spots.push({ x: p.x, y: tile.height, z: p.z, slot: slotOf[t], scale, yaw: lx * 7 + lz * 3, kind });
      }
    }
    props = new HeroProps(ctx, w.liftStore, spots, w.water);
    const front = pedestal("login");
    const boatHome = { x: front.x + right.x * 5.6 - toward.x * 1.4, z: front.z + right.z * 5.6 - toward.z * 1.4 };
    // where the boat waits while an island takes its place: out on the water beyond the grown coast
    const boatAway = { x: boatHome.x + right.x * 9 - toward.x * 3, z: boatHome.z + right.z * 9 - toward.z * 3 };
    props.boatAt.set(boatAway.x, 0, boatAway.z);
    props.boatHeading = Math.atan2(toward.z, -toward.x) + 0.5;

    await fontReady;
    if (aborted()) throw abortError();
    title = new WaterTitle(ctx, WORDMARK, front, theta, TITLE_INNER, TITLE_OUTER);
    for (const t of targets) {
      labels[t] = new HeroLabel(names[t]);
      ctx.scene.add(labels[t].group);
    }

    /* ----- the sea's land field per state (foam, shallows and grass follow the visible tiles) ----- */
    const land = w.land;
    const snapshot = (tiles: Tile[]) => {
      land.rebuild({ tiles, bounds: map.bounds });
      return (land.texture.image.data as Uint16Array).slice();
    };
    // Five states, so foam never outlines land that is still under water: the pedestals, each grown island alone
    // (while the background is still rising) and each grown island with the background.
    type FieldName = "hero" | HeroTarget | "loginNear" | "signupNear";
    const bgTiles = layout.background.flatMap((p) => p.map.tiles);
    const islandTiles = (t: HeroTarget) => [pedestal(t), ...growthSlots(t).map((g) => g.tile)];
    const plan: [FieldName, Tile[]][] = [
      ["hero", [pedestal("login"), pedestal("signup")]],
      ["loginNear", islandTiles("login")], ["login", [...islandTiles("login"), ...bgTiles]],
      ["signupNear", islandTiles("signup")], ["signup", [...islandTiles("signup"), ...bgTiles]],
    ];
    const fields = {} as Record<FieldName, Uint16Array>;
    for (const [name, tiles] of plan) {
      fields[name] = snapshot(tiles);
      await frame(); // each rebuild is a long task of its own
      if (aborted()) throw abortError();
    }
    const useField = (name: FieldName) => {
      if (destroyed) return;
      (land.texture.image.data as Uint16Array).set(fields[name]);
      land.texture.needsUpdate = true;
    };
    useField("hero");

    // compile every shader in parallel before the first visible frame
    const camera = ctx.camera.clone();
    camera.layers.enableAll();
    await ctx.renderer.compileAsync(ctx.scene, camera);
    if (aborted()) throw abortError();
    w.liftStore.instant = reduced;

    /* ----- per-frame helpers ----- */
    const c3 = ctx;
    const ticker = c3.ticker;
    const wait = (secs: number) => new Promise<void>((resolve) => {
      if (secs <= 0 || destroyed) { resolve(); return; }
      let t = 0;
      const done = () => { ticker.events.off("tick", step); pendingWaits.delete(done); resolve(); };
      const step = () => { t += ticker.delta; if (t >= secs) done(); };
      pendingWaits.add(done);
      ticker.events.on("tick", step, 13);
    });

    // slot animations: bias from -> to with a delay, a duration and an ease
    interface SlotAnim { from: number; to: number; delay: number; dur: number; ease: Ease; t: number }
    const slotAnims = new Map<number, SlotAnim>();
    const animate = (slot: number, to: number, delay: number, dur: number, ease: Ease) => {
      if (reduced) { slotAnims.delete(slot); setBias(slot, to); return 0; }
      slotAnims.set(slot, { from: bias.get(slot) ?? 0, to, delay, dur, ease, t: 0 });
      return delay + dur;
    };
    ticker.events.on("tick", () => {
      for (const [slot, a] of slotAnims) {
        a.t += ticker.delta;
        const k = (a.t - a.delay) / a.dur;
        if (k < 0) continue;
        if (k === 0 || a.t - ticker.delta < a.delay) a.from = bias.get(slot) ?? a.from;
        setBias(slot, k >= 1 ? a.to : lerp(a.from, a.to, a.ease(k)));
        if (k >= 1) slotAnims.delete(slot);
      }
    }, 6);

    // scalar tweens on the ticker (word mark opacity, boat travel)
    const tweens = new Map<string, { from: number; to: number; dur: number; delay: number; t: number; ease: Ease; set: (v: number) => void }>();
    const tweenTo = (name: string, from: number, to: number, dur: number, delay: number, ease: Ease, set: (v: number) => void) => {
      if (reduced) { tweens.delete(name); set(to); return; }
      tweens.set(name, { from, to, dur, delay, t: 0, ease, set });
    };
    ticker.events.on("tick", () => {
      for (const [name, tw] of tweens) {
        tw.t += ticker.delta;
        const k = (tw.t - tw.delay) / tw.dur;
        if (k < 0) continue;
        tw.set(k >= 1 ? tw.to : lerp(tw.from, tw.to, tw.ease(k)));
        if (k >= 1) tweens.delete(name);
      }
    }, 6);

    /* ----- camera ----- */
    const v = view;
    const ray = new THREE.Raycaster();
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const ndc = new THREE.Vector2();
    const tmp = new THREE.Vector3();
    const size = () => ({ w: c3.viewport.width, h: c3.viewport.height });
    let live: Pose = { fx: 0, fz: 0, zoom: 0.2, phi: HERO_PHI };
    const place = (p: Pose) => {
      v.phi = p.phi;
      v.zoom = v.zoomTarget = p.zoom;
      v.flyTo(p.fx, p.fz); // instant: copies the focus and places the camera
    };
    const groundAt = (px: number, py: number, out: THREE.Vector3) => {
      const { w: W, h: H } = size();
      ndc.set((px / W) * 2 - 1, -(py / H) * 2 + 1);
      ray.setFromCamera(ndc, c3.camera);
      return ray.ray.intersectPlane(ground, out);
    };
    const project = (p: THREE.Vector3) => {
      const { w: W, h: H } = size();
      tmp.copy(p).project(c3.camera);
      return { x: (tmp.x * 0.5 + 0.5) * W, y: (-tmp.y * 0.5 + 0.5) * H, behind: tmp.z > 1 };
    };
    /** Camera that shows `points` inside `rect` as large as possible, their middle at the rect's centre. */
    const fit = (points: THREE.Vector3[], rect: Rect, phi: number): Pose => {
      const cx = points.reduce((a, p) => a + p.x, 0) / points.length, cz = points.reduce((a, p) => a + p.z, 0) / points.length;
      const ax = rect.x + rect.width / 2, ay = rect.y + rect.height / 2;
      const solve = (zoom: number): Pose => {
        place({ fx: cx, fz: cz, zoom, phi });
        const g = groundAt(ax, ay, tmp.clone()) ?? new THREE.Vector3(cx, 0, cz);
        const pose = { fx: cx + (cx - g.x), fz: cz + (cz - g.z), zoom, phi };
        place(pose);
        return pose;
      };
      const inside = () => points.every((p) => {
        const s = project(p);
        return !s.behind && s.x >= rect.x && s.x <= rect.x + rect.width && s.y >= rect.y && s.y <= rect.y + rect.height;
      });
      let lo = 0, hi = 1;
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2;
        solve(mid);
        if (inside()) hi = mid; else lo = mid;
      }
      const pose = solve(hi);
      place(live);
      return pose;
    };
    const hexPoints = (t: Tile, top: number, out: THREE.Vector3[]) => {
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        out.push(new THREE.Vector3(t.x + Math.cos(a) * HEX_SIZE, top, t.z + Math.sin(a) * HEX_SIZE));
      }
    };

    const formArea = (): Rect => {
      const { w: W, h: H } = size();
      if (W < NARROW) {
        const y = Math.round(Math.max(H * 0.34, 150));
        return { x: 16, y, width: Math.max(0, W - 32), height: Math.max(0, H - y - 16) };
      }
      const width = Math.round(Math.min(440, W / 2 - 48));
      const height = Math.round(Math.min(H - 48, 640));
      return { x: Math.round(W / 2 + (W / 2 - width) / 2), y: Math.round((H - height) / 2), width, height };
    };
    /** Free part of the screen beside the form card, where the grown island sits. */
    const islandArea = (): Rect => {
      const { w: W, h: H } = size();
      const f = formArea();
      // a margin of sea around the island leaves room for the background islands
      if (W < NARROW) return { x: W * 0.14, y: 24, width: W * 0.72, height: Math.max(60, f.y - 48) };
      const width = Math.max(60, f.x - 56);
      return { x: 24 + width * 0.1, y: H * 0.14, width: width * 0.8, height: H * 0.72 };
    };
    let poseCache: { key: string; hero: Pose; login: Pose; signup: Pose } | null = null;
    const poses = () => {
      const { w: W, h: H } = size();
      const k = `${W}x${H}`;
      if (poseCache?.key === k) return poseCache;
      // hero: both hexes with their labels and the word mark, a little below the middle
      const pts: THREE.Vector3[] = [];
      for (const t of targets) { hexPoints(pedestal(t), pedestal(t).height + LABEL_Y + 1.2, pts); hexPoints(pedestal(t), 0, pts); }
      for (const a of [-1, -0.5, 0, 0.5, 1]) {
        const ang = Math.atan2(toward.z, toward.x) + a * 1.05;
        pts.push(new THREE.Vector3(front.x + Math.cos(ang) * TITLE_OUTER, 0, front.z + Math.sin(ang) * TITLE_OUTER));
      }
      const m = Math.min(W, H);
      const heroRect = { x: m * 0.08, y: Math.max(28, H * 0.1), width: W - m * 0.16, height: H - Math.max(28, H * 0.1) - m * 0.06 };
      const grown = (t: HeroTarget) => {
        const p: THREE.Vector3[] = [];
        for (const tile of [pedestal(t), ...growthSlots(t).map((g) => g.tile)]) hexPoints(tile, tile.height, p);
        return fit(p, islandArea(), MAP_PHI);
      };
      poseCache = { key: k, hero: fit(pts, heroRect, HERO_PHI), login: grown("login"), signup: grown("signup") };
      return poseCache;
    };

    // camera flight: from the pose at its start to a target pose that is re-read every frame (it follows resizes)
    let flight: { from: Pose; to: () => Pose; t: number; dur: number } | null = null;
    let rest: () => Pose = () => poses().hero;
    const fly = (to: () => Pose, dur: number) => {
      rest = to;
      if (reduced || dur <= 0) { flight = null; live = to(); place(live); return; }
      flight = { from: { ...live }, to, t: 0, dur };
    };
    ticker.events.on("tick", () => {
      if (flight) {
        flight.t += ticker.delta;
        const k = Math.min(1, flight.t / flight.dur), e = easeInOut(k), to = flight.to();
        live = { fx: lerp(flight.from.fx, to.fx, e), fz: lerp(flight.from.fz, to.fz, e), zoom: lerp(flight.from.zoom, to.zoom, e), phi: lerp(flight.from.phi, to.phi, e) };
        if (k >= 1) flight = null;
      } else {
        live = rest();
      }
      place(live);
    }, 6);
    c3.viewport.events.on("change", () => { poseCache = null; });

    /* ----- labels and DOM buttons follow the hexes ----- */
    const camRight = new THREE.Vector3(), camUp = new THREE.Vector3();
    const labelRect: Record<HeroTarget, Rect> = { login: { x: 0, y: 0, width: 0, height: 0 }, signup: { x: 0, y: 0, width: 0, height: 0 } };
    const hexRect: Record<HeroTarget, Rect> = { login: { x: 0, y: 0, width: 0, height: 0 }, signup: { x: 0, y: 0, width: 0, height: 0 } };
    const corners: THREE.Vector3[] = [];
    ticker.events.on("tick", () => {
      const { h: H } = size();
      c3.camera.matrixWorld.extractBasis(camRight, camUp, tmp);
      // world units per CSS pixel at the label's distance keep the banner the same size on screen
      for (const t of targets) {
        const tile = pedestal(t), lab = labels[t];
        lab.update(ticker.delta);
        const lift = w.liftStore.value(slotOf[t]);
        const anchor = new THREE.Vector3(tile.x, tile.height + lift + LABEL_Y, tile.z);
        const dist = anchor.distanceTo(c3.camera.position);
        const perPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(c3.camera.fov / 2))) / H;
        const s = (LABEL_PX * perPx) / 0.75;
        lab.group.scale.setScalar(s);
        lab.group.quaternion.copy(c3.camera.quaternion);
        lab.group.position.copy(anchor).addScaledVector(camRight, -((lab.width - 0.71) / 2) * s).addScaledVector(camUp, 0.71 * s);
        // screen boxes for the hit test and the focusable buttons
        const lc = project(lab.group.position);
        const lw = (lab.width + 0.71) * s / perPx, lh = 1.42 * s / perPx;
        labelRect[t] = { x: lc.x - 0.71 * s / perPx, y: lc.y - lh / 2, width: lw, height: lh };
        corners.length = 0;
        hexPoints(tile, tile.height + lift, corners);
        hexPoints(tile, -0.3, corners);
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const p of corners) { const q = project(p); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
        hexRect[t] = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
        const r = labelRect[t], hr = hexRect[t];
        const bx = Math.min(r.x, hr.x), by = Math.min(r.y, hr.y);
        const b = buttons[t];
        b.style.transform = `translate(${Math.round(bx)}px, ${Math.round(by)}px)`;
        b.style.width = `${Math.round(Math.max(r.x + r.width, hr.x + hr.width) - bx)}px`;
        b.style.height = `${Math.round(Math.max(r.y + r.height, hr.y + hr.height) - by)}px`;
      }
    }, 15);

    /* ----- interaction ----- */
    let state: State = "hero";
    let grownTarget: HeroTarget | null = null;
    let hovered: HeroTarget | null = null;
    let focused: HeroTarget | null = null;
    /** The labels are out (after the intro and after shrinking back). */
    let heroShown = false;
    let cooldown = 0;
    ticker.events.on("tick", () => { cooldown = Math.max(0, cooldown - ticker.delta); }, 5);

    const refreshRaised = () => {
      const on = state === "hero" ? hovered ?? focused : null;
      for (const t of targets) {
        w.liftStore.set(slotOf[t], on === t);
        if (state === "hero" && heroShown) labels[t].setPhase(on === t ? "open" : "concealed", reduced);
      }
      canvas.style.cursor = state === "hero" && hovered ? "pointer" : "default";
    };
    const pick = (clientX: number, clientY: number): HeroTarget | null => {
      // not while the pedestals and labels are still popping out or flying back: nothing is drawn where it will end up
      if (state !== "hero" || !heroShown) return null;
      const box = canvas.getBoundingClientRect();
      const px = clientX - box.left, py = clientY - box.top;
      // The labels are drawn on top of everything, so they win over the hexes beneath them (a banner can reach over the
      // other hex). The box is the drawn diamond plus banner; the nearest centre wins if two boxes overlap.
      let best: HeroTarget | null = null, bestDistance = Infinity;
      for (const t of targets) {
        const r = labelRect[t];
        if (px < r.x || px > r.x + r.width || py < r.y || py > r.y + r.height) continue;
        const distance = Math.hypot(px - (r.x + r.height / 2), py - (r.y + r.height / 2));
        if (distance < bestDistance) { best = t; bestDistance = distance; }
      }
      if (best) return best;
      // the hexes (with the house on top), walking down from above like the map's picking
      for (let y = MAX_STEP * STEP_HEIGHT + 3.5; y >= -0.3; y -= STEP_HEIGHT * 0.5) {
        const p = v.worldAt(clientX, clientY, y, tmp);
        if (!p) break;
        const h = key(fromPixel(p.x, p.z, HEX_SIZE));
        for (const t of targets) {
          const tile = pedestal(t);
          if (h === key(tile.hex) && tile.height + w.liftStore.value(slotOf[t]) + 1.8 >= y) return t;
        }
      }
      return null;
    };
    const choose = (t: HeroTarget) => {
      if (state !== "hero" || cooldown > 0 || destroyed) return;
      cooldown = 0.7;
      w.liftStore.kick(slotOf[t], 7.5);
      labels[t].pulse();
      void wait(reduced ? 0 : 0.3).then(() => { if (!destroyed) emit({ type: "choose", target: t }); });
    };

    // The pick always uses the coordinates of the event itself (pointerdown, pointerup, click), never the last hover state, so a
    // tap or a click with no earlier pointermove (touch never hovers) works. While the scene is not settled (`pick` returns
    // null) nothing is hit; there is no extra delay once it has settled.
    let down: { x: number; y: number; target: HeroTarget | null; at: number } | null = null;
    let lastUpAt = -Infinity;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const t = pick(e.clientX, e.clientY);
      if (t !== hovered) { hovered = t; refreshRaised(); }
    };
    const onLeave = (e: PointerEvent) => { if (e.pointerType === "mouse" && hovered) { hovered = null; refreshRaised(); } };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const target = pick(e.clientX, e.clientY);
      down = { x: e.clientX, y: e.clientY, target, at: performance.now() };
      // A finger never hovers: lift the hex under it while it is pressed, like a hover would.
      if (e.pointerType !== "mouse" && target !== hovered) { hovered = target; refreshRaised(); }
    };
    const release = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && hovered) { hovered = null; refreshRaised(); }
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      release(e);
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return;
      const t = pick(e.clientX, e.clientY);
      // The press may have landed while the labels were still unfolding (no target then): the release decides.
      if (t && (t === d.target || !d.target)) { lastUpAt = performance.now(); choose(t); }
    };
    const onCancel = (e: PointerEvent) => { down = null; release(e); };
    // Safety net for environments that deliver a click without usable pointer events (automation, assistive input).
    const onClick = (e: MouseEvent) => {
      if (performance.now() - lastUpAt < 800 || (e.detail === 0 && e.clientX === 0 && e.clientY === 0)) return;
      const t = pick(e.clientX, e.clientY);
      if (t) choose(t);
    };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onCancel);
    canvas.addEventListener("click", onClick);
    cleanups.push(() => {
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("click", onClick);
    });
    for (const t of targets) {
      const b = buttons[t];
      b.addEventListener("click", () => choose(t));
      b.addEventListener("focus", () => { focused = t; refreshRaised(); });
      b.addEventListener("blur", () => { if (focused === t) { focused = null; refreshRaised(); } });
    }
    const showButtons = (on: boolean) => { for (const t of targets) buttons[t].hidden = !on; };

    /* ----- states ----- */
    const showHero = async (delay: number) => {
      // the two pedestals pop out of the sea, the word mark surfaces, the labels unfold
      let end = 0;
      targets.forEach((t, i) => { end = Math.max(end, animate(slotOf[t], 0, delay + i * 0.16, 0.85, backOut(1.9))); });
      tweenTo("title", title!.opacity.value, 1, 1.1, delay + 0.35, easeOut, (x) => { title!.opacity.value = x; });
      tweenTo("boat", 0, 1, 1.2, delay, easeOut, (x) => {
        props!.boatAt.set(lerp(boatAway.x, boatHome.x, x), 0, lerp(boatAway.z, boatHome.z, x));
      });
      await wait(reduced ? 0 : delay + 0.55);
      if (destroyed) return;
      heroShown = true;
      refreshRaised();
      for (const t of targets) labels[t].setPhase(hovered === t || focused === t ? "open" : "concealed", reduced);
      showButtons(true);
      await wait(Math.max(0, end - delay - 0.55));
    };

    /** Bumped by every transition; delayed steps of an older one check it and stand down. */
    let token = 0;
    const fade = async (to: number) => {
      canvas.style.opacity = String(to);
      await new Promise((r) => setTimeout(r, 260));
    };

    const grow = async (target: HeroTarget) => {
      const other: HeroTarget = target === "login" ? "signup" : "login";
      const run = ++token;
      state = "growing";
      grownTarget = target;
      hovered = null;
      showButtons(false);
      refreshRaised();
      for (const t of targets) labels[t].setPhase("hidden", reduced);
      heroShown = false;
      if (reduced) await fade(0);
      if (destroyed) return;

      tweenTo("title", title!.opacity.value, 0, 0.45, 0, easeOut, (x) => { title!.opacity.value = x; });
      tweenTo("boat", 0, 1, 1.8, 0.1, easeInOut, (x) => {
        props!.boatAt.set(lerp(boatHome.x, boatAway.x, x), 0, lerp(boatHome.z, boatAway.z, x));
      });
      let end = animate(slotOf[other], SINK, 0, 0.6, backIn(1.7));
      w.liftStore.kick(slotOf[target], 4);
      fly(() => poses()[target], 2.1);
      const rand = rng(target === "login" ? 11 : 23);
      for (const g of growthSlots(target)) end = Math.max(end, animate(g.slot, 0, 0.2 + g.ring * 0.1 + rand() * 0.06, 0.8, backOut(1.5)));
      // the background islands surface one after the other, each tile a little after its neighbour
      bgSlots.forEach((island, i) => {
        const cx = island.reduce((a, s) => a + s.tile.x, 0) / island.length, cz = island.reduce((a, s) => a + s.tile.z, 0) / island.length;
        for (const s of island) {
          const d = Math.hypot(s.tile.x - cx, s.tile.z - cz);
          end = Math.max(end, animate(s.slot, 0, 1.0 + i * 0.12 + d * 0.012 + rand() * 0.12, 1.1, backOut(1.1)));
        }
      });
      // the sea learns about new land once it has surfaced: first the island, then the background
      const near = target === "login" ? "loginNear" : "signupNear";
      if (reduced) useField(target);
      else {
        void wait(0.85).then(() => { if (token === run) useField(near); });
        void wait(1.6).then(() => { if (token === run) useField(target); });
      }
      if (reduced) await fade(1);
      await wait(reduced ? 0 : Math.max(end, 2.1));
      if (destroyed) return;
      state = "grown";
      emit({ type: "grown", target });
    };

    const shrink = async () => {
      const target = grownTarget;
      if (!target) return;
      const other: HeroTarget = target === "login" ? "signup" : "login";
      const run = ++token;
      state = "shrinking";
      if (reduced) await fade(0);
      if (destroyed) return;
      const rand = rng(31);
      let end = 0;
      bgSlots.forEach((island) => { for (const s of island) end = Math.max(end, animate(s.slot, SINK, rand() * 0.25, 0.6, backIn(1.7))); });
      for (const g of growthSlots(target)) end = Math.max(end, animate(g.slot, SINK, 0.15 + (3 - g.ring) * 0.1 + rand() * 0.08, 0.55, backIn(1.7)));
      fly(() => poses().hero, 1.9);
      if (reduced) useField("hero");
      else {
        void wait(0.8).then(() => { if (token === run) useField(target === "login" ? "loginNear" : "signupNear"); });
        void wait(1.0).then(() => { if (token === run) useField("hero"); });
      }
      tweenTo("boat", 1, 0, 1.6, 0.4, easeInOut, (x) => {
        props!.boatAt.set(lerp(boatHome.x, boatAway.x, x), 0, lerp(boatHome.z, boatAway.z, x));
      });
      end = Math.max(end, animate(slotOf[other], 0, 0.7, 0.85, backOut(1.9)));
      tweenTo("title", 0, 1, 0.9, 1.0, easeOut, (x) => { title!.opacity.value = x; });
      if (reduced) await fade(1);
      await wait(reduced ? 0 : 0.9);
      if (destroyed) return;
      grownTarget = null;
      state = "hero";
      heroShown = true;
      refreshRaised();
      showButtons(true);
      await wait(Math.max(0, end - 0.9));
    };

    const leave = async () => {
      state = "leaving";
      ++token;
      hovered = null;
      focused = null;
      showButtons(false);
      refreshRaised();
      for (const t of targets) labels[t].setPhase("hidden", reduced);
      if (reduced) { await fade(0); return; }
      const choreo = new Choreo(ticker, w.liftStore);
      cleanups.push(() => choreo.dispose());
      const rand = rng(41);
      const fx = live.fx, fz = live.fz;
      const tiles = [
        ...hero.map.tiles.map((t) => ({ slot: heroSlot(t.index), x: t.x, z: t.z })),
        ...bgSlots.flat().map((s) => ({ slot: s.slot, x: s.tile.x, z: s.tile.z })),
      ];
      let far = 1;
      for (const t of tiles) far = Math.max(far, Math.hypot(t.x - fx, t.z - fz));
      const items: Parameters<Choreo["run"]>[0] = [];
      for (const t of tiles) {
        const delay = (Math.hypot(t.x - fx, t.z - fz) / far) * 0.55 + rand() * 0.1;
        items.push({ slot: t.slot, channel: "grow", to: 0, delay, dur: 0.45, ease: power2In });
        items.push({ slot: t.slot, channel: "offset", to: SINK, delay: delay + 0.12, dur: 0.75, ease: backIn(1.7) });
      }
      tweenTo("title", title!.opacity.value, 0, 0.5, 0, easeOut, (x) => { title!.opacity.value = x; });
      const boatFrom = props!.boatAt.clone();
      tweenTo("boat", 0, 1, 1.4, 0, easeInOut, (x) => {
        props!.boatAt.set(lerp(boatFrom.x, boatAway.x + right.x * 6, x), 0, lerp(boatFrom.z, boatAway.z + right.z * 6, x));
      });
      // the sea forgets the coast once the land is under
      void wait(0.75).then(() => {
        if (destroyed) return;
        (land.texture.image.data as Uint16Array).fill(0);
        land.texture.needsUpdate = true;
      });
      await choreo.run(items);
    };

    // transitions run one after the other
    let queue: Promise<void> = Promise.resolve();
    const enqueue = (job: () => Promise<void>) => {
      const run = queue.then(() => (destroyed ? undefined : job()));
      queue = run.catch(() => undefined);
      return run;
    };

    /* ----- first frame ----- */
    place(live = poses().hero);
    fly(() => poses().hero, 0);
    await frame();
    if (aborted()) throw abortError();
    canvas.style.opacity = "1";
    void showHero(reduced ? 0 : 0.35);

    const handle: HeroHandle = {
      on(cb) {
        listeners.add(cb);
        return () => { listeners.delete(cb); };
      },
      growInto(target) {
        return enqueue(async () => {
          if (state === "grown" && grownTarget === target) return;
          if (grownTarget && grownTarget !== target) await shrink();
          if (!destroyed) await grow(target);
        });
      },
      shrinkBack() {
        return enqueue(async () => { if (grownTarget) await shrink(); });
      },
      sinkAway() {
        return enqueue(leave);
      },
      formArea: () => ({ ...formArea() }),
      destroy() {
        if (destroyed) return;
        teardown();
      },
    };
    // listeners are attached after the promise resolves, so "ready" waits for the next task
    setTimeout(() => { if (!destroyed) emit({ type: "ready" }); }, 0);
    return handle;
  } catch (e) {
    teardown();
    throw e;
  }
}
