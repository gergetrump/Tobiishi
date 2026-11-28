# Prototype E: illustrated parchment map

## Tech and why
SVG in React 19 (one sheet SVG, filters for paper/coast/ink) inside CSS 3D layers (desk plane > pan/zoom div > tilt div).
- SVG filters (feTurbulence + feDiffuseLighting, feDisplacementMap, blur+threshold "metaball" coast) give the hex grid an organic
  coastline and painted look with no raster assets; every element stays crisp and clickable.
- CSS `perspective() rotateX(~42deg) rotateZ(-3deg)` on the sheet; d3-zoom drives a 2D translate/scale wrapper so pan/zoom is
  identical in tilted and flat mode (browser hit-testing handles the 3D projection).
- Pictorial landmarks are drawn procedurally in SVG (original code, no third party art). Fonts: Google Fonts link (IM Fell English SC,
  IM Fell English, Cinzel; OFL). Web search tool was unavailable, so no external asset packs are used (see CREDITS.md).
- Technique credit: Azgaar-style paper filter idea (MIT), implemented from scratch.

## Reference inventory (colours by eye)
1. Wooden desk, warm oak grain, #6b4426 / #8a5a33, dark vignette.
2. Props at edges: brass compass (#b8923f), magnifier (brass ring, glass), leather books (#5a3220, #7a4a2a), quill (grey-white).
3. Perspective-tilted parchment sheet, #e6d3a3 with fibres, darker burnt edges #a8824a, stains, creases/folds, torn irregular outline, drop shadow.
4. Ornate double border: thick outer ink line + thin inner line (#5a3d22), tick band between, corner flourishes, centre ornaments.
5. Title cartouche in top margin, big serif caps; small subtitle; scale bar with alternating segments.
6. Compass rose (cream + ink, red north), small N.
7. Land: olive/sage green wash (#a9b46a, #c9bc7c ochre, #8fb08c), mottled, ink contour line on coast, thin brown boundary lines between regions.
8. Sea/river: desaturated blue #7eaebd with pale shallows, ripple lines, ships (cream sails), serpent/dragon mark.
9. Pictorial landmarks: red-roof (#b5472f) cream-wall houses, towers with green/teal spires, castle/cathedral, tiny mountains (#b7a483/#8c7a5c), conifer forests (#3f6b3a), broadleaf clumps.
10. Hand-lettered labels: serif caps, brown ink #3b2614, light halo.
11. Glowing cyan route lines (#7fe8f5 glow, white core) on the recommended path.
12. Brown dashed roads between landmarks (prerequisites).
13. Large spaced capitals region labels (courses).
14. Faint sketch lines / ink-wash fog for undiscovered (locked) areas.

## Mapping
topic = landmark by mastery: locked fog+dashed sketch+"here be dragons"; 0 frontier faint sketch with glow; <.3 hut; <.6 houses;
<.85 village+church; >=.85 castle/cathedral. Course = coloured region (blur+threshold of its hexes, displaced) with spaced-caps label.
Prereq = dashed road; recommended next step = glowing cyan road. Sea around with ships, rose, scale bar, cartouche "Study Map".

## Visual checklist (final render must satisfy)
1. Tilted sheet on wooden desk with perspective (top smaller).
2. Desk wood grain visible, dark vignette.
3. At least 3 props (compass, magnifier, book/quill) at edges in tilted view.
4. Parchment paper texture, burnt edges, stains/creases.
5. Irregular torn edge.
6. Double border with corner flourishes.
7. Title cartouche "Study Map".
8. Compass rose.
9. Scale bar.
10. Hex grid not visible: organic coast and wobbly region boundaries.
11. Three course regions with distinct colours and big spaced-caps labels.
12. Pictorial landmarks growing with mastery (hut -> castle).
13. Locked topics fogged with sketch lines / dragons mark.
14. Tiny mountains and forest tufts.
15. Blue sea with ships.
16. Dashed brown roads for prerequisites.
17. Glowing cyan recommended path.
18. Hand-lettered topic labels legible when zoomed.
19. Flat view button works; pan/zoom works in both.
20. Click -> panel (side / bottom sheet) with title, prereqs, levels; selection stays visible on narrow.
21. No console errors; long title does not overflow.

## Result after 8 render rounds (e-round1..8 in the scratchpad)
PASS 1 tilt (rotateX 44) | PASS 2 wood grain + vignette | PASS 3 props: compass, books, quill, magnifier (mostly cropped at phone width)
PASS 4 paper fibres/stains/creases | PASS 5 torn edge | PASS 6 double border + corner flourishes | PASS 7 cartouche (long title shrinks)
PASS 8 compass rose | PASS 9 scale bar (small, hard to read) | PASS 10 hexes invisible, blobby coast | PASS 11 three coloured regions, spaced caps (placed in the sea beside each region, not on it)
PASS 12 hut -> houses -> village -> castle/cathedral | PASS 13 fog + dashed sketch + dragons | PASS 14 mountains and forests | PASS 15 blue sea, ships
PASS 16 dashed roads (faint) | PASS 17 glowing cyan path | PASS 18 labels legible when zoomed (tiny at fit) | PASS 19 flat toggle, pan/zoom
PASS 20 panel / bottom sheet, selection stays visible | PASS 21 no new console errors
Known gaps vs reference: buildings are small schematic icons, not detailed engraved illustrations; no train/bridge detail beyond one small bridge;
terrain is mottled colour rather than hand-painted hills; far less visual density.
