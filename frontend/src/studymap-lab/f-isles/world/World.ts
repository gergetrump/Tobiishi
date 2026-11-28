import type { Ctx } from "../context";
import { buildExampleMap } from "../data/exampleMap";
import type { MapData } from "../data/types";
import { View } from "../view/View";
import { Picking } from "../view/Picking";
import { LandField } from "./LandField";
import { TileLift } from "./TileLift";
import { Tiles } from "./Tiles";
import { Water } from "./Water";
import { Seabed } from "./Seabed";
import { Buildings } from "./Buildings";
import { Roads } from "./Roads";

export interface World {
  map: MapData;
  land: LandField;
  view: View;
  lift: TileLift;
  tiles: Tiles;
  picking: Picking;
  water: Water;
  seabed: Seabed;
  roads: Roads;
  buildings: Buildings;
}

/**
 * Builds the scene content step by step, yielding the progress (0..1) after each step so a loader can repaint
 * between them. The generator returns the finished world.
 */
export function* worldSteps(ctx: Ctx, map: MapData = buildExampleMap(), view: View = new View(ctx, map)): Generator<number, World> {
  const land = new LandField(map);
  yield 0.2;
  const lift = new TileLift(ctx, map.tiles.length);
  const tiles = new Tiles(ctx, map, lift);
  const picking = new Picking(ctx, map, view);
  yield 0.4;
  const seabed = new Seabed(ctx, land);
  const water = new Water(ctx, land);
  yield 0.6;
  const roads = new Roads(ctx, map, lift);
  yield 0.8;
  const buildings = new Buildings(ctx, { map, lift });

  picking.events.on("hover", (i: number, prev: number) => {
    lift.set(prev, false);
    lift.set(i, true);
    ctx.canvas.style.cursor = i >= 0 && map.tiles[i].levelId ? "pointer" : "grab";
  });
  yield 1;
  return { map, land, view, lift, tiles, picking, water, seabed, roads, buildings };
}

/** Synchronous variant of `worldSteps` for tests and tools. */
export function buildWorld(ctx: Ctx): World {
  const steps = worldSteps(ctx);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}
