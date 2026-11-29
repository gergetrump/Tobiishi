import * as THREE from "three/webgpu";
import { hashStr } from "../core/rng";
import { fromPixel, key } from "../core/hex";
import { HEX_SIZE } from "./constants";
import { Engine } from "./engine";
import { layoutArchipelago, mergePieces, setFogged, type CourseSpec } from "./data/generateMap";
import type { Level, LevelProgress, MapData, ProgressByLevel, ShipNote } from "./data/types";
import type { PinSpec } from "./ui/Pins";
import type { CommunityShip, LevelStatus, MapEvent, MapHandle, MapInput, MapMember, MountOptions } from "./mountTypes";

export type * from "./mountTypes";

/** How far an island rises while it is the drag target (world units). */
const DRAG_LIFT = 0.4;
const TOPIC_ZOOM = 0.2;
const DEFAULT_SEED = 7;

const levelKey = (islandId: string, topicId: string) => `${islandId}/${topicId}`;
const memberKey = (islandId: string, memberId: string) => `${islandId}:${memberId}`;
const ZERO: LevelProgress = { reading: 0, answered: 0, total: 0, firstTry: 0, done: false };
const DONE: LevelProgress = { reading: 1, answered: 1, total: 1, firstTry: 1, done: true };

/** Topics in order become a chain; an exercise branches off the topic before it. */
function toCourses(input: MapInput): CourseSpec[] {
  return input.islands.map((island) => {
    let chain: string | null = null;
    const levels: Level[] = island.topics.map((t) => {
      const id = levelKey(island.id, t.id);
      const branch: boolean = t.kind === "exercise" && chain !== null;
      const level: Level = { id, kind: t.kind, title: t.title, summary: "", plannedMin: 0, requires: chain ? [chain] : [], course: island.id };
      if (!branch) chain = id;
      return level;
    });
    return { id: island.id, title: island.title, levels };
  });
}

/** Status and progress of every topic in the engine's terms: progress, what can be opened, what is fogged. */
function toState(input: MapInput) {
  const progress: ProgressByLevel = {};
  const available = new Set<string>();
  const fogged: string[] = [];
  const status = new Map<string, LevelStatus>();
  for (const island of input.islands) for (const t of island.topics) {
    const id = levelKey(island.id, t.id);
    status.set(id, t.status);
    progress[id] = t.status === "done" ? { ...(t.progress ?? DONE), done: true } : t.status === "generated" && t.progress ? { ...t.progress, done: false } : ZERO;
    if (t.status === "generated" || t.status === "done") available.add(id);
    if (t.status === "fogged") fogged.push(id);
  }
  return { progress, available, fogged, status };
}

/** What the badges and banners show; when it changes they are brought up to date. */
const markerSignature = (input: MapInput) =>
  input.islands.map((i) => `${i.id}\u0001${i.title}\u0001${i.topics.map((t) => `${t.id}\u0002${t.title}\u0002${t.kind}\u0002${t.status === "fogged" ? 1 : 0}`).join("\u0003")}`).join("\u0004");

const pinColor = (id: string) => new THREE.Color().setHSL((hashStr(id) % 360) / 360, 0.72, 0.56);

const OUTLINE_STEPS = 20;

/** Centroid of an island's land and its extent in each of `OUTLINE_STEPS` directions (the farthest tile within that sector). */
function islandOutline(map: MapData, landmass: number) {
  const tiles = map.tiles.filter((t) => t.landmass === landmass);
  if (!tiles.length) return null;
  const x = tiles.reduce((s, t) => s + t.x, 0) / tiles.length;
  const z = tiles.reduce((s, t) => s + t.z, 0) / tiles.length;
  const reach = new Array<number>(OUTLINE_STEPS).fill(0);
  for (const t of tiles) {
    const d = Math.hypot(t.x - x, t.z - z);
    const a = (Math.atan2(t.z - z, t.x - x) + Math.PI * 2) % (Math.PI * 2);
    const k = a / (Math.PI * 2) * OUTLINE_STEPS;
    // a tile counts for the two nearest directions, so the outline has no gaps
    reach[Math.floor(k) % OUTLINE_STEPS] = Math.max(reach[Math.floor(k) % OUTLINE_STEPS], d);
    reach[Math.ceil(k) % OUTLINE_STEPS] = Math.max(reach[Math.ceil(k) % OUTLINE_STEPS], d);
  }
  // fill directions without land from their neighbours
  const outline = reach.map((r, k) => r || Math.max(reach[(k + 1) % OUTLINE_STEPS], reach[(k + OUTLINE_STEPS - 1) % OUTLINE_STEPS]));
  return { x, z, outline, radius: Math.max(...outline) };
}

/** Ships for the community dashboards whose course names an island of the map; each sails around that island. */
function communityNotes(ships: CommunityShip[] | undefined, input: MapInput, pieces: { id: string }[], map: MapData): ShipNote[] {
  if (!ships?.length) return [];
  const norm = (s: string) => s.trim().toLowerCase();
  const notes: ShipNote[] = [];
  for (const ship of ships) {
    const island = input.islands.find((i) => norm(i.title) === norm(ship.course));
    const orbit = island ? islandOutline(map, pieces.findIndex((p) => p.id === island.id)) : null;
    if (!orbit) continue;
    notes.push({
      id: `community:${ship.dashboardId}`, author: "Community upload", text: ship.title, at: "",
      community: { dashboardId: ship.dashboardId, title: ship.title, status: ship.status, orbit },
    });
  }
  return notes;
}

/** Internal options on top of the public ones (used by the standalone demo page). */
export interface EngineMountOptions extends MountOptions {
  /** Notes drifting around the islands as ships. */
  notes?: ShipNote[];
}

/**
 * Mount the map into `el` and return its handle together with the engine behind it (for debug tools). Apps use
 * `mountMap`.
 */
export async function mountWithEngine(el: HTMLElement, input: MapInput, opts: EngineMountOptions = {}): Promise<{ handle: MapHandle; engine: Engine }> {
  const seed = input.seed ?? DEFAULT_SEED;
  const reducedMotion = opts.reducedMotion ?? (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const listeners = new Set<(e: MapEvent) => void>();
  const emit = (e: MapEvent) => { for (const cb of [...listeners]) cb(e); };

  let current = input;
  let state = toState(input);
  let levels = new Map<string, { islandId: string; topicId: string }>();
  const indexLevels = () => {
    levels = new Map();
    for (const island of current.islands) for (const t of island.topics) levels.set(levelKey(island.id, t.id), { islandId: island.id, topicId: t.id });
  };
  indexLevels();

  const first = layoutArchipelago(toCourses(input), seed);
  const map: MapData = mergePieces(first.pieces);
  map.progress = state.progress;
  map.available = state.available;
  map.ships = [...(opts.notes ?? []), ...communityNotes(opts.community, input, first.pieces, map)];
  setFogged(map, state.fogged);

  const engine = await Engine.create(el, map, first.pieces, {
    audio: opts.audio ?? false,
    keyboard: opts.keyboard ?? false,
    controls: opts.controls ?? true,
    levelCard: opts.levelCard ?? true,
    reducedMotion,
    entrance: opts.entrance ?? "reveal",
  }, opts.signal);
  const { view, ui, pins } = engine;
  const { picking, liftStore } = engine.world;
  let signature = markerSignature(input);
  let selected: string | undefined = input.selectedIslandId;
  let dragTarget: string | null = null;
  let destroyed = false;
  const v = new THREE.Vector3();

  /* ----- lookups ----- */

  const islandIndex = (id: string) => engine.pieces.findIndex((p) => p.id === id);
  const islandOfTile = (tile: number): string | null => engine.pieces[map.tiles[tile]?.landmass ?? -1]?.id ?? null;
  const tileOfTopic = (islandId: string, topicId: string) => map.tiles[map.levelTile.get(levelKey(islandId, topicId)) ?? -1];

  /** Middle and radius of an island on the ground. */
  const islandCircle = (id: string) => {
    const piece = engine.pieces[islandIndex(id)];
    if (!piece) return null;
    const b = piece.map.bounds;
    return { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, radius: Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2 };
  };

  /* ----- members as pins ----- */

  let pinMembers: MapMember[] = [];
  const setPins = () => {
    // Pins stand beside the building on the side that does not hide the badge: across the screen from the tile
    const right = { x: Math.cos(view.theta), z: -Math.sin(view.theta) };
    const toward = { x: Math.sin(view.theta), z: Math.cos(view.theta) };
    const groups = new Map<number, MapMember[]>();
    for (const m of current.members) {
      const piece = engine.pieces[islandIndex(m.islandId)];
      if (!piece) continue;
      let tile = m.topicId === null ? undefined : map.levelTile.get(levelKey(m.islandId, m.topicId));
      // nobody's topic yet (or an unknown one): the arrival beach, the coast tile nearest to the first level
      if (tile === undefined) tile = arrivalTile(piece.id);
      if (tile === undefined) continue;
      groups.set(tile, [...(groups.get(tile) ?? []), m]);
    }
    const specs: PinSpec[] = [];
    pinMembers = [];
    for (const [tile, members] of groups) {
      const t = map.tiles[tile];
      members.forEach((m, i) => {
        // a fan of pins: the first one beside the house, the next ones around it
        const building = !!t.levelId;
        const a = (i - (members.length - 1) / 2) * 0.9;
        const rad = building ? 1.2 : members.length > 1 ? 0.55 : 0;
        const ox = (right.x * Math.cos(a) + toward.x * Math.sin(a)) * rad, oz = (right.z * Math.cos(a) + toward.z * Math.sin(a)) * rad;
        specs.push({ key: memberKey(m.islandId, m.id), x: t.x + ox, y: t.height, z: t.z + oz, tile, color: pinColor(m.id) });
        pinMembers.push(m);
      });
    }
    pins.set(specs);
  };
  const arrivalTile = (islandId: string): number | undefined => {
    const piece = engine.pieces[islandIndex(islandId)];
    if (!piece) return undefined;
    const start = piece.map.tiles[piece.levels.length ? piece.map.levelTile.get(piece.levels[0].id) ?? 0 : 0];
    if (!start) return undefined;
    let best = -1, bestD = Infinity;
    for (const t of piece.map.tiles) {
      if (!t.coast || t.levelId) continue;
      const d = Math.hypot(t.x - start.x, t.z - start.z);
      if (d < bestD) { bestD = d; best = t.index; }
    }
    return best < 0 ? piece.start + start.index : piece.start + best;
  };
  const pinIndex = (memberId: string, islandId?: string) =>
    islandId !== undefined ? pins.indexOf(memberKey(islandId, memberId)) : pinMembers.findIndex((m) => m.id === memberId);

  /* ----- applying an input ----- */

  const applyInteractive = () => {
    const on = current.interactive !== false;
    view.enabled = on;
    picking.enabled = on;
    engine.ctx.canvas.style.pointerEvents = on ? "auto" : "none";
  };

  const applyDragTarget = () => {
    for (const piece of engine.pieces) {
      if (piece.liftBase >= 0) liftStore.setBias(piece.liftBase, piece.map.tiles.length, piece.id === dragTarget ? DRAG_LIFT : 0);
    }
  };

  /** Everything that needs no rebuild: progress, status looks, fog, badges, pins, selection. */
  const applyState = (structureChanged: boolean) => {
    state = toState(current);
    indexLevels();
    engine.setProgress(state.progress, state.available);
    const sig = markerSignature(current);
    if (structureChanged || sig !== signature) {
      signature = sig;
      // topics that leave the fog (and still exist) get their mist thinned out instead of cut away
      const still = new Set(state.fogged);
      const liftedIds = [...(map.fogged ?? [])].filter((id) => !still.has(id) && state.status.has(id));
      const lifted: MapData = { ...map };
      setFogged(lifted, liftedIds);
      setFogged(map, state.fogged);
      engine.clearMist(lifted.fogZones);
      engine.refreshMarkers();
    }
    setPins();
    applyInteractive();
    if (structureChanged) applyDragTarget();
    if (current.selectedIslandId !== undefined && current.selectedIslandId !== selected) {
      selected = current.selectedIslandId;
      handle.flyToIsland(selected);
    }
  };

  let pending: MapInput | null = null;
  let running: Promise<void> = Promise.resolve();
  let busy = false;
  const drain = async () => {
    busy = true;
    try {
      while (pending && !destroyed) {
        const before = current, next = pending;
        pending = null;
        let layout: ReturnType<typeof layoutArchipelago> | null = null;
        try {
          layout = layoutArchipelago(toCourses(next), seed, engine.pieces);
          const structural = layout.changed.length > 0 || layout.removed.length > 0 || layout.pieces.some((p, i) => p !== engine.pieces[i]);
          if (structural) await engine.restructure(layout);
          if (destroyed) return;
          current = next;
          applyState(structural);
        } catch (e) {
          if (destroyed) return;
          // Keep `current` to what the engine shows (the new input only if its islands went in), bring the level
          // index, badges and pins in line with it, and go on: the next update diffs against the islands shown.
          const swapped = engine.pieces === layout?.pieces;
          current = swapped ? next : before;
          try { applyState(swapped); } catch { /* reported below */ }
          console.error("studymap: update failed", e);
          emit({ type: "error", message: e instanceof Error && e.message ? e.message : String(e) });
        }
      }
    } finally {
      busy = false;
    }
  };

  /* ----- events from the scene ----- */

  ui.lockedText = "Not generated yet";
  picking.events.on("tap", (tile: number) => {
    if (tile < 0) return;
    const id = islandOfTile(tile);
    if (!id || id === selected) return;
    selected = id;
    emit({ type: "islandSelect", islandId: id });
  });
  ui.onSelect = (levelId) => {
    const ref = levels.get(levelId);
    const status = state.status.get(levelId);
    if (!ref || !status) return;
    emit({ type: "topicSelect", ...ref, status });
    if (!engine.options.levelCard && (status === "generated" || status === "done")) emit({ type: "topicOpen", ...ref });
  };
  ui.onOpen = (levelId) => {
    const ref = levels.get(levelId);
    if (ref && map.available.has(levelId)) emit({ type: "topicOpen", ...ref });
  };
  picking.events.on("pinHover", (i: number) => {
    const m = pinMembers[i];
    engine.ctx.canvas.style.cursor = m ? "pointer" : "grab";
    emit(m ? { type: "memberHover", memberId: m.id, islandId: m.islandId } : { type: "memberHover", memberId: null });
  });
  picking.events.on("pinTap", (i: number) => {
    const m = pinMembers[i];
    if (!m) return;
    pins.bounce(i);
    emit({ type: "memberSelect", memberId: m.id, islandId: m.islandId });
  });

  /* ----- handle ----- */

  const project = (x: number, y: number, z: number) => {
    v.set(x, y, z).project(engine.ctx.camera);
    const { width, height } = engine.ctx.viewport;
    const sx = (v.x * 0.5 + 0.5) * width, sy = (-v.y * 0.5 + 0.5) * height;
    return { x: sx, y: sy, visible: v.z > -1 && v.z < 1 && sx >= 0 && sx <= width && sy >= 0 && sy <= height };
  };

  const handle: MapHandle = {
    update(next) {
      if (destroyed) return;
      pending = next;
      if (!busy) running = drain();
    },
    settled: () => running,
    getZoom: () => view.zoom,
    onFrame: (cb) => engine.onFrame(cb),
    entered: () => engine.revealed,
    dip: (down) => engine.dip(down),
    celebrateTopic: (islandId, topicId) => engine.celebrate(levelKey(islandId, topicId)),
    flyToIsland(islandId) {
      const c = islandCircle(islandId);
      if (c) view.flyTo(c.x, c.z, view.zoomForRadius(c.radius));
    },
    flyToTopic(islandId, topicId) {
      const t = tileOfTopic(islandId, topicId);
      if (t) view.flyTo(t.x, t.z, TOPIC_ZOOM);
    },
    flyToMember(memberId, islandId) {
      const p = pins.footOf(pinIndex(memberId, islandId), v);
      if (p) view.flyTo(p.x, p.z, TOPIC_ZOOM);
    },
    frameAll() {
      const b = map.bounds;
      view.flyTo((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, view.zoomForRadius(Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2));
    },
    islandAtPoint(clientX, clientY) {
      const tile = picking.pick(clientX, clientY);
      if (tile >= 0) return islandOfTile(tile);
      // a near miss still counts: the island whose land is within a few tiles of the point on the water
      const p = view.worldAt(clientX, clientY, 0, v);
      if (!p) return null;
      const h = fromPixel(p.x, p.z, HEX_SIZE);
      for (let rad = 1; rad <= 3; rad++) {
        for (let dq = -rad; dq <= rad; dq++) for (let dr = Math.max(-rad, -dq - rad); dr <= Math.min(rad, -dq + rad); dr++) {
          const near = map.byKey.get(key({ q: h.q + dq, r: h.r + dr }));
          if (near !== undefined) return islandOfTile(near);
        }
      }
      return null;
    },
    setDragTarget(islandId) {
      if (islandId === dragTarget) return;
      dragTarget = islandId;
      applyDragTarget();
    },
    projectToScreen(kind, id, islandId) {
      if (kind === "member") {
        const p = pins.headOf(pinIndex(id, islandId), v);
        return p ? project(p.x, p.y, p.z) : null;
      }
      if (kind === "topic") {
        if (islandId === undefined) return null;
        const t = tileOfTopic(islandId, id);
        return t ? project(t.x, t.height + 3 + engine.world.lift.value(t.index), t.z) : null;
      }
      const at = map.courses?.[islandIndex(id)]?.at;
      return at ? project(at.x, at.top + 2, at.z) : null;
    },
    on(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      pending = null;
      listeners.clear();
      engine.destroy();
    },
  };

  // debug only: nothing reads this
  (window as any).__world = { engine, ctx: engine.ctx, ui: engine.ui, ...engine.world };
  engine.onDestroy(() => { if ((window as any).__world?.engine === engine) delete (window as any).__world; });

  engine.onShipSelect = (shipId, dashboardId) => { if (!destroyed) emit({ type: "shipSelect", shipId, dashboardId }); };
  setPins();
  applyInteractive();
  if (selected !== undefined) {
    const c = islandCircle(selected);
    if (c) { engine.ctx.focus.set(c.x, 0, c.z); view.flyTo(c.x, c.z); }
  }
  // listeners are attached after the promise resolves, so "ready" waits for the next task
  setTimeout(() => { if (!destroyed) emit({ type: "ready" }); }, 0);
  return { handle, engine };
}

/**
 * Mount the hex isles map into `el`. The map fills the element (give it a size), adds its own canvas and overlay to
 * it, and removes them again on `destroy()`. Importing this module has no side effects.
 */
export async function mountMap(el: HTMLElement, input: MapInput, opts?: MountOptions): Promise<MapHandle> {
  return (await mountWithEngine(el, input, opts)).handle;
}
