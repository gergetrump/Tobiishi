# Work log

## 2026-11-28 — Agent guidance

Owner: Codex

- Added `AGENTS.md` and `CLAUDE.md` to describe the MVP scope and agent workflow. The original per-task log convention was later simplified to this shared file.
- Checks: reviewed the repository contents and confirmed the instruction files existed.
- Open: FastAPI, Cognito, PostgreSQL, S3, Bedrock, and React were recommendations, not implementation decisions.

## 2026-11-28 — Commented project scaffold

Owner: Codex

- Added commented backend and frontend placeholders, `docs/knowledge-item-rules.md`, `docs/island-level-rules.md`, `.env.example`, and `.gitignore` to show the proposed MVP structure.
- Checks: verified placeholders contained no application implementation; parsed Python placeholders as empty syntax trees and the frontend package manifest as JSON.
- Open: dependencies, tooling, environment variables, and database migrations remain to be implemented.

## 2026-11-28 — Reset graph implementation

Owner: Codex

- Restored `.gitignore`, `README.md`, backend placeholders, package metadata, migration README, and knowledge item rules to the last commit; removed the uncommitted graph implementation and test. This returned the repo to the scaffold while retaining the separately requested instruction to avoid overengineering.
- Checks: `git diff --exit-code HEAD -- .gitignore README.md backend docs/knowledge-item-rules.md` and `git diff --check` passed. Confirmed temporary environment and test caches were removed.
- Open: graph details, labels, links, and embeddings remain to be discussed before implementation.

## 2026-11-28 16:34 — Use one shared work log

Owner: Codex

- Consolidated the substantive task history into this file, updated `AGENTS.md` and `CLAUDE.md`, and removed the per-task log files and template. This keeps the short project log in one place.
- Checks: `git diff --check` passed; confirmed `docs/worklog.md` is the only work log file and the active instructions no longer reference the removed directory or template.
- Open: none.

## 2026-11-28 — Invite links, group roster and persistent sessions

Owner: Codex

- Added seven-day, single-use study group links, optionally restricted to a verified email. Added group-only display name and photo visibility. The existing ID-based API remains compatible.
- The React app preserves invitations through account creation, restores Cognito sessions from browser storage, refreshes expiring tokens, and clears the session on sign-out. Updated the frontend and backend guides.
- Updated the FastAPI group routes, PostgreSQL migration 004, API Gateway routes and frontend account and group screens. Reviewed the Terraform plan and deployed the testing backend at `ddc12f8`.
- Checks: six PostgreSQL-backed tests, Vite build, Terraform validation and whitespace checks passed. A simulated UI test covered invite retention, token refresh, reload and sign-out. Live synthetic accounts verified email restrictions, one-time redemption, roster names and photos, and denial after membership removal.
- Open: A real sign-up and email delivery check is still pending. Invite links are shared by the owner.

## 2026-11-28 — Account onboarding and invite handoff

Owner: Codex

- Enabled Amplify's SRP auto sign-in after email-code confirmation in the frontend account screen. An interrupted verification can fall back to normal sign-in while keeping the invite.
- Required a nonblank display name to finish the app's profile step. Bio and photo stay optional. The profile and group roster use the same default avatar when no photo is present.
- Kept the incoming invite through onboarding. The group screen accepts it after the first profile save, focuses the joined group and opens its member list. Existing complete profiles can continue to accept an invite explicitly.
- Checks: Vite production build and Git whitespace check passed. Simulated UI test covered code confirmation and auto sign-in, required name, optional fields, placeholder, invite redemption and group focus.
- Open: Live verification-code delivery still requires a team-controlled inbox.

## 2026-11-28 — Relax shared demo password policy

Owner: Codex

- Set an eight-character minimum with no required character mix in the shared Cognito pool and aligned the signup and reset forms in both environments.
- Reviewed and applied a Terraform plan that updated only the existing user pool. No account migration was required. A temporary Cognito account accepted eight lowercase characters and rejected seven. The local build and Terraform validation passed.
- Promoted just the policy and form patch to production independently of the testing feature history.

## 2026-11-28 — Open fresh invites directly

Owner: Codex

- Start invite redemption when the signed-in profile already has a saved display name. When a name is missing, explain the profile requirement and label the action Save and join study group.
- Updated the account workspace, profile prompt, group screen and frontend guide. The API still handles eligibility and one-time redemption.
- Checks: Vite production build, Git whitespace, and simulated new and returning user invite journeys passed.

## 2026-11-28 — Document objective graph retrieval

Owner: Codex

- Added an objective knowledge graph section to `README.md` with the agreed retrieval flow, preserving the requested wording and order. Marked it as planned behavior because the repository is still a scaffold.
- Added the proposed frontend interface to `README.md`, explicitly marking it as a proposal owned by the frontend teammate.
- Files: `README.md`, `docs/worklog.md`.
- Checks: reviewed the Markdown heading and fenced text block; confirmed the flow matches the requested wording and order. `git diff --check` passed.
- Open: remaining backend design decisions and implementation. A teammate summary will be requested after the design interview.

## 2026-11-28 — Objective knowledge graph team summary

Owner: Codex

- Delegated a plain-language feature summary to an agent, reviewed the draft, and added a README link so teammates can find the agreed behavior and technical rationale.
- The summary distinguishes existing infrastructure on the remote branches from planned graph work, records frontend ownership, and explains PostgreSQL/pgvector and RDS choices.
- Files: `docs/objective-knowledge-graph.md`, `README.md`, `docs/worklog.md`.
- Checks: reviewed the agreed decisions and existing remote infrastructure; verified Markdown fences, local links, the exact retrieval flow, and the repository source reference. Whitespace checks and `git diff --check` passed.
- Open: validate processing runtime, model choices, network/IAM access, search quality, and MCP authentication against the existing infrastructure before implementation.

## 2026-11-28 — Backend runtime evaluation

Owner: Codex

- Delegated an independent comparison of Lambda, managed containers, a hybrid deployment, and EC2, then reviewed and saved the evaluation and linked it from the feature summary.
- The recommendation retains Lambda for the incremental MVP, with bounded asynchronous PDF jobs. It identifies Fargate as the strongest alternative and keeps asynchronous chat versus streaming as an explicit open product choice.
- Files: `docs/backend-runtime-evaluation.md`, `docs/objective-knowledge-graph.md`, `docs/worklog.md`.
- Checks: reviewed the recommendation against the agreed scope, current repository definitions, and official AWS documentation, including Python Web Functions preview status. Markdown fences, local links, repository references, whitespace, and `git diff --check` passed.
- Open: choose chat transport and measure PDF processing, research latency, recovery, and database pressure before selecting the final processing runtime. No deployment change selected or applied.

## 2026-11-28 — Implement objective knowledge graph backend

Owner: Codex implementation agent; review by Codex

- Created `feature/knowledge-graph` in an isolated worktree from current `origin/testing` at `0e4b3d3`, retaining the existing Cognito, FastAPI/Lambda, RDS, S3, group membership, and deployment patterns.
- Carried over the reviewed feature summary, runtime evaluation, README additions, and their work log entries without replacing teammate changes.
- Scope: backend PDF ingestion, reviewed source-backed graph changes, publication, hybrid retrieval, bounded Bedrock research, and optional read-only MCP. Frontend implementation is owned by the teammate.
- Implemented migration 008 (pgvector/source pages/review batches/items/citations/typed links/publications/leased jobs), strict source-only multimodal Bedrock generation and semantic duplicate comparison, direct checksum-bound S3 upload, revisioned member review/atomic publication, hybrid retrieval, and bounded graph→source→AWS-web research with transient job polling. Existing group uploads wait for explicit course/label assignment; new course creation permits one per group without deleting existing data.
- Extended only backend APIs/services/tests/docs, Terraform pipeline networking/IAM/PrivateLink/minute schedule, Linux Lambda dependency packaging and pgvector CI. Reused existing Cognito/RDS/S3/Lambda resources. Frontend remains teammate-owned. The parent agent’s designated helper added the optional read-only MCP adapter, resource-bound Cognito verification, OAuth metadata/challenges and signed-token tests.
- Final review added retrieval of related and recent earlier draft items, allowing relationships across PDF pages before the first batch is published. A two-page ingestion-to-publication regression covers that behavior. Added safe local configuration examples.
- Integrated concurrent testing work through `9c0ab13` and the subsequent `1393852` and `b57ac09` documentation updates: preserved group configuration, the material explorer, direct staging uploads and S3 category notifications. Renumbered the graph migration after teammate migrations 005–007, preserved their API routes and CORS, and prevented deletion of assigned course source PDFs. Preserved the canonical root MVP roadmap and its AGENTS/README links, and recorded backend implementation as in review rather than deployed.
- Checks: root independently ran all 60 tests against a fresh disposable PostgreSQL 16 + pgvector 0.8.7 database on Python 3.13: all passed without skips (4.6 seconds), including the merged material explorer/direct-upload tests, source-retention checks, and migrations 001–008. Coverage includes real migrations/application-role publication, atomicity/concurrent replay/stale revisions, source/task identity, hybrid retrieval, PDF native/scanned rendering and cross-page links, AWS adapters, checkpoint retries, semantic draft matching, bounded graph/source/web research, ephemeral private jobs, and signed-token MCP access. Host syntax compilation and whitespace checks passed. CI run 46177538648 passed all 60 tests on Python 3.12, Linux Lambda packaging and native import/render smoke, and Terraform formatting/init/validation after the concurrent upload integration. The resolved Terraform configuration also passed local mirror-backed init/validate without accessing state or AWS. Packaging passed hard Lambda size checks with a 37.06 MiB Linux ZIP (97.59 MiB extracted) and validated all five bundled AWS SDK service models offline.
- Review: PR #2 targets `testing`; the feature branch preserves concurrent teammate code and documentation. PR #1 was superseded while refreshing an inconsistent hosted mergeability status; neither PR was merged.
- Final verification: CI on `d4e8577` passed both backend checks and Cognito/hosting validation. The hosted PR still reported a conflict while `origin/testing` was an ancestor of the head and GitHub’s generated merge tree matched the head exactly; this hosted status needs confirmation before merging.
- Open: validate account model access/quotas, PrivateLink/IAM, S3 browser upload, representative course/scanned PDF quality, retrieval latency/cost and target-client Cognito MCP OAuth before deployment activation. MCP uses an explicit optional resource-bound OAuth configuration and trusted public Cognito signing keys; it is disabled until configured. No frontend implementation, infrastructure apply, live model call or production promotion was performed.
## 2026-11-28 — Study group configuration

Owner: Codex

- Added separate Profile and Study groups views. In the group view, owners can edit the group name, description, and course topics. Members can read the saved configuration.
- Added PostgreSQL migration 005, membership-scoped GET and owner-only PUT routes, and the configuration form. Topic UUIDs and revision checks support future concurrent editing and AI proposals.
- Checks: seven PostgreSQL integration tests passed, including member read access, owner-only writes and stale revision conflicts. The Vite build, Terraform validation, whitespace check and simulated tab, invite and owner form checks passed.
- Reviewed the testing Terraform plan. It adds two API routes and their invoke permissions, and updates the existing Lambda packages.
- Testing deployed backend revision `179876c` and applied database migration 005. Live synthetic accounts confirmed the saved name, description and topic UUID, stale-write rejection, member read access, and outsider denial.

## 2026-11-28 — Retire the Cognito group display

Owner: Codex

- Confirmed the API uses Cognito for user identity and PostgreSQL for study groups, invitations and permissions. Removed the legacy Cognito group label from the account screen and updated the backend, Cognito and deployment docs.
- The existing AWS demo group was retained to preserve its assignments. No backend or Terraform changes were required.
- Checks: reviewed group authorization and token consumers. The frontend build and Git whitespace checks passed.

## 2026-11-28 — Group materials explorer

Owner: Codex

- Added the study group Materials view, configured topic list, categorized PDF uploads, shared file explorer, signed downloads, and uploader-only deletion.
- Updated material metadata and job state using PostgreSQL migration 006. Scoped S3 delete access to the API role and materials prefix. Route new object notifications through the existing worker by category, with processing placeholders.
- Checks: nine backend tests, Vite build, Terraform validation, Git whitespace, and a simulated explorer upload and delete passed. Reviewed the testing Terraform plan before applying.
- Testing deployed backend revision `c1da338` and migration 006. Live synthetic accounts verified all three categories, cross-account listing and byte-for-byte downloads, outsider and non-uploader denial, S3 deletion, idempotent retries, and invalidation of issued download URLs after deletion. CloudWatch recorded an S3-triggered worker event for each category.

## 2026-11-28 — Larger PDF uploads with progress

Owner: Codex

- Raised the app's PDF limit to 50 MiB through scoped direct-to-S3 uploads and server-side finalization. Added migration 007, staging cleanup, testing CORS and copy-event routing. The legacy binary endpoint remains compatible.
- Added the file-size error at selection and transfer progress, verification and success states in the Materials view.
- Checks: ten backend tests, Vite build, Terraform validation, Git whitespace and simulated progress and oversize feedback passed. Reviewed the testing Terraform plan before apply.
- Deployed backend revision `d1dfc44` and migration 007. Live synthetic accounts confirmed 50 MiB direct S3 upload and browser CORS, rejection one byte above the limit, idempotent finalization, group visibility, downloaded size and cleanup.

## 2026-11-28 — Refresh the MVP status and roadmap

Owner: Codex

- Updated the main MVP document and root README pointer. Recorded verified testing capabilities, the placeholder worker, missing MVP slices, acceptance criteria, and AWS options for extraction and generation.
- Checked testing health and readiness, reviewed worker and feature stubs, and verified the EU Nova Lite profile reports ACTIVE from Ireland. Reviewed official AWS documentation for Converse, Nova document input and asynchronous Textract.
- Open: implement the lecture worker first, then verify approved model invocation and provenance with a synthetic PDF. This task only changes documentation.

## 2026-11-28 — Plan the course island processors

Owner: Codex

- Renamed the root source of truth to `ROADMAP.md` and updated links in the agent instructions and READMEs.
- Documented lecture pages, exercise prerequisite placement and detached supplemental levels, and island-wide exam walkthroughs. Processor implementation remains open.
- Checked relative Markdown links and Git whitespace.

## 2026-11-28 — Plan group progress and peer help

Owner: Codex

- Updated `ROADMAP.md` with per-level assessments, individual group progress, completion badges, and avatar interactions for finding peer help. Implementation remains open.
- Checked Markdown links and Git whitespace.

## 2026-11-28 — Resolve knowledge graph PR documentation conflicts

Owner: Codex

- Merged current `testing` at `08d0f98` into `feature/knowledge-graph`, preserving its renamed `ROADMAP.md`, island pipelines, assessments, badges, and peer-help plans.
- Resolved README and roadmap conflicts while retaining the graph retrieval flow, teammate summary, frontend ownership, and graph backend review status. Preserved both branches' shared work log entries.
- Checks: Markdown links/fences, preservation of both roadmap additions, absence of conflict markers, and `git diff --check` passed. Confirmed this synchronization changes documentation only; backend and frontend code are unchanged.
- Open: verify the pushed PR mergeability status and CI; deployment remains separate.

## 2026-11-28 — Rebuild the hex study map as a 3D archipelago

Owner: Claude

- Added `frontend/studymap-f.html` and `frontend/src/studymap-lab/f-isles/`: a three.js (WebGPU with WebGL2 fallback, TSL) hex map with a looping day/night cycle, coloured shadows, fog and bloom, animated shoreline water, drag-to-pan with inertia, zoom (default zoomed out), per-tile hover bob (tile, building, trees and road rise together), houses for levels (big = topic, small = exercise, state shown by tint, lit windows and flags), roads on each hex with plank bridges at height steps, drifting ships carrying student notes, ambient audio with an empty music playlist slot, and a loading ring with automatic reveal (no click to start).
- Large-map handling: chunked instanced decor with frustum culling and per-chunk level of detail, a camera-following grass field that fades out with zoom, shadows disabled when zoomed far out.
- The example map (`data/exampleMap.ts`, seeded, ~190 tiles, 14 levels) uses the prototype's Island/Level/LevelProgress shapes. Map generation (spline roads between levels) is the next task.
- Checks: strict `tsc --noEmit` with a scratch config is clean; `npm run build` passes (the lab page is only served by the dev server, as for the earlier lab designs); browser screenshots at several zooms and times of day, narrow phone width with very long text, hover lift and drag pan verified with synthetic pointer events; no console errors. Real-GPU frame rate was not measured (headless runs at the 60 fps vsync cap).
- Open: ambient sound clips are not shipped (licence unclear), so the map is silent until files are added to `frontend/public/studymap-lab/f/sounds/`; music tracks go in `public/studymap-lab/f/music/` and `playlist.json`; credits still to be added; earlier lab designs (b, d, e) left untouched.

## 2026-11-28 — Hex map: water rebuild, weather, performance

Owner: Claude

- Work now lives on `feature/hexmap-isles` (agents used short-lived worktree branches, merged back; tag `hexmap-water-v1` marks the previous custom water shader).
- Water rebuilt as a seabed plane plus one transparent surface: foam mask (shore line, thin tapered strokes travelling in towards the land, gentle rings around boats, rain splashes, ice) over a blurred copy of the scene below; foam also casts shadows onto the seabed. Boat wakes behind boats are intentionally not drawn yet.
- Weather ported: year cycle, weather properties (rain timing, wind, clouds, electric field), wind-driven grass, rain/snow streaks, wind lines, leaves, lightning, and a temporary weather group in the debug bar (`?rain=`, `?snow=`, `?wind=`, `?lightning=`, `?year=`).
- Performance: cheaper blur loops, pixel budget with adaptive resolution, parallel shader compile during loading. Verified in headless Chrome only; Firefox load time on a visible tab still to be confirmed.
- Checks: strict `tsc --noEmit` (scratch config) clean after each merge; screenshots at several times of day and with forced rain; no console errors in headless Chrome.
- Open: Firefox timing, snow ground layer (skipped), ambient sound files and music tracks, credits.

## 2026-11-29 — Hex map: level badges and progress rings

Owner: Claude

- Replaced the plain text chips with hand-drawn style diamond badges (`L<n>` topics, `E<n>` exercises, numbered per kind in course order; `LEVEL_NUMBER_BASE` in `ui/LevelMarkers.ts`, currently 1) and a progress ring per house (SVG overlay: glowing yellow fill, grey translucent blurred remainder with a solid edge, open at the bottom, animated). Hover expands the badge into a black banner `<percent>% : <TITLE>` (nowrap, ellipsis, opens towards the side with room) and shows an enter glyph; Enter opens the hovered (else selected) level through `onOpen` (ignored in inputs/buttons/links; locked levels just open the card). Locked levels are grey. Markers hide beyond `MARKER_MAX_ZOOM` (0.6) unless hovered, off-screen, or while dragging.
- Public `Ui` API: `setProgress(progress, available?)` (live update, recomputes unlocks), `rebuild(world)` (after map regeneration), `onSound` hook. `AudioSystem.playUi("hover" | "select")` synthesises short WebAudio tones (respects mute); wired in `main.ts`.
- Files: `f-isles/ui/LevelMarkers.ts` (new), `ui/Ui.ts`, `audio/Audio.ts`, `main.ts` (one line), this log. Generator untouched.
- Checks: strict `tsc --noEmit` (scratch config) clean; `npm run build` passes; headless Chrome with WebGPU: screenshots at desktop and 360 px width with 0/50/100 % and locked levels, a very long title, 14 levels on screen, hover banner on top of neighbouring badges, markers hidden when zoomed far out, Enter calls `onOpen`; no console errors.
- Open: building tint/windows (`Buildings.ts`) do not update on `setProgress` (needs a rebuild of the world); sounds only judged by code, not by ear; badge font is a system handwriting stack (no font shipped); overlapping rings between very close levels not specially handled.

## 2026-11-29 — Hex map: course-driven generator and slider panel

Owner: Claude

- Research (`docs/hexmap-generation-research.md`) judged the teammate's notes (`frontend/MAP_GENERATION_NOTES.md`): island size from topic count, assets from biome and elevation, roads as an overlay and start/finish marks are valid; a single level chain and per-tile biome rolls are weak; elevation must come before climate and biome.
- Added `f-isles/data/generateMap.ts`: per course a level graph (lectures left to right with meandering depth, optional exercises branching off a lecture), a landmass grown around that graph, integer elevation with steps of at most one, smooth temperature and moisture fields, a biome table (new `sand` and `snow` biomes), A* roads, then an archipelago arrangement (clusters, gaps, one outlier from 5 courses). Deterministic from the seed.
- Added `ui/MapControls.ts`: course-count slider and seed (regenerate by reload, state kept in the query string) and one progress slider per course (updates rings, cards and unlocks live through `ui.setProgress`). Merged the UI branch (diamond badges, rings, hover banner, sounds).
- Checks: strict `tsc --noEmit` (scratch config) and `npm run build` pass; the generator was run headless for 1 to 12 courses and several seeds (tile counts 15 to 19 per level, biome mix varies per island); screenshots in headless Chrome with WebGPU showed the islands, roads, ring fill and badges.
- Open: house tint, windows and flags do not follow live progress (Buildings is built once); a live rebuild instead of a reload on course changes; legibility of locked badges at small zoom; start pointer and finish flag; level spacing tuning (about 15 to 19 tiles per level, target 10 to 16).

## 2026-11-29 — Hex map: Bruno-style in-scene level markers and flat progress rings

Owner: Claude

- Replaced the DOM/SVG badges with in-scene markers (`ui/LevelMarkers.ts`). The diamond shader, label banner, enter-key icon and reveal/conceal animation are ported from Bruno Simon's folio-2025 `InteractivePoints` (MIT); the two paper sounds and the key icon are copied from his repo (credits in `public/studymap-lab/f/CREDITS.md`). Font: Amatic SC via a Google Fonts link in `studymap-f.html`.
- Badges are numbered per course (L1.. / E1..), white diamond with a thick black edge as in the reference, enter glyph and black banner (`<percent>% : TITLE`) on hover, drawn on top of foliage.
- The progress ring is one flat shader lying on the tile (track and fill share the same band, so the fill is flush), depth-tested so houses hide the back part, gap facing the camera, glowing yellow fill, translucent grey track with a solid soft border.
- Decor: level tiles get bushes only and their neighbours no trees, so the ring stays visible.
- Checks: strict `tsc --noEmit` (scratch config) clean; screenshots in headless Chrome with WebGPU of idle, hover (banner open) and partial progress (live slider).
- Open: the sounds were not listened to; the licence of the two audio samples is unverified (do not ship publicly until checked); the banner does not flip to the left near the right screen edge; Amatic SC needs network (fallback font otherwise); `Ui.rebuild` is untested with the new markers.

- Follow-up (same day): marker text is now drawn at 2x to 8x the earlier resolution (label canvas 128 px high, number textures 512 px, shared per distinct text, mipmapped and anisotropic), titles are capped at 36 characters, pure black and a slightly over-1 white. The ring fill uses the map's reveal glow (`ctx.reveal` colour and intensity, so it follows the day cycle) with a crisp band edge and a squared falloff halo; the grey track is a rounded, outlined band with closed ends (distance to the arc's centre line). Gotcha: values used several times in that shader must be `.toVar()`, otherwise the expanded expression stalls shader compilation and the page never finishes loading.

- Follow-up 2 (same day): ring ends are flat (cut across the band, outlined on the track) instead of rounded. The glow is a separate additive, non-depth-tested pass measured from the filled part only, so it wraps around the leading end, falls off cubically (no visible edge) and bleeds past the house wall instead of being hard-clipped by it; the solid band stays depth-tested and its leading end fades softly. Badge numbers: bigger badge and glyph, bolder stroke, smooth alpha edges instead of a hard cutoff (the stair-stepped look); label canvas 160 px high, titles capped at 30 characters.
- Follow-up 3: the glow pass is depth-tested again so it no longer shows through houses (it ends at the house silhouette).

## 2026-11-29 — Hex map: restore the earlier, denser fog

Owner: Claude

- Cherry-picked only 9803b09 ("local zone mist from the first version") from `feature/hexmap-isles-fog`: the older `Mist.ts` (solid zones plus drifting veil zones), no per-surface `mistAmount` in `DefaultMaterial`, `Roads`, `Seabed`, `Tiles`, `Water`, (not the old example fog zones: that hunk of `exampleMap.ts` was reverted). The tile colour code in `Tiles.ts` was kept.
- Adapted to `applyFog`: `MistZone` and `MapData.fogZones` get `peak` and `core` back; `applyFog` emits two zones per fogged level, a solid one (radius 15, peak 0.93, core 0.6) and a veil one (radius 15, core 0.6), and the blurred zone density and the blurred veil density go through `smoothstep(0, 0.85, d)` in `Mist.setHexRegion`, so fogged ground reads as a soft, nearly opaque bank that still fades out at its edge and overlapping zones merge into one bank.
- Checks: headless Chrome with WebGPU, `?courses=5&seed=7`, screenshots at fog 0, 25, 45, 80 percent by day and at 45 percent by night; the fog slider updates the mist live. Strict type check not run (no tsconfig in the checkout).
- Open: at night the mist stays a bright grey patch (haze is sky mixed 30 percent towards white); a night-dependent dimming was not done.
- Follow-up (fog look): zone fog is now billowy cream smoke (two drifting noise octaves, partly see-through with gaps, puff shading, warm beige by day and a dim cool blue-grey at night) in its own texture channel (G), separate from the sky-tinted map-border mist (R); the solid/veil zone split is gone (`veil` on MistZone is kept but ignored).
- Follow-up (fog height): zone fog has a rolling top (noise-modulated, around y=3) so rooftops and tree tops poke out while ground and walls sink in, and it is denser towards the ground. Research (Google AI Mode and search results; not read in depth): stylized games usually fake volume with height fog, soft billboard particles or displaced cloud meshes rather than ray marching; a world-space height cutoff was the cheap one that fit our shader. Not done: soft depth-faded cloud meshes. Shared values in the mist shader must be `.toVar()` or compilation stalls.
- Hex map: ribbon banner with the course title above each island (ui/CourseBanners.ts); tile tops now get absolute biome colours (lime/green/grey/sand shades per tile, beaches on the shore) via a top-face-only instance colour.
