# Study-book reader: wiring the glow, progress line and island tile

New pieces (all additive, nothing imports them yet):

| File | What |
| --- | --- |
| `frontend/src/shell/skyPalette.ts` | `skyPhase()`, `skyPalette(phase, scheme)`: the map's 240 s day loop as colours (no three.js) |
| `frontend/src/shell/TimeGlow.tsx` (+ `timeGlow.css`) | fixed full-screen glow, CSS gradients plus an optional tiny WebGL2 shader; exports `useColorScheme()` |
| `frontend/src/features/groups/ScrollProgressBar.tsx` | 2px reading-progress line, `useScrollProgress()` |
| `frontend/src/features/groups/IslandTileButton.tsx` | top-left glass tile with the seeded island and a "Back to map" label |
| `frontend/src/features/groups/studybook.css` | `.studybook` scoped tokens (light and dark), `.studybook-surface`, styles of the progress line and tile |

`node frontend/src/shell/skyPalette.parity.mjs` checks that the colour copy still matches
`studymap-lab/f-isles/core/DayCycles.ts` and prints the ink/glow contrast. Run it when the day presets change.

## 1. LessonReader.tsx

```tsx
import TimeGlow from "../../shell/TimeGlow";
import ScrollProgressBar from "./ScrollProgressBar";
import IslandTileButton from "./IslandTileButton";

// inside the component
const scroller = useRef<HTMLElement>(null);

return (
  <div className="studybook" /* data-theme="light|dark" optional override */>
    <TimeGlow />
    <ScrollProgressBar scrollerRef={scroller} />
    <IslandTileButton groupId={groupId} onBack={onClose} label={closeLabel} />
    <section className="level-view" ref={scroller} aria-labelledby="level-title" onKeyDown={...unchanged}>
      <div className={sourceOpen ? "level-spread has-source" : "level-spread"}>
        <article className="level-reading sb-reserve-top">
          {/* the <div className="lesson-bar"> with the "Back to map" button is deleted */}
          <p className="section-label">{groupName}</p>
          ...
```

- `.studybook` is `position: absolute; inset: 0` (the old root `.level-view` filled the positioned parent the same way),
  so the parent keeps working. It is an isolated stacking context; no ancestor between it and the page may have a
  `transform`, `filter` or `contain` (that would turn the fixed glow, bar and tile into box-relative elements).
  `.shell-page` has none.
- `ScrollProgressBar` takes the reader's scroll container, not the window. If the section can be remounted, pass the
  selector instead: `scrollerRef=".level-view"`.
- Keep `label={closeLabel}` so the aria-label stays the host's wording; the short label on narrow screens is
  `shortLabel` (default "Map").
- Use `useColorScheme()` (exported from `TimeGlow.tsx`) if another component needs the scheme in JS; CSS does not
  need it (see below).

## 2. CSS

- `studybook.css` is imported by `ScrollProgressBar` and `IslandTileButton`; nothing to add to `main.tsx`.
- `.studybook .level-view { z-index: 1; background: transparent; }` already lets the glow through (`landing.css`
  paints `.level-view` with `var(--paper)`).
- Reserved space for the tile: add `sb-reserve-top` to `.level-reading` (`padding-top: 6.5rem` plus the safe-area
  inset, only at <= 1100px; above that the centred 68ch column never reaches the tile). On <= 800px the tile is
  ~74 x 68 px at (14, 14), so the title starts at ~124px.
- Retire `.lesson-bar`: delete `.lesson-bar { margin-bottom }` and `.lesson-back` (landing.css ~775) and the mobile
  `.lesson-bar { position: sticky; ... }` block (~1074-1081). Keep `.lesson-block, .lesson-outline, .level-reading h1
  { scroll-margin-top: 4rem }`; raise it to `6.5rem` only if anchored scrolling should clear the tile.
- Scheme: light is the cream/dawn default. Dark applies from `prefers-color-scheme: dark`, or
  `data-theme="dark"` on `.studybook` or `<html>`; `data-theme="light"` forces light. Inside `.studybook` the app
  tokens `--paper*`, `--ink*`, `--rule`, `--accent` and the `--glass-*` tokens follow the scheme, so existing rules
  keep working. Hard-coded colours in reader components stay light and need tokens.
- Z-index scale: glow 0, content 1, margin cards 2, progress bar and tile 20.
- Callouts and cards that want the glass look: `className="studybook-surface"` (border, blur, shadow, near-opaque
  fallback without `backdrop-filter`).

## 3. Behaviour notes

- The glow follows the map's loop (`Date.now()/1000/240 % 1`), so it matches the map when you leave the page.
  `?t=0.25` pins the phase (same parameter as the hero), for screenshots and tests.
- Shader: one WebGL2 context, ~20 fps, half resolution; stops while the tab is hidden and under
  `prefers-reduced-motion` (one static frame); without WebGL2 the CSS gradient is shown and updated about once a
  second. The context is released on unmount.
- The progress line writes `--p` directly on the bar (no React render per scroll); `aria-valuenow` updates only when
  the rounded percentage changes.
