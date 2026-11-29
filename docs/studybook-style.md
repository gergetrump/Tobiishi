# Study-book style: glass callouts, quiz card and margin threads

Applies to the lesson reader text components. Everything is scoped under `.studybook` (see `studybook-wiring.md`);
outside it the plain app tokens keep working.

## Files

| File | What |
| --- | --- |
| `features/groups/studybookGlass.css` | kind and status tokens, shared glass box |
| `features/groups/lessonRich.css` | callouts (example, trap, deeper, steps), takeaway, key formulas, glossary |
| `features/groups/lessonQuiz.css` | self-check card, option rows, numeric row, hint ladder, feedback |
| `features/groups/lessonMargin.css` | AI note threads, ask / derivation panel, Ask AI button, note highlights |

## Tokens (all follow `color-scheme`, via `light-dark()`)

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--sbg-fill` | cream .76 | navy .74 | glass fill (base) |
| `--sbg-fill-solid` | `#fffaf2` | `#141828` | opaque base for inner rows and the no-blur fallback |
| `--sbg-example` / `-trap` / `-deeper` / `-steps` | `#0f6a5f` `#9a4208` `#553aa6` `#17617c` | `#62d4c0` `#ffb27a` `#c6adff` `#84cbe8` | kind colour: edge, badge, 10% tint |
| `--sbg-takeaway` | `--sb-accent` | `--sb-accent` | takeaway, key formulas, quiz card |
| `--sbg-ok` / `--sbg-bad` | `#1a6340` / `#a1281c` | `#7fd4a3` / `#ff9d90` | quiz states |
| `--sbg-tone-0/1/2` | green, accent, violet | lighter variants | margin thread and highlight colours |
| `--sbg-on` | `#fff8f0` | `#1a0f0d` | text on a solid status or accent fill |

No pure black or white is used.

## Glass rules

- A glass box is `border: 1px solid var(--glass-edge)`, fill `color-mix(in srgb, var(--kc) 10%, var(--sbg-fill))`,
  `backdrop-filter: var(--glass-blur)`, soft shadow and a 4px left edge in `--kc` (the kind colour).
- Fills never go below .70 opacity behind text (the tint raises it to about .76).
- Without `backdrop-filter` (`@supports not`) the fill becomes the solid base at 94% plus an 8% tint.
- Information is never colour alone: kind badge text, the trap warning sign, state icons (check, cross, exclamation) and the
  "Takeaway" and "Explanation" labels carry it too.
- `deeper` stays a native `<details>`: Enter and Space toggle it. Empty bodies render the heading only (`.callout-empty`).
- Reduced motion: chevrons, row transitions and the loading skeleton are switched off.

## Quiz

`LessonQuiz` renders a collapsible card (the chevron button toggles the form, `aria-expanded`). Option rows are the real
radios stretched over the row; the A/B/C letter, a check or cross mark and the border show selected, correct and wrong after
checking. The numeric row has a unit chip; hints are `Hint n/N` pills with step dots; a wrong choice shows its `wrong[]`
message in a feedback box, then the explanation box; the score is a pill.

### Event `lesson-quiz-progress`

Dispatched on the quiz root (`<section aria-label="Self-check">`), bubbles, whenever an answer is checked: "Check answers"
(every question of the shown set) and "Check this answer" (one numeric question).

```ts
detail: { answered: number; correct: number; total: number; done: boolean }
```

- `total`: number of questions in the lesson (not the set of three shown).
- `answered`: distinct questions checked at least once, across "Try again" rotations.
- `correct`: distinct questions answered correctly at least once.
- `done`: `correct === total`, i.e. every question of the lesson was answered correctly at least once.

```ts
quizRoot.addEventListener("lesson-quiz-progress", event => console.log((event as CustomEvent).detail));
```

## Margin threads

Each saved note is a glass card with a numbered, tone-coloured badge, an "AI" chip, the section title, the heading, the
quoted excerpt, the model answer (rich text) and a collapse button (local state only). The text highlights and the
"Note n" chips share the tone colour. The ask form (also used for equation derivations) shows a loading skeleton and an
error box. There is no delete, edit or undo (no backend for them).

## Contrast (worst case over all 101 sky phases and the three glow colours, ink composited on the glass)

| Text | Light | Dark |
| --- | --- | --- |
| Callout body ink | 11.1 | 9.8 |
| Callout badge text (small caps) | 5.6 | 5.6 |
| Quiz prompt / option ink | 12.0 | 10.7 |
| Quiz muted (letters, unit chip, labels) | 4.5 | 5.3 |
| Quiz feedback ink | 10.3 | 8.6 |
| Margin ink | 11.1 | 9.8 |
| Margin muted (quote, section, label) | 4.6 | 5.5 |
| Note highlight (ink on tone over the glow, no glass) | 6.1 | 4.7 |

Computed from `skyPalette()` colours, not from screenshots; the shader may differ slightly from the palette.
