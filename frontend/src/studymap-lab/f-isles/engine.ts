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
}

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
  audio: AudioSystem | null = null;
  /** Weather and season effects, kept for debugging. */
  effects: Record<string, unknown> = {};
  /** Resolves when the reveal animation has finished. */
  revealed: Promise<void> = Promise.resolve();
  destroyed = false;
  private canvas!: HTMLCanvasElement;
  private restorePosition: string | null = null;
  private cleanups: (() => void)[] = [];

  private constructor(readonly host: HTMLElement, readonly map: MapData, public pieces: IslandPiece[], readonly options: EngineOptions) {}

  static async create(host: HTMLElement, map: MapData, pieces: IslandPiece[], options: EngineOptions): Promise<Engine> {
    const engine = new Engine(host, map, pieces, options);
    await engine.build();
    return engine;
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
    const ctx = this.ctx = await Ctx.create(canvas, host);

    // Show the loading ring first: it needs only the camera, which the view places.
    this.setMist();
    const view = this.view = new View(ctx, map);
    view.instant = options.reducedMotion;
    ctx.lighting.refreshArea();
    ctx.lighting.update();
    const intro = new Intro(ctx);
    await frame();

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
    }
    this.world = world;
    world.liftStore.instant = options.reducedMotion;
    mergePieces(pieces, map); // tiles learn their lift slot

    // decor is the slow part: one island per frame
    let n = 0;
    for (const island of world.islands.values()) {
      island.addDecor();
      hide();
      intro.set(0.5 + (0.15 * ++n) / world.islands.size);
      await frame();
    }
    this.grass = new Grass(ctx, { map, lift: world.liftStore, land: world.land, view });
    await loadMarkerFont();
    const ui = this.ui = new Ui(ctx, world, { host, keyboard: options.keyboard, controls: options.controls, mute: options.audio, card: options.levelCard });
    this.pins = new Pins(ctx, world);
    this.pins.instant = options.reducedMotion;
    world.picking.pins = this.pins;
    hide();
    intro.set(0.7);
    await frame();
    if (map.ships.length) {
      const ships = this.ships = new Ships(ctx, world);
      world.picking.ships = ships;
      world.picking.events.on("shipTap", (i: number) => { const note = ships.shipNote(i); if (note) ui.showNote(note, () => ships.positionOf(i)); });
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

    // Compile every shader in parallel (with a camera that sees the hidden layer), then show the scene
    await this.compile();
    for (const o of hidden) o.layers.set(0);
    // Shadows only pay off up close; far out the fog and the small size hide them
    ctx.ticker.events.on("tick", () => { ctx.lighting.light.castShadow = view.zoom < 0.95; }, 14);

    if (options.reducedMotion) {
      intro.skip();
      ui.show();
    } else {
      this.revealed = intro.reveal(view);
      const t = window.setTimeout(() => { if (!this.destroyed) ui.show(); }, 1800);
      this.cleanups.push(() => clearTimeout(t));
    }
  }

  private async compile() {
    const camera = this.ctx.camera.clone();
    camera.layers.enableAll();
    await this.ctx.renderer.compileAsync(this.ctx.scene, camera);
  }

  private setMist() {
    const { map } = this;
    this.ctx.mist.setHexRegion(map.tiles.length ? map.tiles : [{ x: 0, z: 0 }], map.fogZones);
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
      // the land field is the one slow map-wide step; it gets a frame of its own
      await frame();
      world.land.rebuild({ tiles: layout.pieces.flatMap((p) => p.map.tiles), bounds: unionBounds(layout.pieces) });
      await frame();
      if (this.destroyed) return;
    }
    for (const id of [...layout.changed, ...layout.removed]) {
      world.islands.get(id)?.dispose();
      world.islands.delete(id);
    }
    for (const island of fresh) world.islands.set(island.piece.id, island);
    for (const { mesh, culled } of waiting) {
      mesh.position.y = 0;
      mesh.frustumCulled = culled;
    }
    this.pieces = layout.pieces;
    world.picking.reset();
    mergePieces(this.pieces, map);
    this.view.setBounds(map.bounds);
    this.grass.refresh();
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
    for (const fn of this.cleanups) fn();
    this.cleanups = [];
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
