import * as THREE from "three/webgpu";
import { Ctx } from "./context";
import { IslandContent, worldSteps, type World } from "./world/World";
import { mergePieces, sharePieceState, type IslandPiece, type Layout } from "./data/generateMap";
import type { MapData, ProgressByLevel } from "./data/types";
import { loadMarkerFont } from "./ui/LevelMarkers";
import { View } from "./view/View";
import { Intro } from "./world/Intro";
import { Ui } from "./ui/Ui";
import { Pins } from "./ui/Pins";
import { Ships } from "./world/Ships";
import { AudioSystem } from "./audio/Audio";
import { Grass } from "./world/Grass";
import { RainLines } from "./world/RainLines";
import { WindLines } from "./world/WindLines";
import { Leaves } from "./world/Leaves";
import { Lightnings } from "./world/Lightnings";
import { Choreo, SINK, backIn, backOut, elasticOut, power1InOut, power2In, tickerWait } from "./world/Choreo";
import { tween } from "./core/tween";
import type { MistZone } from "./core/Mist";
import { DIRS, key } from "../core/hex";
import { rng } from "../core/rng";

export interface EngineOptions {
  /** Ambient sound, music and interface sounds (start on the first gesture). */
  audio: boolean;
  /** Enter opens the hovered level and Escape closes the level card (listeners on the window). */
  keyboard: boolean;
  /** Zoom buttons in the corner. */
  controls: boolean;
  /** Level card on tap, with the button that opens the level. */
  levelCard: boolean;
  /** No camera easing, springs or reveal animation. */
  reducedMotion: boolean;
  /** First appearance: the loading ring and circular reveal ("reveal"), or the islands rising from the sea ("rise"). */
  entrance?: "reveal" | "rise";
}

/** How far the islands dip while a page covers the map (world units), and for how long. */
const DIP_DEPTH = -1.6;
const DIP_DUR = 0.5;
/** Mist over a topic that leaves the fog thins out over this long (seconds), redrawn this often. */
const MIST_CLEAR = 1.1;
const MIST_STEP = 0.1;

const abortError = () => new DOMException("Map mount aborted", "AbortError");

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Where new island meshes are drawn while their shaders are prepared (far outside the camera's range). */
const WARM_Y = -5000;
const WARM_PER_FRAME = 2;

function unionBounds(pieces: IslandPiece[]): MapData["bounds"] {
  if (!pieces.length) return { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };
  const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const p of pieces) {
    b.minX = Math.min(b.minX, p.map.bounds.minX); b.maxX = Math.max(b.maxX, p.map.bounds.maxX);
    b.minZ = Math.min(b.minZ, p.map.bounds.minZ); b.maxZ = Math.max(b.maxZ, p.map.bounds.maxZ);
  }
  return b;
}

/**
 * New meshes go to layer 1, which the camera does not see, until their shaders are compiled together in one
 * parallel `compileAsync` (the browser links programs on several threads) instead of one by one, synchronously,
 * inside whichever frame first draws them.
 */
function hideNewMeshes(ctx: Ctx, keep: THREE.Object3D | null, hidden: THREE.Object3D[]) {
  ctx.scene.traverse((o) => {
    if (o === keep || !(o as THREE.Mesh).isMesh || o.layers.mask !== 1) return;
    o.layers.set(1);
    hidden.push(o);
  });
}

/**
 * The map scene on one canvas: renderer, world, overlay. `create` builds it inside a host element, `restructure`
 * swaps single islands, `destroy` frees everything. It knows nothing about the app's data model (see mount.ts).
 */
export class Engine {
  ctx!: Ctx;
  world!: World;
  view!: View;
  ui!: Ui;
  pins!: Pins;
  grass!: Grass;
  ships: Ships | null = null;
  /** Called when a community dashboard's ship is tapped or activated (set by the mount layer). */
  onShipSelect: (shipId: string, dashboardId: string) => void = () => {};
  audio: AudioSystem | null = null;
  /** Weather and season effects, kept for debugging. */
  effects: Record<string, unknown> = {};
  /** Resolves when the reveal animation has finished. */
  revealed: Promise<void> = Promise.resolve();
  /** Tile sinking, rising and growing (scene transitions). */
  choreo!: Choreo;
  /** The islands are dipped under a page (see `dip`). */
  private dipped: { zoom: number } | null = null;
  /** Zoom the camera is easing back to after a dip (so a quick second dip remembers the real one). */
  private undipZoom: number | null = null;
  private undipRun = 0;
  /** Mist zones that are thinning out after their topic left the fog. */
  private clearing: { zone: MistZone; t: number }[] = [];
  private clearingTimer = 0;
  /** Pending waits and frame callbacks, ended by `destroy`. */
  private live = new Set<() => void>();
  /** Bumped whenever the land field is rasterised again, so an older coast snapshot is not put back. */
  private landVersion = 0;
  destroyed = false;
  private canvas!: HTMLCanvasElement;
  private restorePosition: string | null = null;
  private cleanups: (() => void)[] = [];
  /** The shader compile of the build while it runs (see `destroy`). */
  private compiling: Promise<unknown> | null = null;

  private constructor(readonly host: HTMLElement, readonly map: MapData, public pieces: IslandPiece[], readonly options: EngineOptions) {}

  /**
   * Build the engine inside `host`. Aborting `signal` while it builds destroys everything built so far and rejects
   * with an AbortError; a build that fails otherwise is destroyed too before the error is rethrown.
   */
  static async create(host: HTMLElement, map: MapData, pieces: IslandPiece[], options: EngineOptions, signal?: AbortSignal): Promise<Engine> {
    if (signal?.aborted) throw abortError();
    const engine = new Engine(host, map, pieces, options);
    const onAbort = () => engine.destroy();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      await engine.build();
      if (engine.destroyed) throw abortError();
      return engine;
    } catch (e) {
      const aborted = engine.destroyed;
      engine.destroy();
      throw aborted ? abortError() : e;
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }

  /** Throws when the engine was destroyed during an await of the build. */
  private alive() {
    if (this.destroyed) throw abortError();
  }

  private async build() {
    const { host, map, pieces, options } = this;
    (THREE.Node as any).captureStackTrace = true;
    if (getComputedStyle(host).position === "static") {
      this.restorePosition = host.style.position;
      host.style.position = "relative";
    }
    const canvas = this.canvas = document.createElement("canvas");
    canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
    host.append(canvas);
    const ctx = await Ctx.create(canvas, host);
    // destroyed while the renderer started: nothing else holds this context yet
    if (this.destroyed) { ctx.destroy(); throw abortError(); }
    this.ctx = ctx;

    // Show the loading ring first: it needs only the camera, which the view places.
    this.setMist();
    const view = this.view = new View(ctx, map);
    view.instant = options.reducedMotion;
    ctx.lighting.refreshArea();
    ctx.lighting.update();
    const intro = new Intro(ctx);
    await frame();
    this.alive();

    sharePieceState(map, pieces); // buildings read progress and unlocks while they are built
    const hidden: THREE.Object3D[] = [];
    const hide = () => hideNewMeshes(ctx, intro.ringObject, hidden);
    const steps = worldSteps(ctx, map, pieces, view);
    let world: World;
    for (;;) {
      const r = steps.next();
      if (r.done) { world = r.value; break; }
      hide();
      intro.set(r.value * 0.5);
      await frame();
      this.alive();
    }
    this.world = world;
    world.liftStore.instant = options.reducedMotion;
    this.choreo = new Choreo(ctx.ticker, world.liftStore);
    this.choreo.instant = options.reducedMotion;
    ctx.ticker.events.on("tick", this.stepMist, 13);
    mergePieces(pieces, map); // tiles learn their lift slot

    // decor is the slow part: one island per frame
    let n = 0;
    for (const island of world.islands.values()) {
      island.addDecor();
      hide();
      intro.set(0.5 + (0.15 * ++n) / world.islands.size);
      await frame();
      this.alive();
    }
    this.grass = new Grass(ctx, { map, lift: world.liftStore, land: world.land, view });
    await loadMarkerFont();
    this.alive();
    const ui = this.ui = new Ui(ctx, world, { host, keyboard: options.keyboard, controls: options.controls, mute: options.audio, card: options.levelCard });
    this.pins = new Pins(ctx, world);
    this.pins.instant = options.reducedMotion;
    world.picking.pins = this.pins;
    hide();
    intro.set(0.7);
    await frame();
    this.alive();
    if (map.ships.length) {
      const ships = this.ships = new Ships(ctx, world);
      world.picking.ships = ships;
      const select = (i: number) => { const c = ships.shipNote(i)?.community; if (c) this.onShipSelect(ships.shipNote(i)!.id, c.dashboardId); };
      world.picking.events.on("shipTap", (i: number) => {
        const note = ships.shipNote(i);
        if (note?.community) { ui.hideNote(); select(i); }
        else if (note) ui.showNote(note, () => ships.positionOf(i));
      });
      if (map.ships.some((n) => n.community)) {
        const tags = ui.addShipTags(ships, select);
        world.picking.events.on("shipHover", (i: number) => tags.setHot(i));
      }
    }
    this.effects = {
      rainLines: new RainLines(ctx), windLines: new WindLines(ctx), leaves: new Leaves(ctx, world.land), lightnings: new Lightnings(ctx),
    };
    if (options.audio) {
      const audio = this.audio = new AudioSystem(ctx);
      ui.onMuteToggle = () => { audio.toggleMuted(); return audio.muted; };
      ui.onSound = (kind) => audio.playUi(kind);
    }
    hide();
    intro.set(0.85);
    await frame();
    this.alive();

    // Rising entrance: every tile starts under the sea with nothing grown, and the sea shows no coast yet
    const rise = options.entrance === "rise" && !options.reducedMotion;
    let coast: Uint16Array | null = null;
    if (rise) {
      const slots = this.allSlots();
      this.choreo.setNow(slots, "offset", SINK);
      this.choreo.setNow(slots, "grow", 0);
      coast = this.clearCoast();
    }

    // Compile every shader in parallel (with a camera that sees the hidden layer), then show the scene
    await this.compile();
    this.alive();
    for (const o of hidden) o.layers.set(0);
    // Shadows only pay off up close; far out the fog and the small size hide them
    ctx.ticker.events.on("tick", () => { ctx.lighting.light.castShadow = view.zoom < 0.95; }, 14);

    if (options.reducedMotion) {
      intro.skip();
      ui.show();
    } else if (rise) {
      this.revealed = this.rise(intro, coast!);
    } else {
      this.revealed = intro.reveal(view);
      const t = window.setTimeout(() => { if (!this.destroyed) ui.show(); }, 1800);
      this.cleanups.push(() => clearTimeout(t));
    }
  }

  /** Lift slots of every tile of every island. */
  private allSlots(pieces: IslandPiece[] = this.pieces): number[] {
    const out: number[] = [];
    for (const p of pieces) if (p.liftBase >= 0) for (let i = 0; i < p.map.tiles.length; i++) out.push(p.liftBase + i);
    return out;
  }

  /** Empty the coast (foam, shallows) from the sea; returns the field to put back with `restoreCoast`. */
  private clearCoast(): Uint16Array {
    const data = this.world.land.texture.image.data as Uint16Array;
    const saved = data.slice();
    data.fill(0);
    this.world.land.texture.needsUpdate = true;
    return saved;
  }

  private restoreCoast(saved: Uint16Array) {
    const data = this.world.land.texture.image.data as Uint16Array;
    if (data.length !== saved.length) return;
    data.set(saved);
    this.world.land.texture.needsUpdate = true;
  }

  /** Wait `secs` of scene time; resolves at once when the engine is destroyed meanwhile. */
  private wait(secs: number) {
    const w = tickerWait(this.ctx.ticker, secs);
    this.live.add(w.cancel);
    return w.done.then(() => { this.live.delete(w.cancel); });
  }

  /**
   * Rising entrance (after the landing scene): the loading ring closes, the islands surface tile by tile from the
   * middle of the view outwards, then trees, houses and grass grow in with a small overshoot while the camera eases
   * in (timings after Bruno Simon's folio-2025 reveal: back.out surfacing, power1.inOut camera).
   */
  private async rise(intro: Intro, coast: Uint16Array) {
    const { ctx, view, choreo } = this;
    intro.close();
    const focus = ctx.focus;
    const rand = rng(17);
    let far = 1;
    for (const p of this.pieces) for (const t of p.map.tiles) far = Math.max(far, Math.hypot(t.x - focus.x, t.z - focus.z));
    const items: Parameters<Choreo["run"]>[0] = [];
    const delays: number[] = [];
    for (const p of this.pieces) {
      if (p.liftBase < 0) continue;
      for (const t of p.map.tiles) {
        const d = Math.hypot(t.x - focus.x, t.z - focus.z) / far;
        const delay = 0.25 + d * 1.5 + rand() * 0.15;
        delays.push(delay);
        items.push({ slot: p.liftBase + t.index, channel: "offset", to: 0, delay, dur: 1.1, ease: backOut(1.2) });
        items.push({ slot: p.liftBase + t.index, channel: "grow", to: 1, delay: delay + 0.55 + rand() * 0.2, dur: 0.9, ease: backOut(2) });
      }
    }
    const done = choreo.run(items);
    // the camera settles from a little further out
    const end = view.zoomTarget;
    view.zoom = view.zoomTarget = Math.min(1, end + 0.12);
    tween(ctx.ticker, view, "zoomTarget", end, 2.2, power1InOut);
    // the coast appears once about half the land has broken the surface
    delays.sort((a, b) => a - b);
    const version = this.landVersion;
    void this.wait((delays[delays.length >> 1] ?? 0) + 0.6).then(() => { if (!this.destroyed && version === this.landVersion) this.restoreCoast(coast); });
    void this.wait(1.6).then(() => { if (!this.destroyed) this.ui.show(); });
    await done;
  }

  /**
   * Dip every island a little under the sea while a page covers the map (true), or bring them back (false), with a
   * small camera drift. Repeated calls take over from wherever the last one is. Resolves when the motion ends.
   */
  dip(down: boolean): Promise<void> {
    // reduced motion: the page simply covers the map
    if (this.destroyed || !this.world || this.options.reducedMotion) return Promise.resolve();
    const { view, ctx } = this;
    if (down && !this.dipped) this.dipped = { zoom: this.undipZoom ?? view.zoomTarget };
    const back = this.dipped;
    if (!down) this.dipped = null;
    if (!down && !back) return Promise.resolve();
    if (!down && back) {
      this.undipZoom = back.zoom;
      const run = ++this.undipRun;
      void this.wait(DIP_DUR + 0.15).then(() => { if (run === this.undipRun && !this.dipped) this.undipZoom = null; });
    }
    const focus = ctx.focus;
    const items: Parameters<Choreo["run"]>[0] = [];
    for (const p of this.pieces) {
      if (p.liftBase < 0) continue;
      for (const t of p.map.tiles) {
        // a ripple from the middle of the view: near tiles go first
        const delay = Math.min(0.12, Math.hypot(t.x - focus.x, t.z - focus.z) * 0.002);
        items.push({ slot: p.liftBase + t.index, channel: "offset", to: down ? DIP_DEPTH : 0, delay, dur: DIP_DUR, ease: down ? power2In : backOut(1.4) });
      }
    }
    if (back) tween(ctx.ticker, view, "zoomTarget", down ? Math.min(1, back.zoom + 0.06) : back.zoom, DIP_DUR + 0.1, power1InOut);
    return this.choreo.run(items);
  }

  /**
   * A level's content was generated: its building ducks into the ground and pops out again with an elastic
   * overshoot, the tile bounces, and the trees, bushes and grass on the tiles around it shrink away and grow back in
   * a ripple (Bruno Simon's folio-2025 InteractivePoints pulse and ProjectsArea back.out(2) grow). Resolves when done.
   */
  async celebrate(levelId: string): Promise<void> {
    if (this.destroyed || !this.world || this.options.reducedMotion) return;
    const { map, choreo } = this;
    const store = this.world.liftStore;
    const centre = map.tiles[map.levelTile.get(levelId) ?? -1];
    if (!centre || centre.liftIndex === undefined) return;
    const rand = rng(Math.floor(centre.x * 13 + centre.z * 7));
    // rings of neighbours, by hex distance
    const rings: number[][] = [[centre.liftIndex]];
    const seen = new Set([centre.index]);
    let edge = [centre];
    for (let r = 1; r <= 2; r++) {
      const next: typeof edge = [];
      for (const t of edge) for (const d of DIRS) {
        const ni = map.byKey.get(key({ q: t.hex.q + d.q, r: t.hex.r + d.r }));
        if (ni === undefined || seen.has(ni)) continue;
        seen.add(ni);
        const n = map.tiles[ni];
        if (n.liftIndex !== undefined) next.push(n);
      }
      rings.push(next.map((t) => t.liftIndex!));
      edge = next;
    }
    const slot = centre.liftIndex;
    // duck away
    const duck: Parameters<Choreo["run"]>[0] = [{ slot, channel: "grow", to: 0.15, dur: 0.22, ease: backIn(1.5) }];
    rings.forEach((ring, r) => { if (r) for (const s of ring) duck.push({ slot: s, channel: "grow", to: 0, delay: r * 0.04, dur: 0.25, ease: power2In }); });
    await choreo.run(duck);
    if (this.destroyed) return;
    // pop out, then the ripple
    store.kick(slot, 6);
    const grow: Parameters<Choreo["run"]>[0] = [{ slot, channel: "grow", to: 1, dur: 1.5, ease: elasticOut(1.3, 0.45) }];
    rings.forEach((ring, r) => {
      if (!r) return;
      for (const s of ring) grow.push({ slot: s, channel: "grow", to: 1, delay: 0.1 + r * 0.13 + rand() * 0.12, dur: 0.9, ease: backOut(2) });
      void this.wait(0.06 + r * 0.1).then(() => { if (!this.destroyed) for (const s of ring) store.kick(s, 3.2 / r); });
    });
    await choreo.run(grow);
  }

  /** The mist over these zones thins out and drifts apart instead of vanishing at once. */
  clearMist(zones: MistZone[]) {
    if (this.destroyed || this.options.reducedMotion || !zones.length) return;
    for (const zone of zones) this.clearing.push({ zone, t: 0 });
    this.clearingTimer = 0;
  }

  /** Redraw the thinning mist a few times a second (each redraw is a few milliseconds of CPU work). */
  private stepMist = () => {
    if (!this.clearing.length) return;
    const dt = this.ctx.ticker.delta;
    for (const c of this.clearing) c.t += dt;
    this.clearing = this.clearing.filter((c) => c.t < MIST_CLEAR);
    this.clearingTimer -= dt;
    if (this.clearingTimer <= 0 || !this.clearing.length) {
      this.clearingTimer = MIST_STEP;
      this.setMist();
    }
  };

  /** Run `cb` every frame with the frame time in seconds; returns the unsubscribe function. */
  onFrame(cb: (dt: number) => void): () => void {
    if (this.destroyed) return () => {};
    const fn = () => cb(this.ctx.ticker.delta);
    this.ctx.ticker.events.on("tick", fn, 16);
    const off = () => { this.ctx.ticker.events.off("tick", fn); this.live.delete(off); };
    this.live.add(off);
    return off;
  }

  private async compile() {
    const camera = this.ctx.camera.clone();
    camera.layers.enableAll();
    // Hidden objects (level badges, labels, rings until the interface shows) are compiled too, on the hidden
    // layer, so showing them later does not stall a frame
    const shown: [THREE.Object3D, number][] = [];
    const walk = (o: THREE.Object3D, hidden: boolean) => {
      const h = hidden || !o.visible;
      if (h) {
        shown.push([o, o.layers.mask]);
        o.layers.set(1);
        if (!o.visible) { o.visible = true; o.userData.__compileHidden = true; }
      }
      for (const c of o.children) walk(c, h);
    };
    for (const c of this.ctx.scene.children) walk(c, false);
    try {
      await (this.compiling = this.ctx.renderer.compileAsync(this.ctx.scene, camera));
    } finally {
      this.compiling = null;
      for (const [o, mask] of shown) {
        o.layers.mask = mask;
        if (o.userData.__compileHidden) { o.visible = false; delete o.userData.__compileHidden; }
      }
    }
  }

  private setMist() {
    const { map } = this;
    const clearing = this.clearing.map(({ zone, t }) => {
      const k = Math.min(1, t / MIST_CLEAR);
      const e = 1 - Math.pow(1 - k, 3);
      return { ...zone, peak: (zone.peak ?? 1) * (1 - e), radius: zone.radius * (1 + 0.35 * e) };
    });
    this.ctx.mist.setHexRegion(map.tiles.length ? map.tiles : [{ x: 0, z: 0 }], clearing.length ? [...map.fogZones, ...clearing] : map.fogZones);
  }

  /** Run `fn` when the engine is destroyed (for DOM a caller added around it). */
  onDestroy(fn: () => void) {
    this.cleanups.push(fn);
  }

  /**
   * Apply a new layout: build the islands named in `layout.changed`, then swap them in, drop the removed ones and
   * update what spans the whole map (land field, grass lookup, camera limits). The other islands, the camera, the
   * weather and the day cycle are not touched.
   *
   * A new mesh costs a few milliseconds of shader work the first time it is drawn (in the scene pass and in the
   * shadow pass). To keep that out of a single frame the new meshes are first drawn far below the map, a few per
   * frame, and only moved into place once all of them are ready; the old island stays visible until then.
   */
  async restructure(layout: Layout) {
    const { ctx, world, map } = this;
    const animate = !this.options.reducedMotion;
    const fresh: IslandContent[] = [];
    const waiting: { mesh: THREE.Object3D; culled: boolean }[] = [];
    sharePieceState(map, layout.pieces);
    for (const id of layout.changed) {
      const piece = layout.pieces.find((p) => p.id === id)!;
      const island = new IslandContent(ctx, piece, world.liftStore, this.view);
      island.addDecor();
      for (const mesh of island.meshes) {
        waiting.push({ mesh, culled: mesh.frustumCulled });
        mesh.frustumCulled = false;
        mesh.position.y = WARM_Y;
        mesh.layers.set(1);
      }
      fresh.push(island);
    }
    for (let i = 0; i < waiting.length; i++) {
      waiting[i].mesh.layers.set(0);
      if (i % WARM_PER_FRAME === WARM_PER_FRAME - 1) await frame();
      if (this.destroyed) return;
    }
    if (layout.changed.length || layout.removed.length) {
      // the land field is the one slow map-wide step; it gets a frame of its own, before anything moves
      await frame();
      if (this.destroyed) return;
      world.land.rebuild({ tiles: layout.pieces.flatMap((p) => p.map.tiles), bounds: unionBounds(layout.pieces) });
      this.landVersion++;
      await frame();
      if (this.destroyed) return;
    }
    const old = [...layout.changed, ...layout.removed].map((id) => world.islands.get(id)).filter((i): i is IslandContent => !!i);
    const plan = animate ? this.swapPlan(old.map((i) => i.piece), fresh.map((i) => i.piece)) : null;
    // land that goes away sinks first (and its trees shrink), then the islands are swapped
    if (plan?.sink.length) {
      await this.choreo.run(plan.sink);
      if (this.destroyed) return;
    }
    // while dipped under a page, new land comes up only as far as the rest (read after the sink: a page may have
    // opened or closed meanwhile)
    const rest = this.dipped ? DIP_DEPTH : 0;
    if (plan) for (const it of plan.rise) if (it.channel === "offset") it.to = rest;
    for (const island of old) {
      this.choreo.stop(this.allSlots([island.piece]));
      island.dispose();
      world.islands.delete(island.piece.id);
    }
    for (const island of fresh) world.islands.set(island.piece.id, island);
    // new land starts under the sea in the same frame the meshes move into place
    if (rest) this.choreo.setNow(this.allSlots(fresh.map((i) => i.piece)), "offset", rest);
    if (plan) {
      this.choreo.setNow(plan.risers, "offset", SINK);
      this.choreo.setNow(plan.growers, "grow", 0);
    }
    for (const { mesh, culled } of waiting) {
      mesh.position.y = 0;
      mesh.frustumCulled = culled;
    }
    this.pieces = layout.pieces;
    world.picking.reset();
    mergePieces(this.pieces, map);
    this.view.setBounds(map.bounds);
    this.grass.refresh();
    // the rise runs on its own; the map is usable meanwhile
    if (plan?.rise.length) void this.choreo.run(plan.rise);
  }

  /**
   * What moves when islands are swapped: tiles of the old islands that the new ones do not have sink (from the
   * coast inwards); tiles the new ones add rise from the sea one after the other and their trees and houses grow
   * in; a house of a new level on a tile that stays grows in place. Rising tiles end at 0; `restructure` sets the
   * rest depth once it is known.
   */
  private swapPlan(before: IslandPiece[], after: IslandPiece[]) {
    type Item = Parameters<Choreo["run"]>[0][number];
    const rand = rng(29);
    const keysOf = (pieces: IslandPiece[]) => new Set(pieces.flatMap((p) => p.map.tiles.map((t) => key(t.hex))));
    const oldKeys = keysOf(before), newKeys = keysOf(after);
    const oldLevels = new Set(before.flatMap((p) => p.levels.map((l) => l.id)));
    const sink: Item[] = [], rise: Item[] = [], risers: number[] = [], growers: number[] = [];
    const centre = (p: IslandPiece) => {
      const b = p.map.bounds;
      return { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, r: Math.max(1, Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2) };
    };
    for (const p of before) {
      if (p.liftBase < 0) continue;
      const c = centre(p);
      for (const t of p.map.tiles) {
        if (newKeys.has(key(t.hex))) continue;
        const slot = p.liftBase + t.index;
        const edge = Math.min(1, Math.hypot(t.x - c.x, t.z - c.z) / c.r);
        const delay = (1 - edge) * 0.3 + rand() * 0.1;
        sink.push({ slot, channel: "offset", to: SINK, delay, dur: 0.6, ease: backIn(1.7) });
        sink.push({ slot, channel: "grow", to: 0, delay, dur: 0.4, ease: power2In });
      }
    }
    for (const p of after) {
      if (p.liftBase < 0) continue;
      // a rebuilt island grows from where its old land was; a new island from its middle
      const prev = before.find((b) => b.id === p.id);
      const c = centre(prev ?? p);
      let far = 1;
      const added = p.map.tiles.filter((t) => !oldKeys.has(key(t.hex)));
      for (const t of added) far = Math.max(far, Math.hypot(t.x - c.x, t.z - c.z));
      for (const t of added) {
        const slot = p.liftBase + t.index;
        const delay = 0.05 + (Math.hypot(t.x - c.x, t.z - c.z) / far) * (prev ? 0.5 : 0.9) + rand() * 0.1;
        risers.push(slot);
        growers.push(slot);
        rise.push({ slot, channel: "offset", to: 0, delay, dur: 0.9, ease: backOut(1.3) });
        rise.push({ slot, channel: "grow", to: 1, delay: delay + 0.45 + rand() * 0.15, dur: 0.9, ease: backOut(2) });
      }
      for (const l of p.levels) {
        if (oldLevels.has(l.id)) continue;
        const ti = p.map.levelTile.get(l.id);
        if (ti === undefined || !oldKeys.has(key(p.map.tiles[ti].hex))) continue;
        const slot = p.liftBase + ti;
        growers.push(slot);
        rise.push({ slot, channel: "grow", to: 1, delay: 0.2, dur: 1.4, ease: elasticOut(1.3, 0.45) });
      }
    }
    return { sink, rise, risers, growers };
  }

  /** New progress and unlocks: rings, card, house tints, lit windows, flags and lanterns follow. */
  setProgress(progress: ProgressByLevel, available?: Set<string>) {
    this.ui.setProgress(progress, available);
    sharePieceState(this.map, this.pieces);
    for (const island of this.world.islands.values()) island.buildings.refresh();
  }

  /** `map.fogged` / `map.fogZones`, titles or the set of levels changed: update the mist, badges and banners. */
  refreshMarkers() {
    sharePieceState(this.map, this.pieces);
    this.setMist();
    this.ui.refresh();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.compiling) {
      // Freeing the renderer under a running compileAsync makes three log failed pipelines: stop drawing and take the
      // canvas away now, free the rest once the compile has settled
      this.ctx.renderer.setAnimationLoop(null);
      this.canvas.remove();
      void this.compiling.then(() => this.release(), () => this.release());
      return;
    }
    this.release();
  }

  private release() {
    for (const fn of this.cleanups) fn();
    this.cleanups = [];
    for (const fn of [...this.live]) fn();
    this.live.clear();
    this.choreo?.dispose();
    this.audio?.destroy();
    this.ui?.destroy();
    this.pins?.dispose();
    this.grass?.dispose();
    this.view?.dispose();
    for (const island of this.world?.islands.values() ?? []) island.dispose();
    this.world?.land.dispose();
    this.world?.liftStore.dispose();
    this.ctx?.destroy();
    this.canvas?.remove();
    if (this.restorePosition !== null) this.host.style.position = this.restorePosition;
  }
}
