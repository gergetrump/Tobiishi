# Prototype D: illustrated top-down town map

## Tech choice
Canvas2D, painted once into one large offscreen-resolution canvas (RES=2, ~3000x2600), shown inside a
CSS-transformed "world" div. Pan/zoom is d3-zoom on the container (only a CSS transform changes, so it is
smooth). DOM overlays: SVG highlight ring + prerequisite roads, lantern glows, hand-lettered label banners.
Why: the look is a painted illustration (hundreds of overlapping outlined blobs), which Canvas2D does cheaply
and deterministically (seeded). three.js adds nothing for a flat top-down map. SVG would be thousands of nodes.

No external art assets were downloaded (the `google` search script was down: "service did not start"), so
everything is procedural; CREDITS.md says so. Techniques: domain-warped hex lookup (simplex-noise) so tile
borders become organic territories; box-blurred colour map for soft biome blending; union-of-circles canopies
with ink outline pass + highlight pass; hip roofs drawn in rotated local space with tile rows.

## Elements in the reference and how they are reproduced
1. Tree canopies: 5-7 overlapping circles, ink outline #1b2412 (outline pass = same circles grown by 1.6px),
   dark #2f5a22, mid #4d7f2e, light #8cb04a, highlight #b9d466 blobs offset up-left, leaf dabs, soft drop shadow.
2. Terracotta roofs from above: rotated rect, two slopes (north #b24a28, south #d2663a), tile rows (lines +
   staggered ticks), light ridge #e8935a, ink eave outline #3a1a10, timber wall strip #7a5a3a, chimney, shadow.
3. Round stone tower with red conical roof (mastered tiles): grey #8a8f86 body with brick ticks and windows,
   roof wedges #c4572f / #a9421f, cap.
4. Cobblestone / dirt paths: ink edge, light stone edge #c9c2b0 with edge stones, dirt #d9c391, cobbles
   #d3c8a8/#c2b68f with thin dark strokes; unpaved = plain dirt with specks; wandering Catmull-Rom curves.
5. Grass: base #7a8f3d (course tints), mottled blobs #8da448 / #5f7a2e, tufts.
6. Shoreline: ink silhouette outline, stone rocks #a6a59c/#7c7b74 with ink outline along the whole coast.
7. Water: #3f7ea3, deep #2f6485, light #6aa4c0, shallows band, ripple arcs, shadow under land.
8. Wooden pier (planks #8b6b45, gaps #4a3420, posts) and boats (#7a4a2a, ink #2c1a0e).
9. Comic ink outlines everywhere: ink #1b1612, 1.5-2.5px.
10. Props: crates, barrels, fields with furrows, bushes.

## Study-map mapping
tile = organic territory (warped hex); course = grass tint + banner colour; mastery = empty field -> cottage ->
village -> tower; locked = dark dense forest + fog; frontier = lantern with glowing pulse; prerequisite = path,
cobbled+stone edged when the prerequisite tile is mastered, dirt when started, faint worn trail otherwise.

## Visual checklist
1. Hex grid not visible as hexes; territories read organic.
2. Canopies dense, outlined, with highlight blobs.
3. Roofs terracotta with ridge + tile rows, from above.
4. Cobbled paths with stone edges between tiles; paved ones differ from dirt.
5. Grass mottled, not flat.
6. Stone shoreline with outline around the island, water blue with ripples.
7. Pier and boats visible.
8. Mastery progression readable (field/cottage/village/tower); locked = dark forest/fog.
9. Frontier lantern glow.
10. Labels legible banners, long titles fit.
11. Click/hover works, panel shows title/prereqs/levels; mobile sheet does not hide tile.
12. No console errors; 390px layout OK.
