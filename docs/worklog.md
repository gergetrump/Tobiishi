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

## 2026-11-28 — Standalone study frontend prototype

Owner: Claude

- Added two standalone pages, `frontend/prototype.html` (course map) and `frontend/prototype-lesson.html` (lesson view), registered as Vite build inputs. The login app is unchanged.
- Added a typed `StudyApi` adapter with a mock implementation (original dummy island and lessons, learner state in `localStorage`, a canned streaming tutor) so the frontend can be iterated on while the backend is extended. See `frontend/src/prototype/README.md` for the contract and how to swap in real endpoints.
- Lesson view: outline sidebar, pacer and clock, question sets (multiple choice, predict, numeric, table, reveal, own questions) that withhold hints and solutions until an attempt, margin tutor threads with pinned answers, and a slide peek. Tutor edits to lesson material and a PDF viewer are not included.
- Files: `frontend/prototype*.html`, `frontend/public/prototype/`, `frontend/src/prototype/`, `frontend/vite.config.ts`, `frontend/README.md`.
- Checks: `npm run build` succeeds. Manually checked in a browser: map renders with progress, map to lesson navigation, KaTeX rendering, answering questions with wrong-answer feedback, persistence across reload, tutor streaming, slide dialog, peek drawer, clock, and a 390px-wide viewport, with no console errors.
- Open: reconcile the adapter shapes with `backend/app/schemas.py`; decide how learner state, lesson content and tutor replies map onto backend routes; replace `MapView` with the final map design.

