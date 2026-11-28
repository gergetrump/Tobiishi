# Hex island / archipelago generation: research and recommended pipeline

Scope: research only. Sources marked [opened] were read in full or in part via the `google read` script. Items marked [not opened] come only from a search snippet and should be treated as unverified. No CAPTCHA or sign-in wall was hit. One page (Amit Patel's original Stanford "polygon map generation" article) refused the connection, so I cite its Red Blob successors instead.

## 1. Techniques

1. **Noise-to-terrain basics: fBm octaves, redistribution `pow(e*fudge, exp)`, elevation x moisture biome table.**
   Source: https://www.redblobgames.com/maps/terrain-from-noise/ [opened]. High quality, with working code. Warns that thresholds always need per-project tuning.
   How we'd use it: this is the elevation and moisture core, and the Whittaker-style biome function is copied almost verbatim.
2. **Island shaping by distance function plus `lerp(e, 1-d, mix)`** (same page, "Islands" section) [opened]. It suggests picking a target land area and shifting elevations until it is met.
   How we'd use it: replace the radial `d` with distance to a skeleton of the level chain (see section 3), so islands elongate left to right instead of being round blobs.
3. **Climate = elevation + latitude** (same page, "Climate"). The author says "I don't think this is the best approach" for his own formula [opened].
   How we'd use it: temperature is a smooth field (island base + gradient + lapse rate from elevation + low-frequency noise), not a per-tile roll.
4. **Mapgen4: sculpt elevation first, then derive rainfall, rivers and biomes from it.** https://www.redblobgames.com/maps/mapgen4/ [opened] (index page and blog list only; the individual posts were not read).
   How we'd use it: the ordering idea only (shape, then wind-driven moisture, then biome). A cheap version is "moisture rises near the coast and on the windward side". We do not need its Voronoi mesh.
5. **Hex grid math: cube/axial coordinates, neighbors, distance, rings, hex-to-pixel.** https://www.redblobgames.com/grids/hexagons/ [opened]. The de-facto reference, and the implementation guide has TypeScript.
   How we'd use it: all generation runs in axial coordinates. Archipelago islands are separate coordinate patches offset in a global grid.
6. **A\* and flood-fill on an arbitrary graph with movement costs.** https://www.redblobgames.com/pathfinding/a-star/introduction.html [opened]. Key point: A\* returns graph nodes, and you decide what an edge means.
   How we'd use it: roads are A\* on the hex graph with slope and water costs. Each road hex stores which of its 6 edges connect, so tile art can be picked per edge mask.
7. **Choice of pathfinding graph affects look.** https://www.redblobgames.com/blog/2025-05-08-mapgen4-trade-routes/ [opened]. Routing on edges gives smoother paths and lanes than routing on cells.
   How we'd use it: stay on hex cells for tile-exact roads, then smooth only the drawn centerline. See pitfall 6.
8. **Hex WFC with edge-typed tiles and elevation, including recovery strategies.** https://felixturner.github.io/hex-map-wfc/article/ [opened]. It is a blog post by one developer, not peer reviewed, but very close to our target (hex, islands, roads, slopes, Three.js). Reported: WFC on about 4,100 cells fails regularly, so it was split into 19 grids with backtracking and local re-solve. It also found that trees and buildings must NOT be WFC and should come from a noise field.
   How we'd use it: our islands are about 30 to 200 cells, which is the "almost never fails" regime. WFC is optional and is a later upgrade for coast and cliff tile variants. Decorations come from noise.
9. **WFC fundamentals.** https://github.com/mxgmn/WaveFunctionCollapse [opened, README only] and https://www.boristhebrave.com/2020/04/13/wave-function-collapse-explained/ [opened, first part only]. Constraint propagation plus lowest-entropy-first.
   How we'd use it: only if we do WFC. Keep the road tiles as fixed pre-collapsed cells so roads are guaranteed and WFC fills only terrain transitions.
10. **Bad North / Townscaper (Oskar Stalberg) used WFC on handcrafted tilesets for island dioramas.** The search AI-overview cites his EPC 2018 talk, https://www.youtube.com/watch?v=0bcZb-SsnrA [NOT opened, video]. Treat the details as unverified.
    How we'd use it: it supports the "chunky hand-made tiles with edge matching" look, but I could not verify the specifics.
11. **Domain warping: `fbm(p + k*fbm(p))`.** https://iquilezles.org/articles/warp/ [opened]. Authoritative.
    How we'd use it: warp the coordinates before sampling the coastline noise to get bays, peninsulas and less blobby shapes. A single level at warp strength about 0.3 to 0.5 tile-wavelengths is enough.
12. **Bridson Poisson-disk sampling.** https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph07-poissondisk.pdf [opened, abstract and intro only]. O(N), simple. The "archipelago" framing came from a search snippet, not the paper.
    How we'd use it: it gives even island-center spacing, but our islands have different sizes, so we use a relaxation variant (section 3B) and use Bridson only to seed positions.
13. **Layered (Sugiyama-style) DAG drawing.** https://en.wikipedia.org/wiki/Layered_graph_drawing [opened, intro only]. A generic overview, not a recipe.
    How we'd use it: layer = longest path depth from the roots (left to right), then order within a layer to reduce crossings, which maps to the front/back depth. We need only a tiny version of this, since course graphs have under 30 nodes.

Not found or not opened: Amit Patel's Voronoi "polygon map generation" article (connection refused), Stalberg talk content, any Dorfromantik-specific write-up (only a forum thread and videos appeared in search). Don't cite those.

## 2. Verdict on teammate ideas

| Idea | Verdict | Why |
|---|---|---|
| Island size from number of topics | valid | Matches how procedural maps are budgeted. Add exercises and prerequisite fan-out to the size, not only lecture count. |
| Roll one global temperature per map | valid-with-changes | Fine as a per-island (per-course) base `T0`. In an archipelago, derive `T0` from a smooth global field so neighbours look related, with an optional per-course theme offset. |
| Per-tile biome roll as a delta from global temperature | weak | Independent per-tile rolls give salt-and-pepper noise, and "tiles all near the same temperature" is exactly what you get, so no regional identity (a snowy corner, a hot beach). Use a smooth low-frequency temperature field plus a moisture field and a Whittaker lookup (technique 1). Adjacent tiles then correlate. If a "roll" is wanted for variety, add it as a small per-tile jitter (+/-0.03) before thresholding. |
| Elevation map computed after biome | valid-with-changes | Wrong order. Elevation should come first because it drives temperature (lapse rate), coast distance and moisture. Order: shape, elevation, temperature, moisture, biome. |
| Assets (vegetation, animals) from biome + elevation | valid | Matches the Felix Turner finding: use thresholded noise for density and clustering, with a biome-specific asset table. Not WFC. |
| Levels placed after terrain, sequentially in one chain | weak (as stated) | A single chain cannot express exercises that branch off lecture n, nor prerequisite DAGs. Also, placing levels after the terrain means the terrain does not know where levels go, so you get levels on cliffs or isolated by water. Better: lay out the level graph first (layered DAG, left to right, depth jitter), then grow the landmass around it and flatten the level tiles. A pure chain is fine as the degenerate case. |
| Roads overlaid after levels | valid | Correct as a stage, with changes: route with A\* over the final heightmap, forbid water and steps greater than 1, and allow road reuse (cheaper cost on existing road). Needs hex-edge-aware tile selection. |
| Start pointer and checkered finish flag | valid with a caveat | Start = the root of the DAG, finish = the last lecture or final-exam node. With branches, "finish" is the sink with the greatest depth. If there are several sinks, mark one finish and treat the others as optional endpoints. |

## 3. Recommended pipeline

Conventions: axial hex coords `(q, r)`, flat-top or pointy-top as the renderer already uses. `rng` = seeded PRNG (for example mulberry32) built from `hash(globalSeed, courseId)`. Noise = `simplex-noise` `createNoise2D(rng)`. One separate noise instance per field, so that fields are decorrelated (the terrain-from-noise page notes correlated octaves are a problem). All numbers below are starting points to tune.

### 3A. One island

**Input:** `levels[]` with `{id, kind: 'lecture'|'exercise', parent?: lectureId}`, `edges[]` (prerequisites), `T0` (island base temperature, 0..1, from the archipelago stage).

**Step 1: abstract layout (graph space, no hexes yet).**
- Build the DAG: lecture n to lecture n+1 by default, plus listed prerequisite edges. Exercise node = child of its lecture with a "branch" flag.
- `layer(v) = longest path from a root`, counting only lecture-to-lecture edges. An exercise gets `layer = layer(parent)` (it sits beside its lecture, slightly right for flow, +0.4).
- `u = layer * STEP_U` with `STEP_U` = 3 to 4 hexes (about 3.5). Leaves room for one gap hex plus a road.
- `v` (front/back depth): lectures on the main spine alternate small offsets `v = jitter(rng) * 1.2` in range -1.2..+1.2 hexes, low-pass smoothed so the spine meanders (for example `v_i = 0.6*v_{i-1} + 0.4*rand`). Exercises go to `v = parentV +/- 2.5` (alternate sign, or push away from the spine side with more room). Two exercises on one lecture: +2.5 and -2.5. Parallel branches in a layer: order by barycenter of parents (Sugiyama step), then space `v` by 2.5 to 3 hexes.
- Round positions to hex cells; resolve collisions by moving to the nearest free cell at least 2 hexes from other level cells.

**Step 2: landmass field.** For each hex `p` in a bounding box of the anchors padded by `PAD = 4` hexes:
- Skeleton distance `ds(p)` = distance to the nearest point on any graph edge segment or anchor (segment distance in cube-to-pixel space; rough is fine).
- Warp: `p' = p + WARP * (noiseA(p*0.12), noiseB(p*0.12))` with `WARP` about 2.0 hexes (technique 11).
- Island mask: `m(p) = 1 - clamp(ds(p') / Rcoast)` with `Rcoast` about 3.5 hexes along the spine and 3.0 around exercises. Smooth union: use `max`, or for rounder joins `1 - prod(1 - m_i)` (probabilistic OR).
- Land elevation raw: `e0 = 0.55*m + 0.45*fbm(p*0.10, 3 octaves, gain 0.5)`; sharpen with `pow(e0, 1.2)`. Land if `e0 > WATER = 0.38` (tune until land fraction is 55 to 70 percent of the bounding box).
- Force land: all hexes within radius 1 of a level anchor and within 0 of each graph edge corridor are forced land (guarantees reachability).
- Cleanup: flood-fill land from the first anchor; delete land components that are not connected unless they are within 2 hexes of the main component (then bridge them by adding the straight line of hexes). Fill 1-hex lakes unless we want them (keep as water when moisture is high, which gives a pond).
- Size sanity: tiles per level should land at about 10 to 16 land hexes (so a 12-lecture course with 4 exercises is about 160 to 250 land hexes). If the measured count is off by more than 25 percent, adjust `Rcoast` by 0.3 and rerun (at most 3 iterations).

**Step 3: elevation (integer steps for 3D tiles).**
- `h_cont = pow(e0_land_remapped, 1.6)` where the remap sends `WATER..1` to `0..1` (terrace-friendly flat valleys, technique 1).
- Add a ridge component for a few hills only: `0.25 * ridge(fbm(p*0.07))` multiplied by `smoothstep(0.35, 0.7, m)` so ridges stay inside the island (technique 1 ridged noise).
- Quantize: `H = round(h_cont * 4)` giving heights 0..4 (0 = beach/lowland). Enforce that neighbouring land hexes differ by at most 1 step (a relaxation pass: `H[p] = min(H[p], min(neighbors)+1)`, repeated until stable). This keeps slopes tile-compatible.
- Flatten level cells: set `H` of each anchor and its 6 neighbours to the anchor's mean `H` (rounded) so that buildings and flags sit on flat ground. Levels should preferably be at heights 1..2, not on peaks. Roads are routed later, so this stage does not need to pre-carve them.
- Water depth: for water hexes `depth = min(3, distToCoast)` for shading only.

**Step 4: climate fields (smooth).**
- `T(p) = T0 + 0.15 * (v_norm(p) - 0.5) - 0.08 * H(p) + 0.12 * (noiseT(p*0.06))` where `v_norm` is the front-to-back position inside the island in 0..1 (acts as a latitude-like gradient, optionally flip per island). Clamp to 0..1.
- Moisture `M(p) = 0.55 * fbm(p*0.09) + 0.30 * (1 - clamp(distToCoast/6)) + 0.15 * windward(p)`, where `windward` is a simple dot product of the position with a wind direction (rain on one side). Clamp to 0..1. Optional rain shadow: subtract `0.05 * H_upwind`.
- Optionally per-tile jitter +/-0.03 on both.

**Step 5: biome lookup (Whittaker-style, per tile).**
With `T` and `M` in 0..1:
- `H == 0` and adjacent to water: BEACH (or MANGROVE if `T > 0.7 and M > 0.7`).
- `H >= 4` or `T < 0.15`: SNOW/ROCK (bare rock if `M < 0.3`).
- `T < 0.30`: TUNDRA (`M < 0.4`) / TAIGA (`M >= 0.4`).
- `0.30 <= T < 0.60`: GRASSLAND (`M < 0.35`) / TEMPERATE FOREST (`0.35..0.70`) / RAINFOREST-like dark forest (`> 0.70`).
- `T >= 0.60`: DESERT (`M < 0.25`) / SAVANNA (`0.25..0.50`) / TROPICAL FOREST (`> 0.50`).
Smooth the biome map with one majority-filter pass (3x3 hex neighbourhood) so there are no single-tile islands. Biome region boundaries are then visible as bands, which fits the "varying by area" requirement.

**Step 6: roads.** Process edges in order: spine first, then exercises.
- Graph = land hexes. Neighbor cost `c = 1 + 2.5*|dH|`, impassable if `|dH| > 1`, plus 0.5 for forest/swamp biomes, and 0.3 (instead of 1) if the hex already carries a road (so the network merges rather than running parallel). Water: impassable (or allow `+8` bridge cost for water hexes only if the island has to be connected across a strait).
- Heuristic: hex distance. A\* from `anchor_i` to `anchor_j`. Mark path hexes as road and record per hex the set of connected neighbor directions (6-bit mask) for tile selection. Reject paths longer than `3x` the straight-line distance (it means the layout or landmass is wrong; widen the corridor or add a bridge).
- Draw: connect centers of road hexes with a Catmull-Rom spline through the edge midpoints (not the centers, to avoid hex-zigzag), clamped to within the hex. Keep the elevation of the road mesh at the tile height.

**Step 7: decoration and gameplay marks.**
- Vegetation: density field `D = noiseV(p*0.18) + biomeBase`; place a tree where `D > 0.55` and the hex is not road, not within 1 of a level anchor. Cluster size is about 2 to 4 hexes at frequency 0.18. Animals: 0 to 1 per 25 land hexes, from a per-biome table, never on road or anchors.
- Start pointer at the layer-0 anchor; finish flag at the deepest sink.

### 3B. N islands as an archipelago

1. Per island, estimate the radius `R_i = sqrt(landTiles_i / pi) + 1` hexes, where `landTiles_i` is about `12 * levels_i`. Generating the island first (3A needs `T0`, which can be a placeholder; recompute later, or generate the temperature after placement because it only affects steps 4 to 7) gives the actual bounding radius.
2. Choose cluster structure: `K = ceil(N / 3)` (for N from 3 to 8 that gives 1 to 3 clusters). Cluster centers from Bridson Poisson-disk with `r = 18` to 26 hexes in a window sized about `sqrt(N) * 22` hexes.
3. Assign islands to clusters (round-robin, or by course group/semester if known). Initial position = cluster center + jitter `r_cluster = 6 to 10` hexes.
4. Relaxation (about 100 iterations): for each pair, desired gap `g_ij = R_i + R_j + GAP` where `GAP = 3` to 5 hexes inside a cluster (so ships fit and coast waves look good). If the distance is less than `g_ij`, push them apart along the line; add a weak spring towards the cluster center so islands do not drift away.
5. Outliers: pick `ceil(0.15 * N)` islands (1 per 6 to 8 courses) and set their desired gap to the nearest island to `GAP_OUT = 8` to 14 hexes. Ensure at least 1 outlier is visible only if N is greater than or equal to 5.
6. Orientation: keep each island's own left to right axis (the whole UI reads left to right) but rotate each by a small angle `+/-15` degrees, applied at the abstract layout stage rather than as a rotation of the final hex grid (hex grids do not rotate except in 60-degree steps).
7. Temperature: `T_global(x, y) = 0.5 + 0.3 * noise2(x*0.01, y*0.01)` sampled at the island center. `T0_i = T_global + courseThemeOffset` (e.g. -0.15 for "theory-heavy" if desired). Neighboring islands then have similar but not identical climates. Optionally give outliers a more extreme `T0` (+/-0.2) to look exotic.
8. Merge: translate each island's hex dictionary by its integer axial offset into one global map. Fog or mist covers unrevealed or ungenerated areas (already implemented).

Archipelago-level parameter summary: island spacing inside a cluster 3 to 5 hexes of open water; between clusters 15 to 25 hexes centre-to-centre; outliers 8 to 14 hexes from the nearest island; tiles per level 10 to 16 land hexes; level spacing along the spine 3 to 4 hexes; exercise offset 2 to 3 hexes.

## 4. Pitfalls

1. **Noise frequency is in "per hex", not "per map".** Tune frequencies as `1 / wavelength_in_hexes` (0.06 to 0.2 here). The same numbers on a 40-hex and a 200-hex island give different looks, so always scale by hex units, never by normalized map size.
2. **Per-tile independent rolls** (teammate idea) produce speckle. Smooth fields plus a majority filter avoid it.
3. **Levels end up on water, cliffs, or disconnected pieces.** Force-land and flatten around anchors, flood-fill connectivity, and route roads with a hard `|dH| <= 1` limit. Re-run with a tweaked seed offset (`seed + attempt`) if the A\* path is longer than 3x the straight line (cap at 5 attempts).
4. **Determinism.** Everything must derive from the seeded RNG and fixed iteration order (sort keys before iterating a `Map`). Never use `Math.random`, and do not reuse a single noise instance for all fields (visible correlation).
5. **Noise value ranges differ.** `simplex-noise` returns -1..1. Remap to 0..1 before applying the thresholds above, and expect to re-tune thresholds when octave count or gain changes (Red Blob says the same).
6. **Roads on hex centers zigzag.** Smooth the drawn centerline but keep the logical tile-edge mask for tile art. Roads that run along a slope face look wrong: add a slope penalty and forbid steps greater than 1.
7. **WFC cost.** Even a hex WFC with only about 30 tile types times 6 rotations times 5 heights failed regularly at thousands of cells in the cited article, and needed backtracking, local re-solve and a fallback of "mountain tiles hide the seam". If we adopt WFC, solve per island (small), keep roads as fixed cells, and add a fallback.
8. **Too many elevation steps.** More than 4 or 5 integer heights makes slope tile variety (and art cost) explode. Quantize and relax as in step 3.
9. **Source caveats.** Red Blob and Inigo Quilez pages are high quality but written for general use, so all numeric ranges in section 3 are my own starting values, not benchmarks. The hex-WFC article is a single developer's report. The Stalberg claims are unverified.
10. **Level graph quality.** If courses supply a prerequisite graph with cycles or many roots, break cycles (drop the back edge with the lowest index) and add a virtual root before layering. A graph with more than about 4 parallel branches in one layer will make the island wide: cap by wrapping extra branches into the next layer.
11. **Archipelago relaxation can deadlock** with many large islands. Use a max iteration count, enlarge the window by 10 percent every 30 iterations, and re-seed positions if overlaps remain.
