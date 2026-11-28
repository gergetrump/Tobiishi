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
