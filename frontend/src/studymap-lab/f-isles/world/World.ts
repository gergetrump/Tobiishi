import type * as THREE from "three/webgpu";
import type { Ctx } from "../context";
import type { IslandPiece } from "../data/generateMap";
import type { MapData } from "../data/types";
import { View } from "../view/View";
import { Picking } from "../view/Picking";
import { LandField } from "./LandField";
import { TileLift, type Lift } from "./TileLift";
import { Tiles } from "./Tiles";
import { Water } from "./Water";
import { Seabed } from "./Seabed";
import { Buildings } from "./Buildings";
import { Roads } from "./Roads";
import { Decor } from "./Decor";

/** Slots in the hover-lift texture: room for islands to be rebuilt next to the ones that stay. */
const LIFT_SLOTS = 16384;

/** The meshes of one island. They only know the island's own map, so one island can be replaced on its own. */
export class IslandContent {
  readonly lift: Lift;
  readonly tiles: Tiles;
  readonly roads: Roads;
  readonly buildings: Buildings;
  decor: Decor | null = null;

  constructor(private ctx: Ctx, readonly piece: IslandPiece, private store: TileLift, private view: View) {
    if (piece.liftBase < 0) piece.liftBase = store.alloc(piece.map.tiles.length);
    if (piece.liftBase < 0) console.warn("studymap: hover-lift texture is full; island", piece.id, "shares slots");
    this.lift = store.block(Math.max(0, piece.liftBase));
    const { map } = piece;
    this.tiles = new Tiles(ctx, map, this.lift);
    this.roads = new Roads(ctx, map, this.lift);
    this.buildings = new Buildings(ctx, { map, lift: this.lift });
  }

  /** Trees, bushes, rocks and flowers; a separate step because it is the slow part of an island. */
  addDecor() {
    this.decor ??= new Decor(this.ctx, { map: this.piece.map, lift: this.lift, view: this.view });
  }

  get meshes(): THREE.Object3D[] {
    return [this.tiles.mesh, ...this.roads.meshes, ...this.buildings.meshes, ...(this.decor?.meshes ?? [])];
  }

  dispose() {
    this.tiles.dispose();
    this.roads.dispose();
    this.buildings.dispose();
    this.decor?.dispose();
    if (this.piece.liftBase >= 0) this.store.free(this.piece.liftBase);
    this.piece.liftBase = -1;
  }
}

export interface World {
  /** The merged map of all islands; it is updated in place when islands change. */
  map: MapData;
  land: LandField;
  view: View;
  /** Hover lift addressed by tile index of the merged map. */
  lift: Lift;
  liftStore: TileLift;
  picking: Picking;
  water: Water;
  seabed: Seabed;
  islands: Map<string, IslandContent>;
}

/**
 * Builds the scene content step by step, yielding the progress (0..1) after each step so a loader can repaint
 * between them. The generator returns the finished world. Islands come without decor (see `IslandContent.addDecor`).
 */
export function* worldSteps(ctx: Ctx, map: MapData, pieces: IslandPiece[], view: View): Generator<number, World> {
  const land = new LandField(map);
  yield 0.2;
  const liftStore = new TileLift(ctx, Math.max(LIFT_SLOTS, map.tiles.length * 4));
  const slot = (i: number) => map.tiles[i]?.liftIndex ?? -1;
  const lift: Lift = {
    liftOf: (node) => liftStore.liftOf(node),
    growOf: (node) => liftStore.growOf(node),
    set: (i, raised) => liftStore.set(slot(i), raised),
    value: (i) => liftStore.value(slot(i)),
  };
  const picking = new Picking(ctx, map, view);
  const seabed = new Seabed(ctx, land);
  const water = new Water(ctx, land);
  yield 0.4;
  const islands = new Map<string, IslandContent>();
  for (let i = 0; i < pieces.length; i++) {
    islands.set(pieces[i].id, new IslandContent(ctx, pieces[i], liftStore, view));
    yield 0.4 + (0.6 * (i + 1)) / pieces.length;
  }

  picking.events.on("hover", (i: number, prev: number) => {
    lift.set(prev, false);
    lift.set(i, true);
    ctx.canvas.style.cursor = i >= 0 && map.tiles[i]?.levelId ? "pointer" : "grab";
  });
  yield 1;
  return { map, land, view, lift, liftStore, picking, water, seabed, islands };
}
