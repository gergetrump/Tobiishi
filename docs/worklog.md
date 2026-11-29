# Work log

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

## 2026-11-29 — Continue live PDF-to-graph validation

Owner: Codex

- Continued PR #11 on `feature/live-knowledge-graph` after the signed-in preview run stopped at page 4. Kept the PDF outside the repository. Clarified that recurring slide decoration and an unexplained research showcase are not substantive knowledge, and made model validation failures report only a schema field/error category and saved page, without exposing model output or course text.
- Files: `backend/app/services/generation.py`, `backend/app/worker.py`, `backend/tests/test_processing_jobs.py`, `docs/worklog.md`.
- Checks: 20 focused tests passed (7 database tests skipped); full local backend suite passed 67 tests (40 database tests skipped); `git diff --check` passed. PR #11 backend CI, preview build, and isolated preview deployment passed for commit `3db43cc`.
- The 58-page preview job advanced to page 29 but failed on a later item validation error at page 30. The user narrowed this live acceptance check to the first 14 slides. Created and uploaded a 14-page copy outside the repository. That job committed 11 pages but exhausted its three automatic attempts on page 12 with a safe `ValueError` category. Its batch remains `generating`, and nothing was published.
- Open: diagnose the page-12 failure if continuing PDF validation, then review the 14-page batch's classifications and citations, publish appropriate items, and verify the graph. PR #11 remains open; the live upload-to-graph acceptance check has not passed.
- The preview's collapsed item display omitted proposal fields needed for human review. Added a full batch JSON viewer and download using the existing authenticated batch response, including item IDs, kinds, actions, citations, links, and notices. File: `frontend/src/features/knowledge/GraphPreview.tsx`. Frontend Vite build and Git whitespace check passed. The batch remains unpublished.
- PR #11's preview build and isolated deployment passed for `00e6dd5`. Downloaded and parsed both complete saved batch responses outside the repository: the 14-page excerpt has 8 item proposals and no links; the original upload has 32 item proposals and 9 links. Both batches remain unpublished.

## 2026-11-28 — Validate the live PDF-to-graph path

Owner: Codex

- In progress: testing the isolated preview path from an authorized introduction PDF through Bedrock proposals, uploader review, publication, and source-backed graph reads. The PDF stays outside the repository.
- A live local AWS check confirmed Nova Pro structured calls and 1024-dimensional Titan embeddings. Sampling image-heavy and administrative PDF pages exposed malformed Nova output and an excessive per-page output budget. Kept the required item `title` in the generated tool schema, added a bounded validation retry and explicit absent-value normalization, reduced the page output bound, and made per-page classifications visible in review notices. An administrative page that also receives suggested items is classified with a visible review notice instead of silently publishing them.
- Added preview controls to inspect source pages and processing notices, edit or reject items, and save review changes before publication. Files: `backend/app/bedrock.py`, `backend/app/schemas.py`, `backend/app/services/generation.py`, `backend/tests/test_bedrock.py`, `frontend/src/features/knowledge/GraphPreview.tsx`, `docs/worklog.md`.
- Checks so far: all 58 PDF pages rendered with the worker's image bounds; direct Nova and Titan calls succeeded; sample image-heavy and administrative pages produced valid page proposals after fixes; 64 local backend tests passed with 40 database-dependent tests skipped, frontend Vite build passed, and Git whitespace checks passed. The complete preview upload, worker processing, human review, and graph publication are still pending.
- PR #11 passed its full backend CI suite and deployed an isolated preview with the expected backend revision and healthy readiness. A signed-in uploader created a disposable preview group/course and queued the authorized PDF; the worker reached a generating batch. Its first page was misclassified as knowledge, so the prompt now explicitly treats title and staff slides as administrative. A local live model check confirmed that classification after the change. Full processing and review remain in progress.
- The worker committed the first three pages. A later visual page repeatedly closed a 4,000-token Bedrock response locally but completed with a 2,000-token response. Page generation now starts with 2,000 tokens and retries at 4,000 only on truncation. The materials list now exposes safe job errors and attempt counts so failures are visible in the preview UI. The in-flight batch may need its early administrative proposals rejected during review.
- The live preview job exhausted its retries at 3/58 pages before the reduced output bound deployed. Added a retry control to the preview so the uploader can resume this failed job from its checkpoint after deployment. No batch was published.
- The first retry still stopped at 3/58 pages. Added a safe failure category and saved page number to the job error, without persisting exception text or course content, to identify the actual worker failure on the next retry. Files also include `backend/app/worker.py` and `backend/tests/test_processing_jobs.py`. Publication remains pending.
- A local reproduction of page 4 with earlier draft references found two model mistakes: it reused a supplied item UUID as a new `temp_id`, and tried to merge into an unpublished draft reference. The processor now keeps supplied UUIDs as link targets, gives the new proposal a separate stable ID, and leaves draft-targeted duplicates for review. A live local page-4 call completed with these rules; focused tests cover both cases. The in-flight preview still needs a new deployment and retry.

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
