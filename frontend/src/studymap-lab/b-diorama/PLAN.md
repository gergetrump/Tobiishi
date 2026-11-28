# Prototype B polish plan

Target look: scratchpad b-desktop.png, b-zoom.png, b-select.png (headless Chrome, dpr 1).

## Visual checklist (final frame must show)
1. Water: teal depth gradient, animated coast foam rings + white shore line, fades into cream.
2. Soft shadows from tiles/trees on tops and on the water (ShadowMaterial catcher).
3. AO (GTAO) darkening tile edges / tree bases, no banding.
4. Tilt-shift blur at top/bottom edges, sharp centre, cream vignette.
5. Mist on locked tiles (grey, soft, not dirty-dark under AO).
6. Labels readable on hover/select/zoom.
7. Sand filler tiles clearly different colour from Probability (tan) course tiles.
8. Roads sit on tile tops and follow hover/select lift.
9. Mobile (390px): selected tile stays visible above the bottom panel.
10. Sharp on retina (composer at devicePixelRatio, not CSS pixels).

## Known issues to fix
- A. Mobile bottom panel hides the selected tile -> camera view offset on select.
- B. Roads static: do not follow hover lift -> per-frame vertex y update while tiles move.
- C. Sand filler vs Probability colour too similar -> retune filler/course tints.
- D. Mist/AO interplay (AO darkens mist sprites) -> check, tune opacity/colour.
- E. Idle cost: cap idle fps (~20), skip render when tab hidden, cap pixel count.
- F. Firefox: composer.setSize(w,h) after makeFx used CSS px (render target created at w*dpr, composer pixelRatio 1) -> low-res AO/blur on dpr>1 screens. Fix with composer.setPixelRatio.

## Firefox audit notes
Claudezilla window was document.hidden (rAF paused, blank canvas), so live Firefox pixels could not be captured; audit-only.

## Results (agent-browser Chrome, dpr 1; screenshots r1..r5 in scratchpad)
1 water/foam PASS | 2 shadows PASS | 3 AO PASS (roads needed vertex normals, fixed in round 2) | 4 tilt-shift/vignette PASS
5 mist PASS (grey, soft; AO leaves it alone) | 6 labels PASS (mobile zoom capped at 1.6x so labels do not flood)
7 filler vs Probability PASS (pale cream vs saturated orange) | 8 roads follow lift PASS (verified by code + hover shot, lift is subtle)
9 mobile select PASS (view offset + 1.6x zoom, tile above panel) | 10 retina sharpness UNVERIFIED (needs dpr>1; fix is in code)
E: idle 20fps, hidden-tab skip, pixel cap 3.2M, PASS (not measured).
Live Firefox could not be compared: Claudezilla window had document.hidden=true (blank canvas, rAF paused).
