# Work log

## 2026-11-29 — Frontend fixes from the second live QA

Owner: Klaus (`feature/hexint-qafix2`)

- Back-to-map tile (`IslandTileButton.tsx`, `studybook.css`): up to 1100 px it hides on scroll down and returns on scroll up (then fades after 1.8 s), near the top, on hover and on focus; it stays first in the tab order, keeps its accessible name, reduced motion skips the slide. The outline panel now scrolls inside a region below the tile (`.sb-panel-scroll`), so the heading and percent are never covered.
- AI notes (`aiMath.ts`, `LessonTutor.tsx`): note text accepts `\( \)`, `\[ \]`, `$ $`, `$$ $$`, repairs double-escaped delimiters, `\|` written for a bar and a lone trailing backslash, and wraps obvious bare TeX in inline math. Lesson text is unchanged. Dummy cases added to `mockInsights`.
- Ask AI quote: built from the selection with each rendered formula replaced by its TeX annotation (no duplicated glyph and MathML text).
- Quiz card: the near-white glass edge gave a faint light line at its right side; it now uses the quiet rule colour (`lessonQuiz.css`).
- Hero (`mountHero.ts`): pick from the pointerdown, pointerup and click coordinates; touch lifts the pressed hex; pointercancel handled.
- Checks: strict tsc (only the known `isEvalSupported` error), `npm run build`, no mock markers in `dist`; headless checks at 1280 and 390 px, light and dark; table test of the note normaliser (scratch script, not in the repo).
- Open: the original hero no-hover failure and the exact cause of the seam were not reproduced (taps after the labels appeared already worked before the change); no real touch device was used.

## 2026-11-29 — Study-book reader layout (rail, progress, formula hover)

Owner: Klaus (`feature/hexint-studybook-layout`)

- `LessonReader` is wired to the glow, reading-progress line and island tile (`docs/studybook-wiring.md`); the Back bar and the floating minimap button are gone, `.lesson-bar` / `.lesson-back` CSS is retired.
- New layout: outline rail and panel (`StudyBookShell.tsx`, `OutlineRail.tsx`: docked from 1100 px, number rail with `[`, overlay panel from 801 px, drawer with focus trap up to 800 px), reading column with the margin column on the right, `useReadingProgress.ts` (read, current, percent; `localStorage`), shared formula hover card (`FormulaHover.tsx`, symbol marker in `LessonMath.tsx`). Details and the contract for the callout/quiz restyle: `docs/studybook-layout.md`.
- Mock lesson with symbol-keyed glossary entries (topic "Series") appended to `mockApi.ts`.
- Checks: strict `tsc` (only the known `isEvalSupported` error), `npm run build`, no mock markers in `dist`; headless Chrome with `?mock=1` at 1280, 900 and 390 px in light and dark: rail collapsed and expanded, drawer, scroll-spy, progress after reload, hover card above and below, Escape layering, keyboard walk, reduced motion, 0 / 60 sections, old-format lesson, axe audit.
- Open: formula symbols sit inside KaTeX's `aria-hidden` copy (axe: needs manual review), so a live region repeats the card text; the quiz does not yet emit `lesson-quiz-progress` (a DOM heuristic stands in); the real Cognito user id for the per-user key was not exercised (`anon` in the mock).
## 2026-11-29 — Study-book style for callouts, quiz and margin notes

Owner: Klaus (`feature/hexint-studybook-style`)

- Callouts (example, trap, deeper, steps), takeaway and key formulas are glass boxes tinted by kind (`studybookGlass.css`, `lessonRich.css`); quiz (`LessonQuiz.tsx`, `lessonQuiz.css`) and margin notes (`LessonTutor.tsx`, `lessonMargin.css`) follow. All colours are `.studybook` tokens, so light and dark both work.
- Quiz: collapsible card, option rows with state icons, hint pills, feedback and explanation boxes, score pill; emits `lesson-quiz-progress` (contract in `docs/studybook-style.md`).
- Margin: notes are threads with number badge, AI chip, section reference and a local collapse control; ask form has loading and error states.
- Offline mock: edge-case callouts (long, empty, code and math) and one saved note (dev build with `?mock=1` only, through `mockInsights()`).
- Checks: strict tsc (only the known `isEvalSupported` error), `npm run build`, no mock markers in `dist`; visual checks at 1280 and 390 px, light and dark, glow phases 0.05/0.25/0.45/0.8, reduced motion and the no-`backdrop-filter` fallback; contrast computed (see the doc).
- Open: the glow and `.studybook` wrapper are wired by the reader work (not in this branch), so screenshots used a local uncommitted wrapper.

## 2026-11-29 — Frontend fixes from live QA

Owner: Klaus (`feature/hexint-qafix`)

- Lesson reader: display equations scroll sideways inside their column and become keyboard-focusable only when they overflow (`LessonMath.tsx`, `landing.css`); quiz radios get `aria-label` "Option A: <TeX source>" and the fieldset names the question (`LessonQuiz.tsx`); on screens up to 800 px the floating "Back to map" is replaced by a sticky back button at the top and the source sheet is limited to 45% with room under the text.
- Hero: the Log in banner reaches over the Sign up hex, and the hex test ran first, so a click on the banner opened Create an account (reproduced). Labels are now tested first, nearest centre wins, and clicks are ignored until the scene has settled (`mountHero.ts`). The DOM buttons are unchanged.
- Discover: `realApi.listPublicGroups` shares one request for 30 s, drops it on failure and after join, leave or create.
- Offline mock lesson gets a long equation and math-only quiz options for testing.
- Not reproduced: outline chip highlight at scroll 0 (the outline has no active state in this code).
- Checks: strict tsc (only the known `isEvalSupported` error), `npm run build`, no mock markers in `dist`, headless checks at 1280 and 390 px with `?mock=1`.
- Open: the Groups page needs a real sign-in, so its reuse of `LessonReader` was reviewed in code, not run.

## 2026-11-29 — App shell split and map as the main screen

Owner: Claude

- Split `frontend/src/App.tsx` without changing the sign-in flow: `auth/amplify.ts` (Amplify setup, titles, error table, `sessionClaims`) and `auth/AuthFlow.tsx` (all Cognito screens, moved line for line; the signed-in branch now calls `renderSignedIn`). `App.tsx` only composes `AuthFlow` and `shell/AppShell`.
- `shell/AppShell.tsx` keeps the profile gate (onboarding until a display name is saved), then shows `shell/MapScreen.tsx`: `mountMap` full-viewport, fed by `createMapApi()` (`loadMap` + `subscribe` → `handle.update`), with loading, error and empty (create / join) states, destroy on unmount and a deferred mount so StrictMode never starts two engines. The map screen runs inside `<StrictMode>`.
- Slots for the next lanes, each with a documented props interface and a placeholder: `slots/EdgeUi.tsx` (settings cog), `AvatarLayer`, `DropZoneLayer`, `GenerationLayer` (listens for `topicSelect` via `useMapEvents`), `OnboardingFlow` (the existing profile form). `views/SettingsView.tsx` links to the profile, the study-group screens (island list, details, members, files, configuration, invite links; `Groups.tsx` and `IslandView.tsx` are now reached only from settings), create / join, and sign-out. `theme.css` adds `--map-*` tokens, `shell/README.md` the file map and slot rules.
- With `?mock=1` and no `VITE_COGNITO_*`, the shell opens with a local mock user so the map runs with no backend; without `?mock=1` the unconfigured app still shows "Account configuration is unavailable."
- Files: `frontend/src/App.tsx`, `frontend/src/auth/*`, `frontend/src/shell/*`, `docs/worklog.md`.
- Checks: strict `tsc --noEmit` (scratch config, `src/main.tsx`) clean; `npm run build` passes. Headless Chrome with `?mock=1`: map mounts with islands and one canvas, cog opens settings (focus on the heading, map inert), Escape returns to the map with focus on the cog, empty state routes to the create form and Escape back, study-group page opens and closes, a completion through the API updates the map in place, 390 px width without horizontal scroll, no console errors. Unconfigured app without `?mock=1` renders the sign-in page with the unavailable notice.
- Open: real Cognito sign-in, sign-out, session refresh and invite joining were not exercised (no credentials); the profile and study-group screens still call the real backend, so they show an error in mock mode; the header avatar picture is not shown during onboarding; the map banners use Amatic SC only when a page loads it.

## 2026-11-29 — Landing hero scene for onboarding

Owner: Klaus (hero lane, `feature/hexint-hero`)

- Added `mountHero(el, opts)` (`frontend/src/hero/`): two pedestal hexes on the map's sea ("Log in" in front, "Sign up" behind), each with a house, flag or lantern, trees and a boat nearby, and "TOBiiSHi" in white curved on the water around the front hex. Hover (or keyboard focus) lifts a hex and opens its label; a click bounces it and emits `choose`. `growInto(target)` sinks the other hex, raises an island around the chosen one and four background islands while the camera eases back; `shrinkBack()` reverses it; `formArea()` gives the card rectangle (right half on wide screens, lower part below 760 px). Reduced motion fades instead. Events: `ready`, `choose`, `grown`. Optional `signal` aborts a mount in progress.
- Built from the engine's own parts (Ctx, View, worldSteps, Decor, Grass, weather effects, day cycle, mist, map generator for the background islands); one renderer, everything freed by `destroy()`. Tiles start below the seabed through a negative lift; the sea's land field is swapped between precomputed states so foam only outlines land above water.
- Engine changes (additive): `world/Tiles.ts` moves the whole tile column for a negative lift; `world/TileLift.ts` adds `kick(index, velocity)`; `ui/LevelMarkers.ts` exports its eases and `Animator`. Labels port the existing Bruno Simon InteractivePoints shaders and timings (credits in `public/studymap-lab/f/CREDITS.md`).
- Demo: `frontend/hero.html` (`src/hero/heroDemo.ts`), added to the Vite build inputs. Query `?reduced=1`, `?t=0.45`, `?long=1`, `?remount=1`.
- Checks: throwaway `tsc --noEmit` clean, `npm run build` passes. Visual checks in headless Chrome (WebGPU and forced WebGL2): hero, hover, bounce, growing, grown, shrinking, shrunk back, 390 px phone, reduced motion at night with long labels, keyboard Tab/Enter/Space, resize during `growInto`, mount-destroy-mount, abort during mount, destroy during `growInto`. axe: no violations.
- Open: cold first load under WebGL2 took about 35 s in headless Chrome (shader cache cold; 2.3 s warm), not measured on real phones; the five precomputed land fields cost about 40 MB of memory; the Amatic SC marker font is not used (labels use Fraunces).

## 2026-11-29 — Run CI without feature PR deployments

Owner: Codex

- Replaced automatic preview builds and deployments with a same-repository PR CI build and backend package check. Added the production/preview Terraform module to PR validation. `main` production deployment remains unchanged.
- Kept the metadata-only close signal and trusted cleanup workflow for previews created before this change; closing those PRs still destroys their isolated AWS stacks and marks deployments inactive. Updated hosting, production, preview, and roadmap documentation to describe the new flow.
- Files: `.github/workflows/preview-build.yml`, `.github/workflows/preview.yml`, `.github/workflows/validate-terraform.yml`, `infra/terraform/hosting/README.md`, `infra/terraform/preview/README.md`, `infra/terraform/preview/PRODUCTION.md`, `ROADMAP.md`, `docs/worklog.md`.
- Checks: workflow YAML parsed, CI-only and main release trigger invariants passed, and Git whitespace check passed. Open: PR CI, first production release, and existing PR #13 preview cleanup.

## 2026-11-29 — Deploy the full app from main

Owner: Codex

- Continued the production release work on `feature/production-full-stack` from `origin/main`, preserving unrelated checkout changes. Reused the preview backend module with a separate production state, names, database deletion protection, persistent material bucket, and existing Cognito client. Added a `main` workflow that checks and packages the backend, applies infrastructure and migration, connects and verifies the public API, then publishes the frontend. The existing testing frontend workflow remains on `testing`.
- The production backend OIDC role is scoped to the immutable repository `main` subject; its live trust and permission policy match the checked-in definitions. The hosting configuration now models the production API route and requires its origin for future manual plans. Documented release and recovery steps and updated the roadmap's deployment status.
- Files: `.github/workflows/deploy-production.yml`, `.github/workflows/deploy-frontend.yml`, `infra/terraform/preview/`, `infra/terraform/hosting/main.tf`, `infra/terraform/hosting/README.md`, `ROADMAP.md`, `docs/worklog.md`.
- Checks: Terraform formatting and both stack validations passed; a read-only production plan against the dedicated new state key proposed 115 additions, zero changes and zero destroys. The live CloudFront configuration was inspected, and the route transformation and idempotence checks passed. IAM trust and policy were read back from AWS. Workflow YAML parse, Python compile, IAM JSON parse and Git whitespace checks passed. Open: PR CI, merged `main` deployment, live API and frontend verification.

## 2026-11-28 — Keep Lambda permissions through preview teardown

Owner: Codex

- PR #8 deployed automatically with a published URL and passing independent HTML, health-revision, and readiness checks. Its first close run found no commit-to-PR association for an unmerged PR; PR #9 corrected the resolver and a new automatic close run entered Terraform destroy.
- PR #6's destroy removed its database, functions, and distribution but waited on two Lambda VPC interfaces. AWS changed them to detached `interface` resources after the Lambda VPC policy attachment had already been removed. Confirmed they belonged only to PR #6's VPC and deleted those two unmanaged interfaces without changing Terraform state. The run then exposed missing `iam:ListInstanceProfilesForRole` and a CloudFront distribution read denied after the distribution's tag was gone.
- Made the preview app security group depend on the Lambda VPC policy attachments. Terraform will now retain those attachments until the security group can be removed, allowing Lambda to release its interfaces during destroy.
- Added those narrow IAM-role and read-only CloudFront permissions to the checked-in preview policy and the live role. Read back the live role policy to confirm the change.
- Files: `infra/terraform/preview/database.tf`, `infra/terraform/preview/oidc-permissions-policy.json`, `infra/terraform/preview/README.md`, `docs/worklog.md`.
- Checks: the trusted PR #6 cleanup retry passed. Read back `previews/pr-6.tfstate` with zero managed instances and confirmed its VPC and database are absent; the state object remains in the versioned bucket. IAM policy readback and permission simulation passed. Terraform format passed; isolated validation and PR #8 cleanup remain in progress.
- Open: finish PR #8 cleanup and run a fresh end-to-end automatic teardown check with this dependency.

## 2026-11-28 — Repair automatic preview credentials and cleanup

Owner: Codex

- PR #6 merged into `main`; its automatic `pull_request_target` cleanup could not assume the preview role. Confirmed the live IAM trust still accepts only the immutable `refs/heads/main` subject and that `previews/pr-6.tfstate` remains intact. Did not widen trust to `:pull_request`.
- Split the read-only PR build from the privileged `workflow_run` deployment and cleanup. A metadata-only `pull_request_target` close job provides reliable cleanup even when a merged PR has an empty `pull_request` payload; it makes no AWS calls or PR checkout. The trusted workflow resolves the associated PR through GitHub's PR API, checks its exact branch/repository/head commit and current state, uses Terraform only from `main`, and verifies the OIDC subject before requesting AWS credentials. Added a trusted manual cleanup retry for a closed PR.
- Files: `.github/workflows/preview-build.yml`, `.github/workflows/preview.yml`, `infra/terraform/preview/README.md`, `docs/worklog.md`.
- Checks: `actionlint`, YAML parsing, and Git whitespace checks passed. The PR #7 close signal logged only the decoded OIDC subject: `repo:gergetrump@135437968/Tobiishi@1475613083:pull_request`. The downstream `workflow_run` logged and used the exact trusted `refs/heads/main` subject; its AWS assumption and no-state cleanup succeeded. PR #8 deployed automatically with zero pending approvals; GitHub published its URL and independent HTML, health revision, and readiness checks passed.
- PR #8's first automatic close run exposed an API edge case: GitHub's commit-to-PR association returned an empty list for the closed, unmerged head. Replaced that lookup with a branch-filtered PR query and exact head SHA/repository/base validation; the same API query returns PR #8. Its state remains intact for the corrected automatic cleanup check.
- Enabled and read back an active repository Actions event policy limited to `.github/workflows/preview-build.yml` and the `pull_request`/`pull_request_target` events, so GitHub's December 2 default block will not interrupt the close signal. The IAM trust was not widened.
- Follow-up PR removes the one-time close-job OIDC diagnostic, fixes closed-PR resolution, and records final live results. Its files are both preview workflows, `infra/terraform/preview/README.md`, and this log.
- Open: finish PR #6 destruction and verify the corrected automatic cleanup of PR #8.

## 2026-11-28 — Make feature previews automatic

Owner: Codex

- Replaced the per-run `preview` reviewer gate with a trusted `main` workflow. A read-only build job may execute feature-branch code; the AWS deployment and cleanup jobs use Terraform from `main` and treat the build outputs only as files. The preview URL remains attached to the PR through a GitHub deployment. Cleanup runs automatically when the PR closes.
- Files: `.github/workflows/preview.yml`, `infra/terraform/preview/oidc-trust-policy.json`, `infra/terraform/preview/README.md`, `docs/worklog.md`.
- Checks: `actionlint`, YAML parse, IAM trust JSON parse, and Git whitespace checks passed. Read back the live AWS role trust and confirmed its exact immutable-subject restriction is now `refs/heads/main`. Reviewed the workflow split and artifact handling against GitHub's `pull_request_target` security guidance. The documentation reflects the new automatic flow.
- Open: merge PR #6 to activate the trusted workflow, then verify an automatic feature PR deployment and close cleanup. Existing PR #6 preview remains live during the transition; merging it will delete its sandbox data after cleanup.

## 2026-11-28 — Add a visible published graph

Owner: Codex

- Confirmed the live preview had upload, review, and search but no graph view. Added a bounded, course-scoped published graph read and a visible graph panel. Members can inspect typed relationships, select items, and see citations; unpublished proposals stay out of the graph.
- Files: `backend/app/routes/knowledge.py`, `backend/app/services/queries.py`, `backend/tests/test_knowledge_retrieval.py`, `backend/README.md`, `frontend/src/features/knowledge/GraphPreview.tsx`, `frontend/src/features/knowledge/PublishedGraph.tsx`, `frontend/src/features/groups/Groups.tsx`, `frontend/src/landing.css`, `infra/terraform/preview/README.md`, `docs/worklog.md`.
- Checks: four database-backed knowledge retrieval tests passed against disposable PostgreSQL with pgvector. Normal and preview-mode Vite builds passed; the preview bundle contains the graph panel. Python compile, React component review, and Git whitespace checks passed. Reviewed the two documentation edits for the new endpoint and panel. GitHub backend tests, Terraform validation, and preview deployment all passed at `92e417d`. Independent live requests returned that revision from `/api/healthz`, a 401 for the unsigned graph endpoint, and a served JS bundle containing the new graph labels.
- Open: a signed-in visual check with published sample nodes remains for a group member, because this workspace has no disposable Cognito test account or available browser host. The graph stays empty until a review batch is published.

## 2026-11-28 — Prepare live preview access

Owner: Codex

- Verified `ai-campus` reaches AWS account `216740421823`. Created the private, encrypted, versioned `team15-tobiishi-preview-state-216740421823` bucket and the exact-subject GitHub OIDC role `team15-tobiishi-preview-deploy`; attached the reviewed preview permission policy. Set the four nonsecret repository variables for state, Cognito, and role. The `preview` GitHub environment requires a reviewer before credentials are issued.
- Files: `docs/worklog.md`; AWS bucket/role and GitHub repository configuration outside the repository.
- Checks: AWS STS identity, S3 public-access/encryption/versioning readback, IAM trust and role-policy readback, GitHub variable/environment readback. Nova Pro profile and Titan embeddings report ACTIVE; RDS account quota currently has one instance in use out of 40.
- First reviewed deployment built the app, assumed the scoped role, initialized the remote state, and began applying PR #6. It stopped on missing VPC child-resource, S3 bucket ACL, EventBridge tag-read, and API Gateway tag permissions after creating some resources. Updated the checked-in permission policy and the role for a retry against the same state key.
- The second reviewed run advanced network/API creation and stopped only on an additional S3 bucket metadata read (`GetBucketWebsite`). Broadened read-only access to preview buckets while retaining bucket-name scoping; updated the role for another retry. The same Terraform state continues to track partial resources.
- The third reviewed run created the CloudFront distribution and more network/API resources. It exposed multi-resource IAM checks for security group rules, VPC endpoints, an RDS subnet group, and API stage tagging. Updated the role policy for those exact dependent resources; the preview stack remains incomplete.
- The fourth reviewed run advanced to RDS creation and security group rules. AWS requires tag-on-create permission for the generated rule resources and KMS/Secrets Manager access for the managed RDS master password. Added those scoped permissions after checking the AWS RDS documentation; retry and verification remain open.
- The fifth reviewed run created the RDS instance and three Lambda functions, then stopped because Terraform lacked `lambda:PutFunctionConcurrency`. Confirmed all three functions are tracked in the remote state; added the scoped concurrency permissions needed for apply and destroy. The first creation took about 11 minutes; updates to this PR should reuse those resources.
- The sixth reviewed run reused those resources but stopped during Terraform refresh on the function-version read API. Added `lambda:ListVersionsByFunction` for preview-prefixed functions; no resources were recreated in that run.
- The seventh reviewed run exposed a second Lambda refresh API (`GetFunctionCodeSigningConfig`). Audited the resources still absent from state: API integration/routes and permissions, EventBridge target, S3 notification, and Lambda event-invoke config. Their write actions are already in the scoped policy. Broadened only read APIs (`lambda:Get*`, `lambda:List*`) on preview-prefixed Lambda functions so future Terraform refresh calls do not require one approval per read operation. Simulated the expected actions; live apply and runtime checks remain open.
- The eighth reviewed run completed Terraform apply, migration revision 8, site publication, and the workflow's HTML/API checks. GitHub marked the preview deployment successful at `https://d303po4tqjruyw.cloudfront.net/`. Independent `curl` checks returned HTTP 200 HTML, `/api/healthz` with the deployed commit, and `/api/readyz` as ready. Cognito and hosting validation checks passed. Documentation and IAM JSON checks passed; a browser visual check was unavailable because the browser host could not open, and a synthetic signed-in PDF flow remains untested because this AWS user lacks Cognito test-user administration rights.
- Open: verify a synthetic PDF and graph review flow using a disposable signed-in account, and approve the protected cleanup run when PR #6 closes. The live preview incurs AWS charges until cleanup succeeds.

## 2026-11-28 — Pull request preview pipeline

Owner: Codex preview agent

- Added a per-PR AWS Terraform stack and GitHub workflow so same-repository feature PRs to `main` can deploy an isolated site, API, worker, PostgreSQL database, and PDF bucket, then remove them on close. Used a distinct locked remote state key per PR and account checks to avoid accidental deployment into a local or wrong-account state.
- Added a small preview-only course-knowledge interface for synthetic lecture upload, processing status, proposal review/publication, and item search with citations. Updated `AGENTS.md` to start feature work from `main` and documented one-time state/OIDC setup, cost, and cleanup recovery.
- Files: `.github/workflows/preview.yml`, `infra/terraform/preview/`, `frontend/src/features/knowledge/GraphPreview.tsx`, `frontend/src/features/groups/Groups.tsx`, `AGENTS.md`, `docs/worklog.md`.
- Checks: Normal and preview Vite builds passed. Terraform formatting and YAML parsing passed. Terraform validation passed in a temporary mirror-backed directory with an empty archive placeholder; regular provider download did not finish locally. No AWS apply or live preview because the team account credentials, preview state bucket, and deploy role are unavailable in this workspace.
- Open: provision the state bucket and scoped OIDC role; confirm Bedrock access, preview account quotas, and first live synthetic PDF. Each open preview uses its own RDS instance, VPC endpoints, and CloudFront distribution, so keep concurrent previews low.

## 2026-11-28 — Protect preview deployment credentials

Owner: Codex preview agent

- Configured the GitHub `preview` environment to require an explicit approval by the repository owner and disallow administrator bypass. Added a workflow guard that verifies this protection and the exact PR head before AWS credentials are requested; cleanup checks the same protection. This keeps PR-controlled Terraform behind a per-run approval gate.
- Files: `.github/workflows/preview.yml`, `infra/terraform/preview/README.md`, `docs/worklog.md`.
- Checks: read back the GitHub environment API and confirmed `required_reviewers` includes `gergetrump` and `can_admins_bypass` is false. Workflow YAML parsing, trust-policy JSON parsing, guard query, and Git whitespace checks passed.
- Added a checked-in trust policy for the preview role. The repository owner created the private, encrypted, versioned state bucket and configured repository variables for that bucket and the preview Cognito pool/client outside this branch. The scoped permission policy and role remain to be reviewed and provisioned. No AWS resources were created by this agent.
- Open: the scoped AWS OIDC role and live preview are still unconfigured.

## 2026-11-28 — Draft preview deployment permissions

Owner: Codex preview agent

- Added a concrete IAM permission policy for the preview role, covering the remote state bucket, prefixed S3/RDS/Lambda/IAM/EventBridge/Logs resources, tagged EC2/CloudFront resources, and API Gateway resources. Added default tags to preview Terraform so tag conditions can apply. Kept the policy as a reviewable draft; no AWS role or policy was created.
- Files: `infra/terraform/preview/main.tf`, `infra/terraform/preview/oidc-permissions-policy.json`, `infra/terraform/preview/README.md`, `docs/worklog.md`.
- Checks: permission-policy JSON parsed, Terraform formatting passed, Terraform validated against the locally mirrored provider in a temporary directory, and Git whitespace checks passed. No IAM policy simulation or live AWS apply was possible with this workspace's credentials.
- Open: review AWS service-specific permission behavior and the first live plan, then adjust any narrowly scoped action denied by AWS. API Gateway child resources and CloudFront origin access controls have generated IDs that limit prefix scoping.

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

## 2026-11-28 — Promote testing code to main

Owner: Codex

- Merged `testing` into a review branch from `origin/main` at the user's request. This brings the existing account, group, materials, graph backend, infrastructure, and roadmap changes into the mainline history without changing the retained `testing` branch.
- Files: the merged application, infrastructure, and documentation history; this work log entry.
- Checks: merge completed without conflicts; Git whitespace check passed. PR #4 passed both backend test jobs and Cognito/hosting Terraform validation. Production frontend deployment will be checked after the main push.
- Open: graph backend infrastructure and migration 008 remain undeployed; the main push triggers the existing production frontend workflow. The preview pipeline is separate follow-up work.

## 2026-11-28 — Reconcile final testing documentation

Owner: Codex

- Merged a documentation-only testing commit that arrived while the main promotion PR was running. Removed trailing whitespace from the added map notes.
- Files: `frontend/MAP_GENERATION_NOTES.md`, `docs/worklog.md`.
- Checks: reviewed the map notes diff and ran `git diff --check`.
- Open: none for this documentation merge.
## 2026-11-28 — Standalone study frontend prototype

Owner: Claude

- Added two standalone pages, `frontend/prototype.html` (course map) and `frontend/prototype-lesson.html` (lesson view), registered as Vite build inputs. The login app is unchanged.
- Added a typed `StudyApi` adapter with a mock implementation (original dummy island and lessons, learner state in `localStorage`, a canned streaming tutor) so the frontend can be iterated on while the backend is extended. See `frontend/src/prototype/README.md` for the contract and how to swap in real endpoints.
- Lesson view: outline sidebar, pacer and clock, question sets (multiple choice, predict, numeric, table, reveal, own questions) that withhold hints and solutions until an attempt, margin tutor threads with pinned answers, and a slide peek. Tutor edits to lesson material and a PDF viewer are not included.
- Files: `frontend/prototype*.html`, `frontend/public/prototype/`, `frontend/src/prototype/`, `frontend/vite.config.ts`, `frontend/README.md`.
- Checks: `npm run build` succeeds. Manually checked in a browser: map renders with progress, map to lesson navigation, KaTeX rendering, answering questions with wrong-answer feedback, persistence across reload, tutor streaming, slide dialog, peek drawer, clock, and a 390px-wide viewport, with no console errors.
- Open: reconcile the adapter shapes with `backend/app/schemas.py`; decide how learner state, lesson content and tutor replies map onto backend routes; replace `MapView` with the final map design.

## 2026-11-29 — Bring the standalone prototype onto main

Owner: Codex

- Cherry-picked the teammate's standalone prototype, including the HTML entry points, sample assets, and Vite inputs. Resolved documentation conflicts by appending the prototype notes to the current docs.
- Vite built the app, map, and lesson entry points. Git whitespace check passed.
- Open: PR review and integration of the prototype design into app navigation.

## 2026-11-29 — Apply the prototype style to the app

Owner: Codex

- Reused the prototype's design tokens and bundled fonts across account screens, workspace navigation, group cards, and the course materials explorer. Added a labeled sample course on the welcome screen that links to the standalone map.
- Node 22 built all three entry points. A local static server returned HTTP 200 for each, and Git whitespace checks passed.
- Open: visual and signed-in flow review in the PR preview.

## 2026-11-29 — Move profile controls into the top bar

Owner: Codex

- Added top navigation for the study map and groups, a collapsible avatar menu, and a placeholder for the upcoming interactive map. The menu updates from the saved profile photo. Profile onboarding and pending invitations still determine where a member lands.
- Node 22 frontend build and Git whitespace checks passed. Interactive map integration remains open.

## 2026-11-29 — Show study groups as islands

Owner: Codex

- The signed-in map uses the existing study group list to draw temporary island buttons. An empty map shows a centered prompt that opens the create or join form. The join form accepts the code from an invite link or the full link.
- Node 22 frontend build and Git whitespace checks passed. The interactive map widget and signed-in browser verification remain open.

## 2026-11-29 — Keep the map behind workspace panels

Owner: Codex

- Kept the signed-in map mounted at the root URL. Profile, study groups, and group tools open over the map with a return control. The covered map remains visible and is excluded from keyboard interaction while a panel is open.
- Node 22 frontend build and Git whitespace checks passed. Signed-in visual review remains open.

## 2026-11-29 — Navigate from islands into levels

Owner: Codex

- Added a temporary animated island view using group descriptions and topics. Groups without topics show a labeled sample level. Levels fill the workspace and a bottom-right minimap returns to the selected island.
- Node 22 frontend build and Git whitespace checks passed. Engine content and authenticated browser verification remain open.

## 2026-11-29 — Put group actions over the island map

Owner: Codex

- Limited top navigation to create and join. Each opens its own overlay, and islands provide access to their details, materials, and configuration. Configuration saves refresh the displayed island topics.
- Node 22 frontend build and Git whitespace checks passed. Signed-in visual verification remains open.

## 2026-11-29 — Add island action icons

Owner: Codex

- Added labeled cog, chest, and plus controls to the focused island. They open configuration, file storage, and PDF upload overlays respectively. Existing file permissions and upload validation remain in use.
- Node 22 frontend build and Git whitespace checks passed. Signed-in visual verification remains open.

## 2026-11-29 — Close map overlays with Escape

Owner: Codex

- Escape closes the active workspace overlay and restores focus to its opener when available. The avatar menu closes first if open, and Escape inside a level restores the island. Required profile onboarding stays open until completion.
- Node 22 frontend build and Git whitespace checks passed. Signed-in keyboard verification remains open.

## 2026-11-29 — Sketch isometric hex islands

Owner: Codex

- Replaced the island silhouettes with layered placeholder hex tiles. The selected island shows one centered topic per numbered tile, with each tile connected to the next in the configured order.
- Node 22 frontend build and Git whitespace checks passed. The final tile engine and signed-in visual checks remain open.

## 2026-11-29 — Show island members and topic badges

Owner: Codex

- Added PostgreSQL migration 009 and group-scoped progress routes. Completion writes affect only the signed-in member and are idempotent. Removed topics are excluded from badges and map positions.
- The map shows each member at their latest completed topic or in the arrival area. Selecting an avatar fetches current progress and shows a slot for every configured topic. The interim level screen supports manual completion until assessments are integrated.
- Node 22 build and all 62 backend tests passed, including membership, idempotency, and topic removal checks. Testing infrastructure plans are reviewed separately before apply.
- Testing and production Terraform validation passed. Testing rollout is pending because the migration plan also creates worker IAM resources from the separate graph rollout. No plan was applied.

## 2026-11-29 — Deploy the island progress demo to testing

Owner: Codex

- Verified account `216740421823` and deployed backend revision `4a60a4b` in `eu-west-1`. Applied reviewed, targeted Terraform plans in migration-first order. The migration Lambda applied revisions 008 and 009. The API Lambda and integration were updated, and the two JWT-protected progress routes and their invoke permissions were created.
- The shared Terraform dependency added the existing testing worker's access to the testing database app user and attached the Lambda VPC execution policy. There were no replacements or deletions. The worker code, schedule, inference endpoints, extra graph routes, and production were left out of this rollout.
- Testing health and readiness passed. A live three-account test verified empty badges, completion persistence, repeat completion, last-topic position, nonmember denial, and access revocation on removal. The smoke accounts were removed.
- Added the signed-in demo steps to the frontend README. Topic content and assessment-driven completion remain open.

## 2026-11-29 — Hand off the island renderer integration

Owner: Codex

- Added `MAP COMPONENT TRANSLATOR.md` with a copy-ready agent prompt covering renderer boundaries, live data contracts, interactions, and acceptance checks.
- Verified the handoff's relative links, Git whitespace, and that the promotion PR includes all testing file changes.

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

## 2026-11-29 — Hex map: mountable, data-driven module (`mountMap`)

Owner: Claude

- The hex isles map no longer starts itself. `f-isles/mount.ts` exports `mountMap(el, input, opts?) -> Promise<MapHandle>` (types in `mountTypes.ts`, same shapes as the app-side contract): `update`, `flyToIsland/Topic/Member`, `frameAll`, `islandAtPoint`, `setDragTarget`, `projectToScreen`, `on`, `destroy`. `engine.ts` holds the scene (renderer, world, overlay) and knows nothing about the app's data.
- Data: islands and topics from `MapInput` replace the hard-coded sample courses (`data/generateMap.ts`: `layoutArchipelago`, `mergePieces`, `setFogged`). Topics in order form a chain, an exercise branches off the topic before it. Layout is stable per `seed`; per-level randomness comes from the level id, so appending a topic leaves the earlier ones in place. An island without topics is a small islet; zero islands is valid.
- Updates: status and progress changes rewrite instance data only (house tint, lit windows, flag, lantern in `Buildings.refresh`; fog zones per level; badges and banners are diffed and kept when unchanged). Adding or removing a topic rebuilds that one island (tiles, roads, buildings, decor) and swaps it in; other islands, camera, weather and day cycle are untouched. Map-wide per rebuild: land field (1024 px raster, own frame), grass lookup and road mask (textures rewritten, no new shader). A grown island moves only if its new shape would touch a neighbour; a new island is placed beside the existing ones.
- Each island has its own meshes and a block of slots in the hover-lift texture (`TileLift.alloc/free`), which also gives the drag-target highlight (the whole island rises).
- Members: placeholder pins (`ui/Pins.ts`, one instanced mesh, screen-space hit test), keyed by island and member id; `memberHover` / `memberSelect` carry the island id.
- Lifecycle: `destroy()` stops the frame loop, removes listeners (window resize, keys, audio unlock), the canvas and overlay, and disposes GPU resources. Enter / Escape handling is opt-in (`keyboard`), audio is opt-in, `prefers-reduced-motion` turns off camera easing, springs and the reveal.
- `studymap-f.html` mounts the same module with the generated demo data (`data/demoInput.ts`); `?courses=&seed=&p=&fog=` still work, progress and fog sliders call `update()`. New demo page `studymap-mount.html` (`mountDemo.ts`) with buttons for add / remove topic and island, unfog, status, camera calls, drag target, destroy + remount. Added to the Vite build inputs.
- Checks: strict `tsc --noEmit` with a scratch config (both entry files) clean; `npm run build` passes. Headless Chrome, WebGPU: mount, add / remove topic (tile count 339 -> 358 -> 339, other islands' meshes identical, camera unchanged), unfog and status change (0 to 14 ms), add / remove island, empty island, zero islands, pin hover / tap, topic card and Escape, drag target, interactive toggle, two destroy + remount cycles (no leftover DOM), 420 px width with reduced motion, standalone page with parameters and sliders; no console errors. WebGL2 (WebGPU hidden by an init script): mount, update and remount work.
- Measured (headless Chrome on the dev laptop): mount 1.3 to 2.3 s; a topic add / remove takes about 0.6 to 0.9 s until it shows on WebGPU with frames of at most about 100 ms (the land field); on WebGL2 about 3.3 s with frames around 220 ms.
- Open: island rebuilds are a swap without animation; removing a topic in the middle shifts the topics after it; trees on the rebuilt island can change next to the changed part; the fog change is not animated; pins are placeholders (no pictures, no clustering beyond a small fan, they can overlap the house); the standalone page's fog patches are per level now (radius 11 instead of 15); ships are not re-routed after a rebuild (only the standalone page has ships, and it never rebuilds); audio teardown and real drag-and-drop of files were not exercised by hand; not tested on a phone or in Safari / Firefox.

## 2026-11-29 — Map data contract and offline mock

Owner: Claude

- Added the app-side boundary for the hex map: `frontend/src/map/contract.ts` (`MapInput`, `MapIsland`, `MapTopic`, `MapMember`, `LevelStatus`), the `MapApi` interface (`api.ts`), pure backend-to-map translation (`mapping.ts`), a real client over the existing routes (`realApi.ts`), an offline mock persisted in localStorage (`mockApi.ts`) and `createMapApi()` (`index.ts`, mock with `?mock=1` or `VITE_MAP_API=mock`).
- Moved the direct-S3 group material upload out of `GroupMaterials.tsx` into `frontend/src/api/groupMaterials.ts` so the panel and the map client share it (no behaviour change).
- The backend has no per-topic status or generation endpoint: the real client derives a placeholder status and rejects generation with `NotImplementedInBackend`. Contract, endpoint mapping, the two upload paths and proposed backend extensions are in `docs/map-contract.md`.
- Checks: strict `tsc --noEmit` (scratch config) clean for the new files and `GroupMaterials.tsx`; `npm run build` passes (the map module is not imported by an entry yet, so the build does not cover it); throwaway scripts (not committed) checked the status derivation, member mapping, the mock's upload, generation, completion, profile revision, invite and persistence behaviour (including throwing storage) and the real client's mapping with a fake request function.
- Open: the real client was not run against the testing backend; `loadMap()` makes one progress request per member; the engine must key members by `(islandId, id)`.

## 2026-11-29 — Edge UI: jump-to menu and settings polish

Owner: Claude

- `shell/slots/EdgeUi.tsx` now renders the settings cog plus a "Jump to" menu (`slots/edge/JumpMenu.tsx`, `jumpItems.ts`, `edge.css`). The panel has a search field and grouped options: My position (latest completed topic, else current topic, else first island), My courses with their topics (fogged topics dim, "not generated yet"), Friends. Click or Enter calls `flyToIsland` / `flyToTopic` / `flyToMember` and closes it; `J` opens it, arrows move, Escape closes and returns focus to the trigger. Popover on desktop, bottom sheet at 640 px and below; reduced motion disables the animation.
- Settings page: sections Profile, Account, Study groups, Sign out in the cream tokens (`theme.css`, lane-prefixed block); behaviour and links unchanged.
- `index.html`: Amatic SC font link for the engine's course banners.
- Shell-owned edit: `MapScreen.tsx` passes `api` to `EdgeUi` (new optional prop) so "My position" can read `currentUserId()`.
- Checks: strict `tsc` (scratch config) clean, `npm run build` passes; browser (mock mode): open/close, `J`, arrows, Enter, Escape and focus return, filter, long German names and 100 topics, no match, 390 px sheet, settings at 1280 and 390 px; no console errors.
- Open: not tested at real browser 200% zoom (checked a 640x400 viewport only), with screen readers, or with a real avatar image; the mock badge sits above the open sheet on narrow screens (mock only).

## 2026-11-29 — Drop zone: drag PDFs onto an island

Owner: Claude

- `frontend/src/shell/slots/DropZoneLayer.tsx` (+ `slots/dropzone/`): window-level drag listeners for file drags only (text and link drags are ignored; nothing is touched while a page covers the inert map). While a file is dragged the scene is dimmed and blurred with the island under the pointer left clear, `handle.setDragTarget` follows `handle.islandAtPoint` (once per frame), and a label "Add to <course>" with the file count is anchored with `projectToScreen('island', id)`. Over open sea a hint says to drop onto an island and a drop does nothing. Enter/leave flicker uses a counter; Escape, leaving the window and a short silence of `dragover` cancel and clear the highlight. Reduced motion turns the animations off.
- On drop each file is validated (PDF only, non-empty, at most 50 MiB via `fileError`) and uploaded through `api.uploadMaterial` with two uploads at a time; a bottom tray shows per-file status, progress, retry and dismiss, with a "Next drop as" lecture / exercise / exam choice; results are announced in an aria-live region. The map refreshes through `api.subscribe`.
- `slots/MaterialPicker.tsx`: reusable `{ api, islands, islandId? }` control (file button, type, course's materials, upload status) for settings; not wired in (SettingsView belongs to another lane).
- Checks: strict `tsc` (scratch config, including MaterialPicker) clean; `npm run build` passes. Headless Chrome with `?mock=1` and simulated `DragEvent`/`DataTransfer` (real OS drags not possible): label over an island, hint over sea, drop on sea, 5 mixed files (long name, text, 0 byte, 60 MiB), 20 files (2 concurrent, rest queued), second drop while busy, Escape, leaving the window, text drag ignored, non-PDF type label, 390 px width, picker in a temporary mount (reverted).
- Open: upload failure and retry rows were not exercised (the mock cannot fail); real S3 uploads and real OS drags untested; the label is not shown for islands the user cannot upload to, but every island on the map is a group the user belongs to, so no such island exists today; Safari and Firefox untested; the `.dz-` styles use two-class selectors against `.landing button`.

## 2026-11-29 — Avatars lane: member pins with pictures, badge popover and progress tag

Owner: Claude

- `shell/slots/AvatarLayer.tsx` (+ `slots/avatars/{model.ts,Parts.tsx,avatars.css}`) draws a DOM avatar above each of the engine's placeholder pins: round picture (initials on a colour derived from the id when `avatarUrl` is missing or fails), pointer tail, "You" marker for the current user (`createMapApi().currentUserId()`; the slot props carry no user id). Identity is island id plus member id; at most 256 pins like the engine.
- Positions: one `requestAnimationFrame` loop polls `handle.projectToScreen("member", id, islandId)` while there are members and the tab is visible, writes transforms straight to the DOM and re-renders only when clusters change. Pins within 34 px collapse into one face with "+N"; hover, focus or tap lists the people, a row opens the tag.
- Hover or focus: popover with the completed buildings ("N of M buildings"). Click, Enter or the engine's `memberSelect`: the avatar bounces (CSS spring-like keyframes, none under reduced motion) and a card opens with percent of the course, bar, last building reached, completed buildings and "Go to building" (`flyToTopic`; "Find on map" via `flyToMember` when the member has no building yet). Escape or a click elsewhere closes it. No chapter-level numbers.
- Checks: strict `tsc` (scratch config) clean; `npm run build` passes; agent-browser at `?mock=1` (WebGPU, port 5185): pins, hover popover, click card, Go to building, 5-member cluster list, long name, 100 completed buildings, zero completed, broken image, 390 px width, keyboard Enter/Escape; no console errors.
- Open: no zoom value from the engine, so far-out zoom only clusters (no hiding); member add/remove through `update()` and several islands on screen at once were not exercised in the browser; reduced-motion not exercised; pins of far-off islands are absent from the DOM while off screen, so they are not reachable by keyboard until the map is moved. Engine request: an optional per-frame callback or a zoom value in `MapHandle` would replace the polling.

## 2026-11-29 — Generation flow in the map's generation slot

Owner: Claude

- `shell/slots/GenerationLayer.tsx` plus `slots/generation/`: a card anchored above a tapped `known` topic offers "Generate this section"; `requestGeneration` then `getGenerationJob` polling (0.7 s, ×1.5, max 5 s; four polling errors in a row fail the job); queued / running / ready / failed (retry) / unavailable states; one non-blocking chip row for jobs that outlive the card; jobs settle as soon as the map data shows the topic as generated.
- `tobiishi:unfog` (cancelable, `{islandId, topicId}`) on `window` whenever an input flips a topic from fogged/known to generated/done; default highlight is a widening ring at the topic anchor (static glow with reduced motion).
- `openLesson()` in `slots/generation/openLesson.ts`: three mock algorithm topics open the prototype lesson page; others show a "ready" stub in the card.
- `map/mockApi.ts` (additive): `generationFailure` option / `?mockGeneration=fail|unavailable` to exercise the error paths. Contract types unchanged.
- `docs/generation-flow.md`: flow, event contract, backend expectations, per-section record for evaluation, review workflow, mismatches between the backend `LessonDraft` (feature/study-material-generation) and prototype `lesson/1`.
- Checks: strict `tsc` (scratch config) clean; `npm run build` passes. Headless Chrome (WebGPU) on `?mock=1`: card, running, succeeded with the building lit, failed and retry, unavailable message, long title, four chips at once, 390 px width, job finishing with the card closed, unfog event received, reduced-motion glow, `topicOpen` to `/prototype-lesson.html?lesson=sorting`, unmapped topic stub, second request attaches to the same job; no page errors.
- Open: the engine's own card also opens on a known topic (duplicate "Not generated yet"); the topic anchor point sits about three units above the building, so the ring and card are above it rather than around it; other members' running jobs are invisible until the backend exposes them; topic removal mid-job not exercised; real backend not available.

## 2026-11-29 — Forms lane: hero sign-in and onboarding

Owner: Claude

- Signed-out screen is the hex hero. `hero/HeroBackdrop.tsx` (`HeroProvider`, `useHero`, `useFormArea`) sits at the App level so one scene survives from the sign-in cards through onboarding (no remount); `hero/HeroCard.tsx` is the solid cream card placed from `formArea()` (re-read on resize; below 340 px of area it takes the screen). If the scene cannot start, a fallback handle gives the same forms on a plain sea-coloured background. A signed-in session at page load never mounts the hero.
- Auth: the Amplify calls moved behind `auth/authClient.ts` (`AuthClient`), same options, errors and messages; `AuthFlow.tsx` keeps its logic, the screens are now `AuthCard.tsx` inside `HeroAuth.tsx` (choose a hex -> `growInto` -> card; "Back to the islands" or Escape -> `shrinkBack`; "Create an account" and "Back to sign in" switch the island to the other hex). `auth/mockAuthClient.ts` is loaded by a dynamic import only when `import.meta.env.DEV`, no `VITE_COGNITO_*` and `?mock=1&auth=1` (codes: confirm and reset `123456`, `000000` = expired code, any 8+ character password signs in, `temp…` emails get the temporary-password challenge, `…offline…` emails fail every call). Without `auth=1`, `?mock=1` still opens the shell directly.
- Onboarding (`onboarding/*`, slot `shell/slots/OnboardingFlow.tsx`): 1 profile (display name up to 120, optional picture: pick, drag/zoom/arrow-key square crop, 256 px JPEG data URL; the profile is re-read before saving so other fields survive), 2 PDFs held in memory (PDF only, non-empty, 50 MiB, at most 100, duplicates ignored), 3 create a group or join with a link or code (pre-filled when the user arrived with `#invite=` or `?invite=`), then the queued PDFs upload two at a time with progress and a retry per file; finishing never waits for them. Progress is read from the saved profile and the user's groups, so a reload resumes at step 1 or 2. Users with a name and a group skip everything; ones who signed in through the hero leave through `transitions.heroToMap`. Step 3 has "Skip for now" (stores a per-user local flag so the next sign-in does not ask again); this is an addition to the requested steps.
- Shell-owned edits: `AppShell.tsx` drops the placeholder header, passes `onSignOut`/`busy` and handles `onDone({ clearInvite })`; `map/mockApi.ts` gets a `newUser` option (default `?auth=1`: empty profile, no groups) so a mock sign-up starts a real onboarding.
- Checks: strict `tsc` (scratch config) clean; `npm run build` passes and the mock is absent from `dist` (no `mockAuthClient` chunk, no mock strings). agent-browser (dev server, port 5183, mock auth): hero -> sign up -> wrong then right code -> profile (broken image rejected, picture crop) -> 30 PDFs plus an empty and a text file -> create group with a 90-character name -> uploads -> map; 390 px sign-up, verify (long email), profile (long name), PDFs, course, uploads; sign in with a short password, forgot/reset with an expired and a correct code; invite link pre-filled at step 3 and the address bar cleaned; sign out back to the hexes with the message; returning user signs in and goes straight to the map; reload at steps 1 and 2 resumes; Escape/Back and keyboard hex focus return; forced scene failure (fallback card at 390 px and 640x360).
- Open: real Cognito and the real backend are unverified (the real `acceptInvite`, `createGroup`, `putProfile`, uploads not run); the older `?invite=<group id>` route is coded as in `Groups.tsx` but untested; offline failures were tested only on sign-up; screen readers, Safari and Firefox untested. Hero module notes for its owner: `growInto` right after mount lets the late first reveal bring the two hex labels back (worked around with a 1.6 s delay before an initial grow), and the page is slow under software WebGL so timer-based flows take several seconds in headless runs.

## 2026-11-29 — Transitions lane: islands sinking, rising and growing between screens

Owner: Claude

- Engine (additive): the lift texture gets a per-tile `offset` (sink/rise without the hover spring) and a `grow` channel that scales houses (around the tile middle), trees (from their foot, canopies included) and grass; `world/Choreo.ts` animates both per tile with delays and eases and takes over smoothly on repeats. `MountOptions.entrance: "reveal" | "rise"`; `MapHandle.getZoom()`, `onFrame(cb)`, `entered()`, `dip(down)`, `celebrateTopic(islandId, topicId)`. Island swaps in `update()` now sink removed land and raise new tiles (and grow a new building); mist over a topic that leaves the fog thins out over about a second. Hidden objects are compiled with the rest at mount, which removes a ~100 ms stall when the interface first shows.
- Hero: `HeroHandle.sinkAway()` (islands sink from the middle out, trees shrink, boat sails off; fade under reduced motion).
- Shell: `shell/transitions.impl.ts` (installed from `main.tsx`) implements the hooks; `transitionCover.ts` is a hexagon wipe (after the folio's `Overlay`) with a loading ring that covers the gap between the hero and the map, so the two renderers never run together. The seam gained `mapMountOptions()` and `mapMounted(handle | null)`; `MapScreen.tsx` passes the options, reports the mounted map (null for error/empty states), and dips the map while a page covers it. The `tobiishi:unfog` window event calls `transitions.unfog`. heroToMap keeps the hero alive until its exit and cover are done, then calls `destroy()` (idempotent, so a later `release()` is safe; the fallback handle without `sinkAway` just gets the cover).
- Demo: `transitions.html` (`?skipHero=1`, `?rise=1`, `?reduced=1`, `?webgl=1`). Credits in `public/studymap-lab/f/CREDITS.md`.
- Checks: strict `tsc` (scratch config) clean; `npm run build` passes. Browser (agent-browser, headless Chrome): WebGPU frame times during rise, dip, 10x settings stress, unfog, double unfog, fogged unfog, island/topic add and remove: max 16.8 ms in dip/stress/unfog, one ~100 ms frame right after mount (the baseline reveal has ~280 ms there); island add keeps the existing warm-up hitches before the animation (66–200 ms, baseline 200–450 ms; one cold 2.4 s outlier). Forced WebGL2 (headless, probably software): dip/stress smooth, first unfog 533 ms once (cold compile), island rebuilds 300–550 ms frames during warm-up. Reduced motion, 390 px, destroy mid-animation, updates during a dip, `?mock=1` shell settings dip and unfog event: no console errors, all tiles end at rest.
- Open: course banners float over the sea for the first second of the rise; WebGL2 rebuild warm-up is slow (pre-existing); not tested on a real GPU WebGL2 or Safari/Firefox; the forms lane's call site (`Onboarding.tsx`) not exercised here.

## 2026-11-29 - Integration polish lane (feature/hexint-polish)

Owner: polish agent. Fixes from the QA run:
- Settings material picker: `.workspace-panel button[type="button"]` / `:is(select)` in landing.css tied or beat the picker's two-class rules, so dark-scheme paper tokens showed. Picker selectors now `.dz-picker.dz-picker ...`; `color-scheme: light` on `.shell-layers` and the picker (`dropzone.css`, `shell.css`). Other shell controls use selectors that already win.
- Course banners: darker ink, stroke, larger glyphs (`CourseBanners.ts`).
- Drop zone: one screen-reader message for non-PDF drags; hint text matches (`DropZoneLayer.tsx`). Scrim confirmed on.
- Settings focus return: stale animation-frame callbacks and a stale view in the Escape handler could swallow Escape or lose the opener; the view is now tracked in a ref and focus falls back to the cog (`AppShell.tsx`).
- Verified without change: avatar pins stay under the Jump panel at 1280 and 390 px; hero buttons are focusable native buttons and Enter emits `choose`.
- Not reproduced: transient "0%" rectangle after a Jump flight (10 flights in mock mode, no such DOM element).
Checks: tsc clean (scratchpad config), `npm run build` ok.
Unverified: Space on hero buttons, flights during a running generation job, real screen readers, Firefox/Safari.

## 2026-11-29 — Fixapp lane: review fixes in the app-side code

Owner: Claude

- Session identity: `createMapApi({ subject })` builds one API per signed-in user (`AppShell` memoises it on `subject`); the module singleton and the cached `/me` lookup are gone for real sessions. `AvatarLayer` takes `api` instead of creating its own.
- Real API loads: a sequence counter stops an older load from replacing a newer snapshot (the late caller gets the newest one, subscribers are not notified twice); a failing member progress counts as no completions, a failing member list shows the island without people, a failing group is left out with an `onWarning` (default `console.warn`), all groups failing still rejects; map-loading requests are capped at six at once.
- Dev-only mock: `wantsMockMapApi`, the mock API (dynamic import) and the mock shell session need `import.meta.env.DEV`; the "Mock data" badge too. Production `dist` contains none of `mockApi`, `Sam Fischer`, `tobiishi.mock`, `mock-user`, `Mock data`.
- `DropZoneLayer`: file dragover/drop are always cancelled, also while a page covers the map. `onboarding/avatar.ts`: JPEG/PNG/WebP header size check, images above 40 MP are refused before decoding. Map layers ignore Escape/pointerdown while inert and the avatar frame loop skips its work then. Settings gets the islands from the shell (`MapScreen` `onInput`) instead of calling `loadMap`.
- Files: `map/index.ts`, `map/realApi.ts`, `App.tsx`, `shell/AppShell.tsx`, `shell/MapScreen.tsx`, `shell/README.md`, `shell/views/SettingsView.tsx`, `shell/slots/{AvatarLayer,GenerationLayer,DropZoneLayer}.tsx`, `onboarding/avatar.ts`.
- Checks: strict `tsc` (scratch config) clean and `npm run build` passes after every commit; throwaway node checks with a fake `request` (per-instance subject, stale reload, 404 member / failing group / concurrency peak 6); browser on `?mock=1` and `?mock=1&auth=1` (map with "You" pin, sign-in and onboarding, synthetic drop while Settings is open, header sniff on real canvas JPEG/PNG/WebP and a forged 20000 x 20000 PNG header, Escape from Settings leaves the avatar tag open, Settings materials list without a reload); no console errors.
- Open: real backend and real Cognito not exercised; a group that fails to load is only logged, there is no on-screen warning; a picture whose header size cannot be found is still decoded; two-user sign-out/sign-in checked only at unit level (the mock has a single user).

## 2026-11-29 — Map engine fixes from the code review

Owner: Claude

- Dip during an island swap (`engine.ts`): `restructure` read the dip state before the sink; a page closed (or opened) during the sink left the new tiles at the wrong rest depth. The rest depth is now read after the sink and written into the rise plan.
- Abortable mount (`engine.ts`, `mount.ts`, `mountTypes.ts`, the `mountMap` call in `shell/MapScreen.tsx`): `MountOptions.signal?: AbortSignal`. Aborting during the build frees everything built so far and rejects with an AbortError; the build checks after every await, a failed build is freed too, and during the shader compile the frame loop stops and the canvas goes at once while the renderer is freed when the compile settles (freeing it earlier makes three log failed pipelines). MapScreen aborts its mount in the effect cleanup.
- Failed updates (`mount.ts`, `mountTypes.ts`): each queued update runs in its own try; on failure `current` stays what the engine shows, a `{ type: "error", message }` MapEvent is emitted (engine addition; `src/map/contract.ts` does not list it yet) and later updates still apply.
- Pins (`ui/Pins.ts`): the instanced mesh doubles when more than its capacity (256 at first) is set instead of dropping pins.
- Re-check: `restructure` also stops before the land rebuild when destroyed.
- Checks: strict `tsc` (scratch config) clean and `npm run build` passes after each change. Headless Chrome (WebGPU, agent-browser, port 5192): the dip race reproduced on the old code (new tiles stayed at -1.6 after closing during the sink) and fixed (0; opening during the sink ends at -1.6); aborts at 0–700 ms reject with AbortError, 13 stages on WebGPU and 10 on forced WebGL2, no canvas, `__world` or rAF loop left, no console errors; injected restructure failure emits one error event, no unhandled rejection, the next update applies both topics; 700 pins render (capacity 1024), `projectToScreen` for the last member works, frames median 16.7 ms, max 33 ms in the second after growing; `destroy()` during pending `settled`/`dip`/`celebrateTopic` at six delays: all resolve; 16 mount/destroy cycles with keyboard and audio: window listeners, canvases, rAF rate back to baseline. `/?mock=1` and `transitions.html` (WebGPU and WebGL2) mount without errors.
- Open: a cold 35 s WebGL2 mount on a real weak GPU and a real sign-out during mount in the shell were not exercised (the abort was driven directly through `mountMap`); the app contract copy needs the `error` event and the `signal` option if the app wants them typed.

## 2026-11-29 — Final polish after the end-to-end check

Owner: Claude

- Shell colours (`shell/theme.css`, `shell/shell.css`): the empty state, error and loading messages and the study-group pages reused landing.css rules (`.map-message`, `.auth-actions button`, `.landing .map-empty button:first-child`, `.map-layout`) that read the prototype's grey/blue `light-dark()` tokens, so they turned navy under a dark OS scheme and blue under a light one. The shell surfaces (`.shell-map`, `.shell-page`, `.shell-overlay-host`) now re-point those tokens at the cream map palette and pin `color-scheme: light`; the map background is parchment. Audit found one more leak: landing hover colour and padding on the engine's zoom buttons; fixed.
- Course banner (`ui/CourseBanners.ts`): long titles shrink to a legible minimum and are then cut with an ellipsis; the banner keeps a fixed 70 px screen gap above the pin heads at every zoom (banner lifted, avatar layer unchanged).
- Zoom-in button (`ui/Ui.ts`): when the screen centre is over water, the focus first moves to the land tile nearest the middle of the land in view (or the nearest land); the handler also uses the world after a rebuild.
- Hero Back (`auth/HeroAuth.tsx`): verified with real keys that Escape from Forgot password returns to Sign in, a second Escape focuses the "Log in" hex and Tab moves to "Sign up" (DOM order; from Sign up, Back focuses "Sign up"). Only change: the hex is not focused if the user already moved focus during the shrink.
- Generation (`shell/slots/GenerationLayer.tsx`, `generation/JobChips.tsx`): the card closes on `tobiishi:unfog`; the Ready chip stays and takes focus if it was in the card. Frames show the building pop, the cleared tiles and the regrowth unobstructed.
- Hero to map (`onboarding/Onboarding.tsx`): the last onboarding card stayed on screen during the sink and the cover wipe (it was hidden through a ref only). It now goes at once; frames show sink, hexagon cover, cover with progress ring, rise. The 15 s gap QA saw was not reproduced (warm and fresh sessions: map visible 3.6-4.2 s after the click); the cover with its ring now fills any longer mount.
- Checks: strict `tsc` (scratch config) clean, `npm run build` passes, production bundle has no mock markers after every commit; agent-browser on port 5193 in light and dark schemes (`?mock=1`, `?mock=1&auth=1` sign-up to empty state and to a long course name, `studymap-mount.html`, `transitions.html`); no console errors.
- Open: real-GPU cold mount timing; Firefox/Safari; screen readers.

## 2026-11-29 — Integration summary: hex isles map in the app

Owner: Klaus (orchestration)

- Branch `feature/hexmap-integration` (from `origin/testing`) combines the hex isles map with the app: an embeddable map module (`mountMap`, incremental updates, per-node unfog), a data contract with real and mock APIs (`frontend/src/map/`, `docs/map-contract.md`), an app shell with slots (`frontend/src/shell/`), the hero landing and onboarding (`frontend/src/hero/`, `auth/`, `onboarding/`), a jump-to menu and settings page, drag-and-drop upload onto an island, friend avatar pins with hover badges and progress cards, the generation flow with unfog, and screen transitions (`shell/transitions*.ts`).
- Checkpoints: `git tag -l 'checkpoint/*'` lists each gate (`checkpoint/hexint-1` to `-8`, `checkpoint/hexint-final`). Each lane lives on its own branch `feature/hexint-<lane>` and was merged with a merge commit, so `git log --graph --first-parent feature/hexmap-integration` shows the order.
- Gate used per merge: strict `tsc` over the entry points (scratch config, not committed; TypeScript 7 has no `baseUrl`), `vite build`, page probes, and a grep of the production bundle for mock markers (the mock API, mock auth and the mock session load only in dev builds). Two read-only QA rounds drove the app in headless Chrome in mock mode, and one code review covered the integration code.
- Dev-only mock modes: `?mock=1` (local mock user and data), `?mock=1&auth=1` (full mock sign-up and onboarding; confirm and reset code `123456`), `?mockGeneration=fail|unavailable`.
- Not merged: the backend branch `feature/study-material-generation` (lesson schema and validator only; no endpoint or per-topic status yet). Merge it once an endpoint shape exists; keep both worklog entries.
- Unverified: everything against the real Cognito user pool and the real backend (login, uploads, invites, group and progress calls); real GPU and cold WebGL2 timings; Safari and Firefox; touch devices; screen readers; a real sign-out and sign-in as two real users; a 35 s cold WebGL2 mount on a weak GPU.
- Open: the real generation endpoint and per-topic status (see `docs/map-contract.md`, proposed backend extensions, and `docs/generation-flow.md` for the lesson schema mismatches); other members' running jobs only show after a reload; chapter-level percentages need a backend field; the banner and pin float over empty sea for about a second at the start of the map's rise; the zoom-in button targets the nearest visible land, not the user's own island; queued onboarding PDFs are lost on reload (browsers cannot persist file handles); question of whether course-scoped batches should replace the direct-S3 upload.

## 2026-11-29 — Build the Advanced Control demo island

Owner: Codex

- Seeded a private testing group owned by the requested account. The six chapter levels contain 24 page-referenced study sections and six self-checks. The source PDF and private seed payload were kept out of Git and the static site.
- Added a prototype-style reading view with an outline, takeaway callouts, and revealable answers. The configuration API preserves seeded readings by topic ID across topic edits. The disposable testing seed function was removed after verifying the group and membership.
- Node 22 build, all 63 backend tests, and Git whitespace checks passed.
- Applied a reviewed API-only Terraform update in testing. The health endpoint reported backend revision `d384fae`, and database readiness passed.

## 2026-11-29 — Add math, scored quizzes, and PDF citations to Advanced Control

Owner: Codex

- Added KaTeX display and inline rendering, three-question scored attempts drawn from four curated questions per chapter, and answer explanations. Retrying rotates the questions. Scores are shown for the current attempt. Badge completion remains manual.
- Added a PDF.js pane that opens from chapter and section headings and uses the existing membership-checked material API. Saved the PDF privately in the testing materials bucket and linked all six chapter starts and 24 sections. The source and quiz data stay out of Git.
- Applied the reviewed testing S3 CORS update for browser GET access to signed files. Verified exact PDF bytes, the testing origin response, anonymous denial, the Node 22 build, the chapter page anchors, and 59 LaTeX expressions. Removed both disposable seed functions and their logs. Signed-in visual review remains open.

## 2026-11-29 — Add the lesson tutor and multi-page source preview

Owner: Codex

- Added section-scoped Ask AI and text selection via right-click. Bedrock receives the current lesson and section, returns an explanation or derivation, and private notes remain attached to their section with the selected quote.
- The source pane opens all cited pages in order. It renders pages on demand as the reader scrolls.
- Node 22 frontend build and 64 backend tests passed, including private note persistence and member access checks. Testing deployment verification is tracked below.
- Added a dedicated equation derivation panel that saves the result beside the selected equation. Verified citation parsing against the demo's ranges and gaps.
- Applied testing migration 010, the two JWT-protected insight routes, and the existing Bedrock IAM policy and private runtime endpoint. The role-level inference smoke passed after allowing up to five seconds to connect. No production resources were changed.

## 2026-11-29 — Move AI annotations into the lesson margin

Owner: Codex

- Moved AI answers and derivations to the right margin. Selection opens a contextual Ask AI button or right-click flow. Saved notes retain numbered, color-matched highlights or section references.
- Expanded KaTeX handling to common inline, display, fenced, and standalone equation forms. Bedrock now returns a cleaned-up question for display, with the original still stored.
- Verified six delimited LaTeX formats, the Node 22 build, and all 64 backend tests. A signed-in visual check remains open.

## 2026-11-29 — Real-backend smoke test on the testing site

Owner: Klaus

- Pushed the integration branch to `testing` (fast-forward `0736f5e..6a6b766`); the frontend deploy run succeeded and the testing site served the new build.
- Tested on the deployed site with a Cognito test account, in headless Chrome: hero scene, keyboard activation of "Log in", real sign-in, map with real groups and members (profile picture as the "You" pin), Jump to with real topics, Settings, creating a group (`POST /api/groups` 201), and a PDF upload through the direct S3 flow (create session 200, S3 POST 204, complete 200). Sign-out, sign-up, invites, completion writes and the real generation flow were not exercised.
- Finding: the API intermittently answers `503` for `GET /groups/{id}/members`, `/configuration` and `/materials`. `infra/terraform/backend/main.tf` sets the API Lambda to `reserved_concurrent_executions = 5` and the API Gateway stage to `throttling_rate_limit = 5`, `throttling_burst_limit = 10`. One map load makes about 15 to 20 requests (profile, groups, then per group configuration, members, materials and one progress call per member), so a single user can be throttled and several users certainly will. When `/configuration` fails the tolerant loader leaves that group off the map (it logs a warning; there is no on-screen notice).
- Client mitigation: `api()` retries idempotent GETs on 429, 502, 503 and 504 up to three times with jittered backoff (honours `Retry-After`; writes are never retried), and map loading runs at most 3 requests at once (was 6).
- Backend follow-ups: raise the throttling and concurrency limits for the testing and production stages, and add one aggregate read (groups with topics, members, progress and material counts) so a map load is a single request. Until then a heavy session can still lose a course from the map temporarily.
- A short-lived access token was printed once to the local tool output by a debugging command; nothing was stored.
## 2026-11-29 — Study material generation: lesson schema and source validator

Owner: Claude (branch `feature/study-material-generation`, branched from `feature/hexmap-integration`)

- Roadmap items 2 and 5: nothing yet turns published knowledge into lecture material. Added a closed lesson schema (`app/lesson_schemas.py`: sections anchored to source pages, terms defined before use, why / watch-out / exam-link callouts, self-contained questions, a short assessment) and `app/services/lessons.py`, which rejects a lesson whose citation points outside the course's uploaded pages or whose quote is not on the cited page. It reuses the existing `Citation` type and calls no model.
- Generation is local for now: no shared AWS resources are used. Generated lessons are written outside the repository; only code, prompts and synthetic fixtures are committed.
- Checks: new `tests/test_lessons.py` (5 tests, synthetic data) pass; the existing suite still passes (62 tests, 41 skipped as before) on Python 3.12 in a scratch virtualenv.
- Open: lesson generation prompt and runner; review/publish wiring through the existing proposal flow; quality of Nova Lite output is untested (local generation uses a different model); exercise and exam processors.
- Follow-up (same day): `app/services/lesson_export.py` converts a validated lesson into the frontend's `lesson/1` shape (`frontend/src/prototype/api/types.ts`), so the existing lesson view renders generated lessons unchanged. All model text is HTML-escaped (the view treats block and question HTML as trusted), line breaks in questions become `<br>`, multiple-choice questions map to `mcq`, free-answer questions to the self-graded `blurt` type, terms to the glossary, callouts to `why` / trap / exam-link markup, citations to the block's slide reference. `tests/test_lesson_export.py` (4 tests incl. an HTML-injection case).
- Dev hook: the mock `getLesson` falls back to `/local-lessons/<id>.json` (`frontend/public/local-lessons/`, gitignored via the new `frontend/.gitignore`) so generated lessons stay out of the repository. Checked in headless Chrome on the real lesson page (`prototype-lesson.html?lesson=...`) with two converted lectures: outline, chapters, margin notes, callouts and tabbed question sets render, no console errors. Not checked: every question type visually, KaTeX on all generated math, the tutor panel, TypeScript type check.
- Limits: `source.img` is empty (no page images yet), so the slide pop-up has nothing to show; free-answer questions are not machine-graded; the question title is a truncated prompt; generated lessons are not yet stored or served by the backend; no database is available locally, so DB-backed tests are skipped here.

## 2026-11-29 — Open-join study groups (backend)

Owner: Klaus (branch `feature/hexint-openjoin`, from `feature/hexmap-integration`)

- Added migration `011_open_join.sql` (`study_groups.open_join boolean NOT NULL DEFAULT false`; no new grant needed, the table-level SELECT from 001 covers it, and the app role gets no UPDATE on it). Added `GET /api/groups/public` (declared before `/{group_id}` routes; max 50, ordered by name, no owner or member IDs) and `POST /api/groups/{group_id}/join` (204, idempotent, 404 for missing or non-open groups, same `FOR UPDATE` lock as invitation acceptance). Existing membership checks are unchanged.
- No API route flips the flag by design; the admin SQL runbook is in `backend/README.md`.
- Checks: new `tests/test_open_join.py` (3 offline route tests with a fake connection ran and passed; 1 PostgreSQL test written but skipped, no database locally). Full suite 77 tests, 44 skipped, OK, on Python 3.14 in a scratch virtualenv.
- Open: run migration 011 and the publish SQL on the testing database; the DB-backed test has not been executed.
- Follow-up (same day): added `POST /api/groups/{group_id}/leave` (204; 404 for non-members or a missing group; 409 for the owner; same `FOR UPDATE` lock as join and removal). The `study_group_topic_progress` and `lesson_insights` foreign keys to `study_group_members` are `ON DELETE CASCADE`, so the caller's progress and insights are deleted on leave (keeping them would need a schema change; not done). Tests: 3 offline route tests ran and passed, 1 DB-backed test skipped (no PostgreSQL locally). Full suite: 81 tests, 45 skipped, OK.
## 2026-11-29 — Real lessons from the map, completion refresh, discover and join

Owner: Klaus (branch `feature/hexint-lessons`, from `feature/hexmap-integration`)

- Map status now comes from the backend: a topic is `generated` iff its configuration topic has a non-null `lesson`, `done` when the current user completed it, otherwise `fogged` (shrouded, no card, not clickable). The index-0, any-completed and lecture-count rules are gone; the map load no longer reads `/materials`.
- Extracted `features/groups/LessonReader.tsx` (quiz, margin tutor, source pane, Mark complete) from `IslandView`, which now uses it. The shell opens it as a full page over the map (`shell/views/LessonView.tsx`) via new `MapApi.getTopicLesson`; "Mark complete" goes through `MapApi.markComplete`, so progress, done state and avatar refresh immediately, and the button is disabled once done. Removed `openLesson.ts` and the "can't be opened here yet" path; the generation card offers Generate only in mock mode.
- Discover study groups (`shell/views/DiscoverView.tsx`, seeded SVG island previews, name, clamped description, member count only, Join / Joined): `listPublicGroups` and `joinPublicGroup` in the real and mock clients (contract: `GET /api/groups/public`, `POST /api/groups/{id}/join`; 404/501 gives a friendly empty state). Entries: map empty state, jump menu footer, Settings. After joining, the map reloads and flies to the new island. `api()` now throws `ApiError` with the HTTP status.
- Removed `prototype.html`, `prototype-lesson.html`, `src/prototype/{map,lesson}`, `studymap-lab/{b-diorama,d-townmap,e-parchment}` and their Vite inputs (nothing referenced them). Kept `studymap-lab/{core,f-isles}`, `src/prototype/{tokens.css,api}`, hero/transitions/mount demo pages.
- Checks: strict `tsc` (scratch config) clean except one existing error in `LessonSource.tsx` (`isEvalSupported`); `npm run build` green; no mock markers in `dist`. Driven in headless Chrome with `?mock=1`: ready topic opens the reader, fogged house does nothing, Mark complete moves the avatar on the map, Esc returns, Discover lists four groups (long name and description, 360 px width), Join adds the island with member pins and flies to it.
- Not verified: real backend (no Cognito locally), the Groups-page flow at runtime (type-checked only), tutor and source pane in the real reader, public-group endpoints (backend agent's work).
- Follow-up (same day): Leave. `MapApi.leaveGroup` (`POST /api/groups/{id}/leave`: 204, 409 owner, 404 not a member; the mock refuses the owner and drops the user's progress). The confirm step says "Leaving removes your progress and notes in this group." with Cancel, on the Discover page and on the map.
- Map-native Discover (no engine changes): `MapScreen` feeds the engine, through the existing `update`/`restructure` path (one WebGL context), a second island set built from the group ids (`shell/discover.ts`: `discover:<id>` islands of 2 to 4 topics, no members, `interactive: false`). Your islands sink, the small public islands rise (the engine's own swap animation), the camera frames all, and `slots/DiscoverLayer.tsx` anchors a card (name, member count only, Join or Leave) to each island. Your own groups that are not public are included so every own group can be left. Back reverses the swap and flies to a group joined meanwhile. Falls back to the Discover page for reduced motion, widths up to 600 px, an empty or failing public list, a missing backend, or an engine error. Limits: the swap takes several seconds on software WebGL; with many groups the archipelago is larger than the widest zoom, so off-screen cards stick to the screen edge (pan to reach the island); the engine banner shows the name, the member count is on the card.

## 2026-11-29 — Owner controls for study groups (frontend)

Owner: Klaus (branch `feature/hexint-ownerctl`, from `feature/hexmap-integration`)

- `MapApi.deleteGroup` (`DELETE /api/groups/{id}`) and `MapApi.setGroupOpen` (`PUT /api/groups/{id}/open`, `{"open": bool}`) in the real and mock clients; `StudyGroup.openJoin` from `open_join`. 404/405/501 reject with `OwnerControlsUnavailable`, shown as "Not available on this server yet."; 403 becomes "Only the owner of this study group can do this." The mock enforces ownership, updates the public list (a group opened in the mock appears in Discover) and removes the island on delete; `?mockOwnerCtl=unavailable` simulates an older backend.
- `features/groups/OwnerControls.tsx`: "Open to everyone" switch (role=switch, explains visibility and that members stay) and "Delete this group" with a typed-name confirmation naming what is deleted. Renders nothing for non-owners. Shown at the end of the group configuration screen (`GroupConfiguration`, owner only; `Groups` takes `mapApi` and `onGroupDeleted`) and under "Groups you own" in Settings > Study groups. After a delete the shell returns to the map (reloaded through the API subscription); controls disable while a request is pending, Escape cancels the confirmation.
- Checks: strict `tsc` (scratch config) clean except the existing `LessonSource.tsx` `isEvalSupported` error; `npm run build` green; no mock markers in `dist`. Driven in headless Chrome with `?mock=1` at 1280 and 390 px: toggle on/off and double click (one request), a 120-character group name without horizontal overflow, Esc, Enter and button delete, island removed, unavailable-server messages, opened group appears in map-native Discover.
- Not verified: real backend (routes are being implemented), the configuration screen in `Groups.tsx` at runtime (it uses the real API only, so it cannot run under `?mock=1`; type-checked only), Discover list refresh (Discover loads on open, there is no cache to invalidate). Pre-existing: the "Add files to ..." button in Settings overflows at 390 px with a very long group name.
- Follow-up 2 (same day): migration 012 opens the group named exactly `Advanced Control`; migration 013 grants `DELETE` on `study_groups` and `UPDATE (open_join)` and rebuilds every non-cascading foreign key that points at group-owned tables (materials, material_uploads, processing_jobs, graph tables) with `ON DELETE CASCADE`, so deleting a group cannot fail on a foreign key. New routes `DELETE /api/groups/{id}` and `PUT /api/groups/{id}/open` (owner only: 404 non-member, 403 other members); `GET /api/groups` returns `open_join`. S3 objects are not deleted (documented limitation). Docs: README runbook (manual SQL kept as fallback), `docs/map-contract.md` backend rows. Tests: 4 offline owner-route tests ran and passed; DB-backed tests (open/close/delete, migration 012 exactness) skipped without PostgreSQL, so migration 013's DO block has never executed. Full suite: 87 tests, 47 skipped, OK.
- Follow-up 3 (same day, validation against real PostgreSQL 17 + pgvector 0.8.7, throwaway local cluster): full chain 001..013 from an empty database via `app.db.migrate` recorded revisions 1..13 and was idempotent on a second run. A seeded pre-013 database (four groups incl. `Advanced Control`, `Advanced Control ` and `advanced control`, with members, invites, courses, materials, chunks, knowledge graph, publications, research jobs, progress, insights) went through 012 and 013: only the exact-name group opened, all 15 NO ACTION foreign keys became CASCADE (constraint definitions identical to a fresh chain, row counts unchanged), and `DELETE FROM study_groups` as `tobiishi_app` removed the group and every dependent while the other group's rows stayed. No SQL bug found. Full suite with `TOBIISHI_TEST_DATABASE_URL`: 88 tests, 0 skipped, OK (new test asserts no non-cascading FK remains). Terraform: the five routes are in `local.group_routes` in `infra/terraform/backend/main.tf`; `terraform fmt -check` and `validate` pass (validate needs a `backend/.build/api.zip`); manual-deploy and state-import runbook in `backend/README.md`. Not done: nothing run against AWS or the live stack; tests connect as superuser so app-role grants were checked by hand only.

## 2026-11-29 — Deploy open-join backend to testing without Terraform

Owner: Klaus

- The testing stack's Terraform state is local to a teammate, so the deploy bypassed Terraform: the three testing Lambdas were updated in place with the integration build, the migrate Lambda ran (schema revision 13), and five API Gateway routes (public list, join, leave, owner delete, owner open toggle) plus their Lambda invoke permissions were created with the AWS CLI. `RELEASE_SHA` was set by hand to the deployed commit.
- Rollback artefacts: the previous code zips of the three functions were saved outside the repo before the update. Migrations 011 to 013 are additive or idempotent and are not rolled back.
- Verified live with the test account and a throwaway second user (deleted afterwards): the public list shows only open groups without owner or member ids; a non-member gets 404 on a closed group's content; join, completion, leave (progress removed by design), owner-only open and delete (403 for members) all behave as specified. The pre-generated course was left unchanged.
- Follow-up for whoever owns the testing Terraform state: import the five routes and their Lambda permissions (addresses in `backend/README.md`) and run `terraform plan` before the next apply; the code, `RELEASE_SHA` and these routes were changed by hand. The testing API also lacks routes that `main.tf` defines (MCP and `/courses/{proxy+}`); they were missing before this deploy.

## 2026-11-29 — Ask AI 503 and narrow-reader back bar

Owner: Klaus (branch `feature/hexint-askfix`, from `feature/hexmap-integration`)

- Ask AI: live logs show a single `Lesson inference failed: ModelErrorException` (Lambda duration 6.8 s) for `eu.amazon.nova-pro-v1:0`, i.e. Bedrock rejected the model's own output. It could not be reproduced locally: 18 real calls with equations, backslashes, unicode, long selections, "Explain briefly." and derivation mode all succeeded, and the answers carry `\(`/`\[` correctly. The failure is therefore intermittent and the exact trigger is unknown (the seeded lesson is private). `structured()` gains `model_error_retries`; the insight route allows one retry (budget now 2 calls inside the same 23 s), the retry uses temperature 0.3 so it does not repeat an identical output. Only `ModelErrorException` is retried; the 5/min limit and exception-class-only logging are unchanged. Tests: two offline tests in `backend/tests/test_bedrock.py`.
- Narrow reader (<= 800 px): "Back to map" now sits in a solid sticky `.lesson-bar` (full width, own background and bottom rule, no top padding on `.level-view`) so text scrolls beneath the bar instead of behind a loose button; section anchors keep a scroll margin below it. At wider widths the layout is unchanged.
- Checks: backend suite 90 tests OK with local PostgreSQL; `npm run build` green with no mock markers in `dist`; headless Chrome `?mock=1` at 390, 800 and 1280 px: bar solid and at the top while scrolling, outline chip scroll lands below the bar, Escape returns to the map.
- Follow-up (Ask AI, `ValueError` 503): `structured()` raised plain `ValueError` for truncation, a missing or duplicated tool call, and pydantic schema failures (`ValidationError` is a `ValueError`). They are now `StructuredOutputError` with a content-free `reason` (`truncated`, `no_tool`, `schema`), logged as e.g. `StructuredOutputError (schema)`, and share the single bounded retry (temperature 0.3) with `ModelErrorException`. The insight route asks the model for an unbounded-length shape and trims it to the stored limits (heading 160, 6 paragraphs with overflow folded into the last, question 400) instead of failing; the prompt asks for at most 6 paragraphs and a short heading; `max_tokens` 1000 to 1400. Real Bedrock: 20 calls with the old settings all passed (one derivation reached the 6-paragraph limit); 12 calls with the new settings gave 11 ok and 1 `no_tool` after the retry, cause of that one not captured (call cap reached). Backend suite: 92 tests OK with PostgreSQL.

## 2026-11-29 — Translucent UI and teardrop pins

Owner: Klaus (branch `feature/hexint-graphics`, from `feature/hexmap-integration`)

- New `frontend/src/shell/glass.css` (frosted translucent fill, light edge, backdrop blur) for the settings cog, jump menu, zoom buttons, edge panel, avatar tag cards, hero login card and settings page; the engine card, note and zoom buttons in `ui/Ui.ts` get the same look.
- Loading text ("Loading your study map", hero notices) is a floating glass banner with a time-of-day glow (`shell/timeOfDay.ts` sets `data-tod` on the root); in the transition cover the banner floats above the ring.
- Map pins are teardrops with a lilac rim, and the "You" tag floats above in a white label.
- Checks: `vite build` green. Not yet checked visually in a browser.

## 2026-11-29 — Owner lesson import API

Owner: Klaus (branch `feature/hexint-lessonapi`, from `feature/hexmap-integration`)

- `PUT` and `DELETE /api/groups/{g}/topics/{t}/lesson` (owner only; 403/404 as the other owner routes): lessons no longer need direct SQL. The body is validated by a strict pydantic `lesson/2` schema (`backend/app/lesson_import.py`): the shape the reader renders plus optional additions (`goalMinutes`, `keyFormulas`, `glossary`, section `gist`/`why`/`callouts`, question `kind` mcq|num, `wrong`, `hints`). Unknown keys, duplicate section titles or question ids, bad `correctIndex`, NUL characters and bodies over 400 KB give 422 with a message list. The input is stored as sent.
- Choice: the write does not bump `configuration_revision` (content, not configuration), so an open configuration form is not invalidated; the configuration `PUT` still preserves lessons by topic id.
- Also: both routes in `local.group_routes` and the manual-deploy runbook; README and `docs/map-contract.md` rows. Nothing deployed or pushed.
- Checks: `terraform fmt -check` and `validate` pass; full backend suite with local PostgreSQL 17 passed (102 tests), 10 lesson tests, 1 DB-backed test skipped without a database.
## 2026-11-29 — Scroll-book lesson reader

Owner: Klaus (branch `feature/hexint-scrollreader`, from `feature/hexmap-integration`)

- The lesson reader renders the optional lesson/2 fields (see `docs/map-contract.md`): gist, "Why it matters", callouts by kind, key formulas strip, reading goal, glossary popovers; the quiz gains numeric questions with tolerance and unit, a hint ladder and per-wrong-option messages. Old lessons render as before (`pages`, `takeaway` and `check` are now optional in the types).
- Files: `features/groups/` (`LessonRich.tsx`, `lessonRich.css`, `LessonReader`, `LessonQuiz`, `LessonTutor`, `LessonMath`, `GroupConfiguration` types), `map/mockApi.ts` (mock "Sorting" lesson with every field).
- Checks: strict `tsc` clean apart from the known `isEvalSupported` error; `npm run build` green, no mock markers in `dist`; headless `?mock=1` at 1280 and 390 px, including long titles and callouts, empty glossary, wrong numeric input, wrong mcq option and a keyboard-only glossary open and Escape. Not verified: the backend validator (built in parallel), the PDF source pane with a lesson that uses the new fields, screen reader output.
## 2026-11-29 — Community dashboards as ships

Owner: Klaus (branch `feature/hexint-community`, from `feature/hexmap-integration`)

- Community-published dashboards are listed in `/community/manifest.json` (static, same origin, failures silent) and shown as ships orbiting the island whose title equals the manifest `course`. Clicking, tapping or keyboard-activating one emits the new map event `shipSelect`; the shell opens `CommunityView`, a full-page overlay with a sandboxed iframe (`allow-scripts` only), friendly failure state and an "Open in a new tab" link for `/community/` entries. Entries are validated (`/community/` prefix, no `//`, `..`, scheme or backslash).
- Files: `studymap-lab/f-isles` (`Ships.ts` orbits, `ui/ShipTags.ts`, `mount.ts`, `mountTypes.ts`, `engine.ts`, `data/types.ts`), `map/` (`community.ts`, `mockCommunity.ts`, `MapApi.listCommunityDashboards`), `shell/` (`CommunityView.tsx`, `AppShell.tsx`, `MapScreen.tsx`), `docs/map-contract.md` ("Community ships").
- Checks: strict `tsc` (only the known `isEvalSupported` error in `LessonSource.tsx`), `npm run build`, no mock markers in `dist`; headless Chrome `?mock=1` at 1280 and 390 px: ships near the island, hover and focus tooltip, click and Enter open the overlay, Escape closes and returns focus to the chip, sandbox attribute checked in the DOM, `//evil`, `javascript:`, `/community/../x` and an encoded `..` refused (no iframe), failed load shows the message, reduced motion and Discover still work, note ships still open their card.
- Open: the real manifest and hosting are prepared elsewhere and were not tested; a host that answers missing `/community/` paths with the app's `index.html` (status 200) would load the app inside the sandboxed frame instead of the failure message.
## 2026-11-29 — Reader fixes from live QA

Owner: Klaus (branch `feature/hexint-readerfix`, from `feature/hexmap-integration`)

- Lesson text: backtick spans render as `<code>` (never math-processed); math is only `\( \)` and `\[ \]` (a `$` is plain text); a failing KaTeX fragment shows its TeX in a muted `<code>` instead of the red error block; `- `/`• ` lines become `<ul>`, `1. ` lines `<ol>`, blank lines separate paragraphs (section body, why, gist, callouts, glossary, quiz prompts/hints/explanations). Callouts show the kind as a badge and a custom title only when it does not repeat the kind label. Inline math in the lead line, gist, outline chips, section titles and key formulas; plain-text aria labels.
- Numeric questions are text inputs parsing `0.5`, `.5`, `1/2`, `-3/4`, `1e-3`, `0,5` with an inline message for garbage. Key formulas scroll inside their own container. Quiz legend no longer straddles the fieldset border; the Ask AI button sits below the selection.
- Community overlay: loading state no longer restarts after the frame loaded (effect keyed on strings, `load` remembered). Favicon `public/favicon.svg`. Settings "Groups you own": reloads when the map's groups change, retries a failed read once, shows a loading or "Try again" state instead of silently listing nothing.
- Files: `frontend/src/features/groups/` (`LessonMath`, `LessonRich`, `LessonQuiz`, `LessonReader`, `LessonTutor`, `lessonRich.css`), `shell/views/CommunityView.tsx`, `shell/views/SettingsView.tsx`, `map/mockApi.ts` (extended "Sorting" lesson, `?mockGroups=flaky`), `index.html`, `public/favicon.svg`.
- Checks: strict `tsc` (only the known `isEvalSupported` error), `npm run build`, no mock markers in `dist`; `?mock=1` at 1280 and 390 px. Not verified: the community and Settings causes against the real backend.
## 2026-11-29 — Reading progress API

Owner: Klaus (branch `feature/hexint-readprog-api`, from `feature/hexmap-integration`)

- Migration `014_topic_reading.sql`: `study_group_topic_reading` (percent 0..100, `updated_at`, cascades with the membership row); app role gets `SELECT, INSERT` and column-level `UPDATE (percent, updated_at)`. Idempotent.
- `PUT /api/groups/{g}/topics/{t}/reading` (`{"percent": int}`, 204): one upsert keeping the maximum, so reading progress never decreases; same membership and topic checks as completion (now a shared helper). `GET /members/{sub}/progress` gains `reading: {topicId: percent}` additively. Completion is untouched.
- Files: `backend/app/routes/groups.py`, `backend/app/sql/014_topic_reading.sql`, `backend/tests/test_topic_reading.py`, `backend/README.md`, `infra/terraform/backend/main.tf` (route list), `docs/map-contract.md`.
- Checks: full backend suite with local PostgreSQL 17: 112 run, 0 failed, 0 skipped (54 skipped without a database); upsert verified under the `tobiishi_app` role with the column grant; `terraform fmt -check` and `validate` pass.
- Open: not deployed; the route and migration 014 must be rolled out (migration first) before the frontend calls it.
## 2026-11-29 — Reading progress in the course

Owner: Klaus (branch `feature/hexint-readprog-ui`, from `feature/hexmap-integration`)

- Problem: the reader's per-chapter percent lived only in localStorage, so the map and the rest of the course knew only "completed". The reader now reports it to `PUT /groups/{g}/topics/{t}/reading` (debounced about 4 s, flushed with `keepalive` on close, tab hide and pagehide, monotonic, errors ignored, 20 s backoff after a failure) and the rail shows max(local, server) while section checkmarks stay local. A full chapter shows a hint in the rail footer; completion stays explicit.
- Map: `loadMap()` reads `reading` from each member's progress call (no extra requests); the current user's partial chapters get `MapTopic.progress` (ring, level card "In progress · 43%"), jump menu rows show "43%" or "Done", avatar hover and click cards show "N% through the K available chapters" (average of 100 for completed else the reading percent over generated chapters) plus up to three chapters in progress, next to "1 of 11 buildings completed". After leaving the reader the map updates without a reload (optimistic, `withReading`).
- Files: `map/` (`api.ts`, `realApi.ts`, `mockApi.ts`, `mapping.ts`, `index.ts`), `api/client.ts` (optional `keepalive`), `features/groups/` (`useReadingProgress.ts`, `LessonReader.tsx`, `studybookLayout.css`), `shell/views/LessonView.tsx`, `shell/slots/edge/` and `shell/slots/avatars/`, `studymap-lab/f-isles` (`mountTypes.ts`, `ui/Ui.ts`), `docs/map-contract.md`.
- Mock: seeded partial chapters for several members, the old random ring values removed; `?mockReading=unavailable` for the older-backend case.
- Checks: strict `tsc` (only the known `isEvalSupported` error), `npm run build`, no mock markers in `dist`; scripted fake-clock check of the report scheduler (12 assertions: one request after the quiet period with the latest value, none when not increased, immediate keepalive flush, backoff and retry); `?mock=1` at 1280 and 390 px (rail percent, flush on close visible in the map within 0.5 s, reload persistence, Done, older-backend case without errors).
- Not verified: the real backend route (built in parallel), `keepalive` delivery on a real page close, the Amplify session lookup finishing in time on `pagehide`. In the older-backend case the real client still shows the percent on the map for the current session only (not after a reload).
