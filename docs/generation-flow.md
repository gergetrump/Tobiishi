# Generation flow (map → section content)

How a member turns a `known` topic into generated content from the map, what the UI expects from the API, and what the pipeline must record so generation quality can be reviewed later. Code: `frontend/src/shell/slots/GenerationLayer.tsx` and `frontend/src/shell/slots/generation/`.

## Statuses

| Status | Meaning | Map |
| --- | --- | --- |
| `fogged` | The topic probably exists; no material for it yet | under fog, not tappable |
| `known` | Material for the topic is uploaded (e.g. slides of lecture N); nothing generated | building visible; tap offers "Generate this section" |
| `generated` | Content exists for the whole group | lit building; tap opens the lesson |
| `done` | Generated and completed by the viewer | as generated, with a full ring |

Any current member may generate a `known` topic. The content is generic for now (the same for every member); personalisation comes later.

## User flow

1. Tap a `known` topic. A card anchored above the building (`projectToScreen("topic", …)`) shows the title, "Material is ready, this section has not been generated yet." and "Generate this section". The engine's own card (bottom left) still opens too; it reads "Not generated yet".
2. Generate → `api.requestGeneration(islandId, topicId)` → poll `api.getGenerationJob(jobId)`: first poll after 0.7 s, then ×1.5 up to 5 s; a polling error doubles the delay, four in a row show the job as failed.
3. States in the card: requesting, queued ("Waiting for a free generator…", indeterminate bar), running (percentage when `progress` is given), ready, failed (message + "Try again"), unavailable. The button stays disabled while a job runs.
4. The job is independent of the card: closing it (×, Escape, tapping another topic) keeps the job, shown as a chip in one row at the top between the cog and the zoom buttons (scrolls sideways when full). A chip flies to the topic and reopens the card. Ready chips go away after 8 s, failed ones stay until dismissed or retried.
5. When new map data shows the topic as `generated`, the engine flips the building, the slot fires `tobiishi:unfog` and plays a short default highlight. The map data is the truth: a job whose topic already shows as generated is finished, whatever the last poll said.
6. Tap a `generated`/`done` topic: the engine card's button emits `topicOpen` → `onOpenLesson` (the shell's lesson page).

## Unfog event contract

```ts
window.addEventListener("tobiishi:unfog", (e: CustomEvent<{ islandId: string; topicId: string }>) => { … });
```

- Fired on `window` once per topic whose status changes from `fogged`/`known` to `generated`/`done` between two `MapInput`s, at the moment the slot receives the new input (the same render in which `MapScreen` calls `handle.update()`). It fires for jobs started by anyone (another member, another tab), not only for jobs of this client. Not fired for the first input or for topics that are new in an input.
- `cancelable: true`: a transitions lane that plays its own animation calls `e.preventDefault()` to skip the default highlight (a ring that widens once at the topic's anchor point; a static glow with `prefers-reduced-motion`). The engine's own badge reveal (the port of Bruno Simon's folio InteractivePoints in `f-isles/ui/LevelMarkers.ts`) plays anyway on the status change.

## Opening a lesson

Tapping a `generated` or `done` topic (`topicOpen`) calls the shell's `onOpenLesson(islandId, topicId)`. The shell shows `views/LessonView.tsx` as a full page over the map: it loads the topic through `MapApi.getTopicLesson` and renders the shared `features/groups/LessonReader` (quiz, margin AI tutor, PDF source pane). "Mark complete" calls `MapApi.markComplete`, so the map refreshes at once; Back or Escape returns to the map. In the real client a topic is `generated` only when it has a lesson, and `known` never occurs; the generation card therefore offers "Generate" only in mock mode (`canGenerate`).

## Backend expectations

- Real backend today: `requestGeneration` / `getGenerationJob` reject with `NotImplementedInBackend`. The card says "Generation isn't available on the server yet." and that the material is kept; no chip, no broken state.
- Proposed endpoints (see `docs/map-contract.md`, "Proposed backend extensions" 3 and 4): `POST /api/groups/{g}/topics/{t}/generate` → `202 {job_id}`, idempotent while a job runs (a second member attaches to the same job; the mock does this); `GET /api/groups/{g}/generation-jobs/{job_id}`.
- After a job succeeds, the real client must call its internal `changed()` (as `markComplete` does) so `subscribe` delivers the new map; a slot cannot push data into the map.
- Missing for "everyone sees progress": a member only sees jobs their own client started; other members see the result when their map reloads. Needed: running jobs in the map data (e.g. `topic.generation: {job_id, status, progress}`) or a group-wide job list, plus some push or periodic refresh of `loadMap()`.

### Mock switches

`?mock=1` runs the full flow (3 s job). `&mockGeneration=fail` makes the first job of each topic fail halfway (a retry succeeds); `&mockGeneration=unavailable` rejects like the real backend. `&mockReset=1` starts from the seed.

## What the pipeline must record per generated section (evaluability)

One record per generation run of one topic, kept even when the run fails validation, so quality can be compared across models and prompt versions:

| Field | Purpose |
| --- | --- |
| `run_id`, `group_id`, `topic_id`, `job_id` | identity; one topic can have several runs (retries, regenerations) |
| `requested_by`, `requested_at`, `started_at`, `finished_at` | who triggered it, queue time and run time |
| `status` and `error` | `succeeded`, `failed`, `rejected` (validator) with the reason |
| `model` (exact id), `provider`, sampling parameters | reproduce and compare |
| `prompt_version` (hash or tag of the prompt template), `schema_version` | which instructions produced it |
| `source_materials[]`: `material_id`, file name, page numbers used, extracted-text hash | what the model saw; the scope the validator checks against |
| `input_tokens`, `output_tokens`, cost estimate | budget |
| `validator`: version, result (`passed` / `LessonRejected` message), counts (citations checked, quotes matched, region-only citations) | automatic grounding check (`validate_lesson` on the backend branch) |
| `output` | the `LessonDraft` as produced, before any edits |
| `published_revision` | which version members saw (if output goes through the review flow) |
| `feedback[]` per section: `member_id`, `section_index` (or stable section id), `rating` (thumbs up/down), `flags` (`wrong`, `unclear`, `not_in_slides`, `too_long`), optional comment, timestamp | member signal for later review |
| `review[]`: reviewer, rubric scores (below), notes, timestamp | owner evaluation |

### Minimal evaluation workflow

1. Sample N generated sections (e.g. 20) across topics, models and prompt versions; oversample sections with thumbs down or flags.
2. For each sampled section open the cited pages next to it: does every quote appear on the cited page (the validator checks this automatically) and does the cited page actually support the claim (manual)?
3. Score a short rubric, 1–3 each: grounded (no claim beyond the slides without saying so), correct, adds value beyond the slide (examples, the why), questions are self-contained and answerable, appropriate length.
4. Record scores in `review[]`; compare averages per `model` and `prompt_version`. A spreadsheet export of the records is enough at first; no dashboard needed.

## Schema alignment: backend `LessonDraft` vs prototype `lesson/1`

Read from `feature/study-material-generation` (`backend/app/lesson_schemas.py`, `backend/app/services/lessons.py`, `Citation` in `backend/app/schemas.py`) at commit `8969ede`; that branch is in progress, so this may change.

| Area | Backend `LessonDraft` | Prototype `lesson/1` | Mismatch |
| --- | --- | --- | --- |
| Identity | no id, `title` only | `id`, `title`, `schema: "lesson/1"` | backend has no schema tag or id in the document (expected from storage) |
| Structure | flat `sections[]` + lesson-level `assessment[]` | `chapters[]` with `n`, `h`, `plannedMin`, `optional`, holding `lesson` blocks and `qset`s | no chapters, no time budget (`plannedMin`, `goal.coreMinutes`), no optional parts |
| Text | `Section.body` (plain text, max 12000) | `LessonBlock.html` (trusted HTML with `$tex$`) | format: plain text vs HTML; whether math markup is allowed is not stated in the backend |
| Provenance | `Citation{source_id: UUID, quote, region?}`; `source_id` is "an uploaded page" | `SourceRef{img, page, label, kind?}`, one per block | backend cites a page UUID with quote/region, the prototype a page image and number; neither has `material_id` + page number directly; questions carry citations only in the backend |
| Terms | `Section.terms[{term, meaning}]` | `glossary` record (`var` / `term`, `concept`) and `concepts{title, hue}` | backend has no symbol/variable distinction and no concepts |
| Callouts | `callouts[{kind: why / watch_out / exam_link, text, citations}]` | `why`, `gist` fields; `<aside class="trap">` inside HTML | similar idea, different place |
| Questions | `kind: recall / calculation / explain / multiple_choice`, `difficulty 1–3`, `choices`, `answer`, `explanation` | `type: mcq / predict / num / table / reveal / own`, `lvl 1–5`, free-form `q` payload, `uses` block ids | different type sets and difficulty scales; backend has no tolerance for numbers, no `uses` links, no table type |
| Run metadata | none in the schema | none | `model`, `prompt_version`, `generated_at` are needed somewhere (record above) |
| Notices | `notices[]` | none | prototype has nowhere to show them |

Consequence: the lesson reader cannot render a `LessonDraft` directly; either the backend emits `lesson/1` or an adapter maps sections → one chapter each, `body` → escaped HTML, citations → `SourceRef` (needs page number and image per `source_id`), questions → `mcq`/`reveal`.

## Not verified

- Real backend: nothing; the endpoints do not exist. The refresh after success relies on the real client calling `changed()` (not implemented).
- Two different members (two accounts) generating the same topic: only the mock's attach behaviour was exercised (a second `requestGeneration` while a job runs returns the same job).
- A topic removed while its job runs (the mock cannot remove topics): by code the card closes and the chip reads "Topic removed"; not seen in a browser.
- Touch devices, Safari, Firefox; screen readers (the card status is a polite live region, chips are labelled buttons).
