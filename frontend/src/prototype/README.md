# Study prototype (standalone frontend)

A self-contained version of the study experience: the course map and the lesson view you reach from it. It runs on dummy data behind a typed API adapter, so the design can be iterated on without the backend, and the real endpoints can be swapped in one at a time.

It is two extra pages next to the app. The login app (`index.html`, `src/App.tsx`) is untouched.

| Page | Entry | What it is |
|---|---|---|
| `/prototype.html` | `src/prototype/map/main.tsx` | React page: island map, progress rings, "next up" dock |
| `/prototype-lesson.html?lesson=<id>` | `src/prototype/lesson/main.js` | Lesson view: outline, pacer and clock, question sets, tutor, slides |

Run it with `npm run dev` in `frontend/` and open `/prototype.html`.

## The API adapter (`api/`)

Everything the two pages need goes through `StudyApi` in `api/index.ts`; the shapes are in `api/types.ts`.

| Method | Used for |
|---|---|
| `getIsland()` | levels (topic and exercise) in display order, with prerequisites |
| `getLesson(lessonId)` | lesson content (`lesson/1`): chapters, lesson blocks, question sets |
| `getProgress()` | per-level reading and question progress for the map |
| `loadLessonState` / `saveLessonState` / `resetLessonState` | learner state for one lesson |
| `askTutor(request, signal)` | streamed tutor reply (`delta`, `done`, `error` events) |

`api/mock/` implements it with in-memory content (`island.ts`, `lessons.ts`) and `localStorage` for learner state. To use the backend, export a different `StudyApi` from `api/index.ts`, or replace individual methods. The shapes are a proposal and should be reconciled with `backend/app/schemas.py` as it fills in.

## Replacing the map

`map/MapView.tsx` takes `island`, `progress` and `available`, and emits `onOpen(levelId)`. Nothing else depends on how it draws, so a different renderer (canvas, WebGL, SVG art) can replace it without touching the lesson view or the API. `map/layout.ts` only provides default positions.

## Lesson view

`lesson/engine/` is plain ES modules that render into the markup in `prototype-lesson.html` and talk to the API through `engine/store.js` (state) and `engine/tutor.js` (tutor). It is isolated on its own page because it registers document-level listeners; mounting it inside a React tree would leak them on every navigation. Converting it to components is possible later, one module at a time.

Authored lesson HTML may use `$tex$` math (KaTeX), `<aside class="trap">`, `<div class="example">`, `<ol class="steps">` and `<details class="deeper">`. Question types: `mcq`, `predict`, `num`, `table`, `reveal`, `own`. Solutions, hints and wrong-answer messages are only rendered after an attempt.

## Not included yet

- Tutor edits to lesson material (the tutor only answers and hints).
- A PDF source viewer: slides open as images; the PDF.js dependency is available for a viewer later.
- Backend persistence, authentication and group membership.
