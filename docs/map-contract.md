# Map data contract

The hex map engine draws what the app gives it; the React app owns authentication, requests, uploads and progress writes. This document defines the data that crosses that boundary, how it is filled from today's backend, and what the backend would need to add. Statements marked *(unverified)* were not checked against code or a running system.

Code: `frontend/src/map/` (`contract.ts` types, `api.ts` interface, `mapping.ts` pure translation, `realApi.ts`, `mockApi.ts`, `index.ts` factory). The engine keeps an identical copy of the types in `frontend/src/studymap-lab/f-isles/mountTypes.ts`; change both together.

## Types

```ts
type LevelStatus = 'fogged' | 'known' | 'generated' | 'done';
interface MapTopic { id; title; kind: 'topic' | 'exercise'; status: LevelStatus;
  progress?: { reading; answered; total; firstTry; done } }
interface MapIsland { id; title; topics: MapTopic[] }   // island = study group = course
interface MapMember { id; name; avatarUrl?; islandId; topicId: string | null; completedTopicIds: string[] }
interface MapInput { islands; members; selectedIslandId?; interactive?; seed? }
```

| Status | Meaning | Map look |
| --- | --- | --- |
| `fogged` | The topic has no lesson (real client: every topic without a `lesson`). | Under fog, not clickable. |
| `known` | Material or an outline exists, content is not generated yet. Any member may start generation. Only the mock produces it; the real client never does. | Visible outline, not enterable. |
| `generated` | The configuration topic has a non-null `lesson`. | Normal building, enterable. |
| `done` | The **current user** completed it. Status is per viewer: the same topic can be `done` for one member and `generated` for another. | Completed building. |

- Islands keep the backend order of `GET /api/groups` (by name, then ID). Topics keep the owner's saved order; the path runs `topics[i] → topics[i+1]`.
- `MapMember.id` is the Cognito subject. A person in several groups appears once **per island**, so the unique key is `(islandId, id)`.
- `topicId` is where the avatar stands: the member's most recently completed topic; `null` means the island's arrival area.
- `avatarUrl` is a JPEG data URL from the profile document, or absent (the app shows its fallback avatar). The mock uses small SVG data URLs.
- `progress` is optional. The real client sets it only for the current user's `generated` chapters with a reading percent above 0, as `{ reading: percent / 100, answered: 0, total: 0, firstTry: 0, done: false }` (the engine then draws the ring and card bar from `reading`). A `done` chapter needs none. `MapMember.reading` (optional, `{ topicId: 1..100 }`) holds each member's reading percent; the engine ignores it, the avatar cards and the jump menu show it. The overall course reading of a member is the average over the course's generated (or done) chapters of 100 if completed else the reading percent.
- A newly created group has no topics until the owner configures them; the engine must accept an island with an empty `topics` list.

## MapApi

`createMapApi()` returns one shared instance per page: the mock when the URL has `?mock=1` or the build sets `VITE_MAP_API=mock`, otherwise the real client. `subscribe(listener)` delivers a fresh `MapInput` after changes made through the same instance (upload, completion, generation, profile, create/join). Changes by other members are only seen on the next `loadMap()`; there is no push channel.

| Method | Real backend today |
| --- | --- |
| `currentUserId()` | `GET /api/me` → `sub` (or an injected `getSubject`, e.g. the claim the app already holds). |
| `loadMap()` | `GET /api/groups`; per group `GET /configuration`, all pages of `GET /members?after=`; per member `GET /members/{sub}/progress`. That is 2 + pages + members requests per group, with no batching. |
| `listMaterials(islandId)` | `GET /api/groups/{id}/materials`. |
| `uploadMaterial(islandId, file, onProgress, {kind, requestId})` | Direct-S3 flow (below), then one `GET /materials` to return the new row. |
| `getTopicLesson(islandId, topicId)` | `GET /configuration`, the topic with its `lesson` (rejects when it has none). Feeds the lesson reader. |
| `listPublicGroups()` | `GET /api/groups/public` → `[{id, name, description\|null, member_count, joined}]`. 404 or 501 (backend not deployed) rejects with `PublicGroupsUnavailable`; the UI shows "no public groups available yet". Non-members see only the member count. |
| `leaveGroup(groupId)` | `POST /api/groups/{id}/leave` (204; 409 for the owner, 404 for a non-member). Deletes the leaver's progress and notes in that group; the UI confirms first. Reloads the map. |
| `deleteGroup(groupId)` | `DELETE /api/groups/{id}` (204; owner only: 403 for a member who is not the owner, 404 for a missing group or non-member). Removes topics, progress, notes and memberships; uploaded files become inaccessible. 404/405/501 reject with `OwnerControlsUnavailable` ("Not available on this server yet."). Reloads the map. |
| `setGroupOpen(groupId, open)` | `PUT /api/groups/{id}/open` with `{"open": true\|false}` (204; owner only, same errors and fallback). Lists or unlists the group in Discover for everyone; existing members stay. `StudyGroup.openJoin` mirrors `open_join` of `GET /api/groups` (absent counts as closed). |
| `joinPublicGroup(groupId)` | `POST /api/groups/{id}/join` (204; 404 if not joinable), then the map reloads and the shell focuses the new island. |
| `requestGeneration`, `getGenerationJob` | No backend. Reject with `NotImplementedInBackend` (`feature`, `proposedEndpoint`); the UI shows "not available yet". |
| `markComplete(islandId, topicId)` | `PUT /api/groups/{id}/topics/{topic}/completion` (204). |
| `setReadingProgress(islandId, topicId, percent, {keepalive?})` | `PUT /api/groups/{id}/topics/{topic}/reading` body `{"percent": 0..100}` (204, member only, the server keeps the maximum). The map state is updated and subscribers notified at once (no reload). 404, 405 and 501 (older backend) are ignored silently and stop further requests this session; 429/503 and network errors reject so the reader retries later. The reader debounces (about 4 s after the last change, at most one request per chapter per 4 s, backoff 20 s after a failure) and flushes with `keepalive` on close, on `visibilitychange` to hidden and on `pagehide`. Percent only increases; a completed chapter counts as 100 and is not sent. `loadMap()` reads `reading` from the same per-member progress response (`{completed_topic_ids, reading: {topic: percent}}`; absent on an older backend means none). The mock stores it per member and topic; `?mockReading=unavailable` behaves like the older backend. |
| `getProfile`, `putProfile` | `GET`/`PUT /api/me/documents/profile` with `revision`; `displayName` and `picture` (JPEG data URL, at most 120 000 characters to be shown to others) are read from and merged into the document, other fields (bio) are kept. Stale revision → 409. |
| `listGroups`, `createGroup(name)` | `GET`/`POST /api/groups`. `GET` items carry `open_join: bool`. |
| Open groups (backend) | `GET /api/groups/public` → `[{id, name, description, member_count, joined}]`; `POST /api/groups/{g}/join` and `/leave` (204; leave is 409 for the owner); owner only: `PUT /api/groups/{g}/open` `{open: bool}` and `DELETE /api/groups/{g}` (204; 403 `Only the owner can ...` for other members, 404 for non-members). Deleting does not remove S3 objects. |
| Reading progress (backend) | `PUT /api/groups/{g}/topics/{t}/reading` with `{"percent": 0..100}` (204; members only, 404 for non-members or an unknown topic, 422 for non-integers, out-of-range values, booleans and extra keys). Monotonic: the stored value is the maximum ever sent. `GET /members/{sub}/progress` additionally returns `reading: {topicId: percent}` (configured topics with percent > 0). Independent of completion. |
| Lesson import (backend) | `PUT /api/groups/{g}/topics/{t}/lesson` (lesson/2 JSON, <= 400 KB, 204) and `DELETE` on the same path (204); owner only (403 for members, 404 for non-members or an unknown topic); 422 with a message list for invalid bodies. Does not bump the configuration revision; a configuration `PUT` keeps lessons by topic id. Schema in `backend/app/lesson_import.py`. |
| `acceptInvite(token)` | `POST /api/invites/accept` with `{token}` and the Cognito **ID** token (email check). |

Authentication stays client-side (Amplify). The real client takes an optional `request` function, defaulting to `api()` in `src/api/client.ts`, which attaches the session token.

### Topic status (real client)

`deriveTopicStatus` in `mapping.ts`: `done` if the current user completed the topic, `generated` if the configuration topic has a lesson (`topic.lesson` is neither absent nor null), otherwise `fogged`. Uploads, completions by other members and topic position no longer matter. The seeded lesson object (`lesson` inside each topic of `GET /groups/{id}/configuration`) is what the lesson reader renders. Every configured topic is `kind: 'topic'`; the backend has no exercise levels yet. The mock keeps a mix of generated, known and fogged topics: uploading a lecture lifts the first fogged topic to `known`, and a generation job lifts its topic to `generated` after about 3 s (only generated mock topics have a lesson).

## Community ships

Community-published standalone dashboards appear as ships sailing around the island of their course; opening one shows the dashboard in a sandboxed frame.

- Manifest: `GET /community/manifest.json` (same origin, no auth, fetched at runtime by `MapApi.listCommunityDashboards()`). Shape: `{"dashboards":[{"id","title","description","course","author","status","entry","version"}]}`. Any failure (network, status, content type, bad JSON, 4 s timeout) means no ships and no error message. Entries that are not well formed, repeat an id, or have an unsafe `entry` are dropped.
- Matching: a dashboard's ship sails around the island whose title equals `course` (case-insensitive, trimmed). No matching island means no ship. One ship per dashboard. The ships are set when the map mounts (`MountOptions.community`); a later manifest change needs a remount.
- Engine: `MapEvent` gains `{ type: 'shipSelect', shipId, dashboardId }`, emitted on click, tap or keyboard activation of a community ship. Ordinary note ships keep their note card. Each community ship has a focusable pennant chip that follows it (`ui/ShipTags.ts`) with a tooltip (title, "Community upload · status"). The ship follows a loop around the island's land outline (`Ships.makeOrbit`), kept clear of other land, with ships of one island spread around it.
- Entry rule (`isSafeCommunityEntry`): the path must start with `/community/`, must not start with `//`, and must contain no `..` (also percent-encoded), backslash, control character or scheme.
- Shell: `CommunityView` is a full-page overlay (Back button, Escape, solid top bar) holding `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer">` with no `allow-same-origin`, `allow-top-navigation`, `allow-forms` or `allow-popups`. It shows the title, author and status, a loading state, "Shared by another student; opens in a sandbox." and "Open in a new tab" (only for a safe `/community/` entry). A refused entry, a 404/410 on a HEAD request, a network failure or no load within 12 s shows a friendly message with "Try again". The labels are hidden while Discover is on.
- Mock (`?mock=1`, dev builds only): `mockCommunity.ts` has two dashboards for the mock course "Introduction to Algorithms" whose pages are inline `srcDoc` documents; the real client never sets `srcDoc`.

## Upload paths

| | Group materials (direct S3) | Course-scoped knowledge pipeline |
| --- | --- | --- |
| Routes | `POST /api/groups/{g}/materials/uploads` `{request_id, filename, kind: lecture\|exercise\|exam, size_bytes}` → presigned S3 POST; browser posts the file; `POST …/uploads/{id}/complete` | `POST /api/groups/{g}/courses/{c}/materials/uploads` with `Idempotency-Key`, `{filename, document_type, origin, byte_size, sha256}` → signed S3 PUT; `POST …/materials/{id}/complete`; then `/batches` review and publish |
| Limits | 50 MiB, PDF signature checked on completion | 50 MiB / 500 pages; checksum-bound |
| Needs | Group membership | A course in the group (one per group), origin labels, SHA-256 in the browser |
| Result | Row in the group explorer, queued job; **not processed** until assigned to a course (`POST …/courses/{c}/materials/{id}/assign`) | Processed into knowledge-graph proposals |
| Used by | `GroupMaterials.tsx` and the map client (shared helper `src/api/groupMaterials.ts`) | `features/knowledge/GraphPreview.tsx`, shown only when `VITE_PREVIEW=true` |

The map client uses the direct-S3 group path because it is what the current app ships, needs no course or origin labels at drop time, and is already live-tested up to 50 MiB (ROADMAP). Moving drops onto the course-scoped path (or assigning them afterwards) is a decision for the generation phase.


## Lesson shape ("lesson/2", additive)

The reader (`LessonReader`, `LessonQuiz`, `LessonRich`) renders every field below when present and works unchanged with lessons that only use the original fields. Types: `TopicLesson` in `frontend/src/features/groups/GroupConfiguration.tsx`.

- Lesson: `summary`, `sourceMaterialId?`, `sourcePage?`, `sections[]`, `check?{question, answer}`, `questions?[]`, new optional `goalMinutes` (int, shown as "Reading goal: ~N min"), `keyFormulas` (string[] of TeX, shown as a strip above the sections), `glossary` (`{term: {text}}`; whole-word, case-insensitive occurrences in section text and callouts become buttons with a popover, Escape closes it; text inside math is skipped).
- Section: `title` (unique; Ask AI notes match on it), `pages?`, `body` (plain text, `\( \)` inline TeX), `takeaway?`, `equation?` (TeX), `sourcePage?`, new optional `gist` (lead line, at most 400), `why` ("Why it matters", at most 1200), `callouts[] {kind: example | trap | deeper | steps, title?, body}`. `example` is a boxed worked example, `trap` a warning "Common trap", `deeper` a collapsible "Go deeper", `steps` an ordered list (each body line is a step; leading numbers or bullets are stripped). Other body types use blank lines as paragraph breaks.
- Question: `id`, `prompt`, `explanation?`, new `kind` (`mcq` default, or `num`), new optional `hints` (up to three, revealed one at a time). `mcq`: `options[2..6]`, `correctIndex`, optional `wrong[] {index, msg}` (feedback for that wrong option after checking). `num`: `answer` (number), `tol` (absolute, default 0.01), `unit?`.
- The mock's "Sorting" lesson (Introduction to Algorithms) uses every field; the Analysis lessons use only the original fields.

## Proposed backend extensions

Proposals only; none of these exist.

1. **Per-topic status.** Optional: an explicit `status: 'fogged' | 'known' | 'generated'` on each configuration topic, to bring back `known`. Today `generated` means "has a lesson".
2. **Source materials per topic.** A topic ↔ material link (`topic.material_ids[]`, set at upload or by the lecture processor), so `known` means "a lecture for this topic is uploaded" and uploads can target a topic.
3. **Generation trigger and job polling.** `POST /api/groups/{g}/topics/{t}/generate` with `Idempotency-Key` → `202 {job_id}`; `GET /api/groups/{g}/generation-jobs/{job_id}` → `{status: queued|running|succeeded|failed, progress?, error?, topic_id}`. Same lease/retry pattern as the existing processing and research jobs. Repeating the trigger while a job runs returns the running job.
4. **Permission rule.** Any current group member may trigger generation of a topic that is `known` (unfogged but not generated). `fogged` topics need material first; `generated` topics need an explicit regenerate (owner or reviewer, to be decided). Non-members get 404 as elsewhere.
5. **Generation output.** Reuse the prototype's `lesson/1` schema (`frontend/src/prototype/api/types.ts`: chapters of `lesson` blocks and question sets). Every block and question carries provenance `{material_id, page, quote?}` (the existing `SourceRef` has `img`, `page`, `label`; add `material_id`), plus `model`, `prompt_version` and `generated_at` on the lesson, so quality can be evaluated against the source later. Output should go through the existing review flow before members see it *(the review/publish coupling is a proposal)*.
6. **Chapter-level completion** (reading percent is built, see `setReadingProgress`; answers are still open). The avatar tag wants "X % of this chapter". Today only completed topic IDs exist. Needs per-member, per-topic progress (`reading`, `answered`, `total`, `firstTry`, matching `MapTopic.progress`), ideally returned in bulk: `GET /api/groups/{g}/progress` for all members in one call, which also removes the per-member request fan-out in `loadMap()`.
7. **Current vs. last topic.** `last_topic_id` is the most recently *completed* topic, so a member who opened topic 5 still stands on topic 4. Decide whether the map needs a separate `current_topic_id` (last opened) for "where my friends are now"; v1 uses `last_topic_id`.
8. **Exercise levels.** Topics need a `kind` (`topic` / `exercise`) once the exercise processor places exercise levels.

## Not verified

- The real client has not been run against the testing backend (no credentials were used); request shapes are taken from `backend/app/routes/groups.py`, `materials.py`, `material_uploads.py`, `profile.py` and `main.py`, and from the existing frontend calls.
- Load time of `loadMap()` for large groups (one progress request per member).
- That the engine renders SVG data URLs as avatar textures (mock only).
