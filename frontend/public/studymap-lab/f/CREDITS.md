
## Level markers (diamond badge, label banner, enter icon, paper sounds)

Ported from Bruno Simon's folio-2025 (https://github.com/brunosimon/folio-2025), MIT licence, Copyright (c) 2025 Bruno Simon:
the InteractivePoints diamond shader and reveal / conceal animation (ui/LevelMarkers.ts), `ui/key-enter.png`
(interactivePointsKeyIconEnter.png) and `sounds/paper-reveal.mp3`, `sounds/paper-conceal.mp3` (his paper/PaperMovement files).
The MIT notice applies to the code; the licence of the two audio samples themselves is NOT verified and must be checked
before any public release. Font: Amatic SC (SIL OFL 1.1) from Google Fonts, linked in studymap-f.html.

## Landing hero labels (src/hero/heroDecals.ts)

The "Log in" / "Sign up" labels reuse the same port of Bruno Simon's folio-2025 InteractivePoints (MIT, Copyright (c) 2025
Bruno Simon): the diamond, label-banner and key-icon shaders, the reveal / conceal / pulse timings and the gsap-style eases
(`elasticOut`, `backIn`, exported from ui/LevelMarkers.ts), and `ui/key-enter.png`. Label and word-mark font: Fraunces
(SIL OFL 1.1) via @fontsource-variable/fraunces.

## Screen transitions (world/Choreo.ts, engine.ts, src/hero/mountHero.ts, src/shell/transitionCover.ts)

Timings and eases follow Bruno Simon's folio-2025 (https://github.com/brunosimon/folio-2025), MIT licence, Copyright (c)
2025 Bruno Simon: the gsap-style `back.out` / `back.in` / `power1.inOut` / `elastic.out` eases (ported in world/Choreo.ts),
the reveal's `back.out` surfacing with a `power1.inOut` camera ease (Reveal.js) for the rising map entrance, the
ProjectsArea `power2.in` shrink and `back.out(2)` grow for trees and houses, the InteractivePoints pulse (short press,
then `elastic.out(1.3, …)`) for a building whose topic was generated, and the diagonal pattern wipe of `Overlay.js`
(progress against distance from a screen corner) for the cover between the landing scene and the map, redrawn here with
Canvas 2D hexagons instead of his pattern texture. No assets were copied.
