# Study-book reader: layout, progress and formula hover

Builds on `docs/studybook-wiring.md` (glow, progress line, island tile). All of it lives in `frontend/src/features/groups/`.

## Components

| File | What |
| --- | --- |
| `LessonReader.tsx` | Root `.studybook`; wires `TimeGlow`, `ScrollProgressBar`, `IslandTileButton`, `StudyBookShell`, `FormulaHoverCard`; owns the quiz-progress listener |
| `StudyBookShell.tsx` | Layout state: docked panel, rail, overlay panel, drawer; `[` hotkey; focus trap; renders `OutlineRail` |
| `OutlineRail.tsx` | Rail of numbers (roving tab stop, arrows/Home/End, hover card with the key formulas on the `ƒ` button) and the outline panel (title, percent, goal, key formulas, sections, questions, footer with "Mark complete") |
| `useReadingProgress.ts` | Read / current / percent, persisted |
| `FormulaHover.tsx` | `useGlossaryMarks`, `useGlossaryWords`, `FormulaHoverCard` (the one shared card) |
| `LessonMath.tsx` | `GlossaryMarkContext`, `markSymbols()`: marks symbols of rendered KaTeX |
| `studybookLayout.css` | All styles of the above (scoped under `.studybook`) |

## Layout

- >= 1100 px: panel docked (300 px) or collapsed to the rail (56 px); choice kept in `localStorage` key `tobiishi.studybook.rail` (`open` | `rail`).
- 801-1099 px: rail only; the chevron or `[` opens the panel as an overlay (modal, scrim, Escape).
- <= 800 px: no rail; floating "Outline" button opens the drawer (focus trap, Escape, focus returns to the button); the tile hides while it is open.
- Reading column: `--sb-prose` (42rem, about 68ch) plus `--sb-margin` (19rem) for `.lesson-margin` (AI notes, derivation form, insights). Below 801 px the margin goes under the text.
- Hotkey `[` toggles the panel (ignored in inputs). Escape order: hover card, then drawer or source pane, then the reader.

## Reading progress

- Key `tobiishi.reading.v1:<user>:<groupId>:<topicId>`, value `{"read": ["s:<section title>", "questions"], "quiz": false}`. `<user>` is the Cognito `sub`, `anon` without a session.
- A section is read when about 60% of it (or of the viewport, for a taller one) was in view, or when it was scrolled past. Current = last item whose top is above 30% of the viewport; the first at scroll 0, the last at the bottom.
- Per entry `data-state` is `current` | `done` | `later`; a checkmark shows for read entries. "Mark complete" is separate (backend, unchanged).
- Questions entry: done when `lesson-quiz-progress` says so, or (until the quiz emits it) when every question fieldset of the shown set contains `.quiz-correct`.

## Event for the quiz (WP3)

`LessonQuiz` should dispatch, from any element inside its tree (it must bubble):

```ts
element.dispatchEvent(new CustomEvent("lesson-quiz-progress", { bubbles: true, detail: { done: true } }));
```

`done: true` means every rotated set was answered correctly at least once. The reader latches it and stores it. Exported names: `QUIZ_PROGRESS_EVENT`, `QuizProgressDetail` (`LessonReader.tsx`).

## Formula hover

- `useGlossaryMarks(glossary)` maps normalised symbol text to the glossary key; `LessonMath` reads it from `GlossaryMarkContext` and, after KaTeX renders, adds `.tm[data-g]`, `role="button"`, `tabindex` (0 for the first occurrence per equation, -1 for the rest) and `--hue` to symbols with an entry. Keys such as `P`, `\theta`, `w_i`, `\hat y` match (Greek commands map to the glyph KaTeX renders; subscripts match base plus subscript).
- `useGlossaryWords(glossary)` is the `decorate` function for plain text: whole words, case-insensitive, as `<button class="tm tm-word" data-g>`. Single letters and keys with `\ _ ^ { }` are symbols and are not matched in prose. It replaces `useGlossary` in the reader.
- `FormulaHoverCard`: one `position: fixed` card (`.sb-tip`) with a 3px top border in the term's hue (`--v1`..`--v12` by base letter), term and kind (`symbol` | `term`), the entry text via `RichText`, an arrow, flips below when there is no room above. Opens on hover, focus, tap; closes on Escape, blur, scroll, tap elsewhere. Render it outside `GlossaryMarkContext.Provider`.
- A live region repeats the card text for symbols (KaTeX hides its visual copy from assistive technology).
- `useGlossary` / `GlossaryTerm` in `LessonRich.tsx` and the `.glossary-*` CSS are now unused by the reader; remove them with the callout restyle.

## What WP3 must do

- Keep the markup hooks: `.lesson-callout`, `.lesson-block`, `.lesson-quiz fieldset`, `.quiz-correct`, `.lesson-margin`, `.lesson-insight`, `.key-formulas`.
- Use `.studybook-surface` for glass and the `.studybook` tokens (`--sb-*`, `--glass-*`, `--v1`..`--v12`); do not hard-code light colours.
- Emit `lesson-quiz-progress` from `LessonQuiz`.
- Remove the old glossary popover code and CSS.
- Buttons need `.studybook.studybook .x` (two classes) to beat `.landing button:hover:not(:disabled)`.
