# Commented project file structure

Date: 2026-11-28
Owner: Codex

## Summary
- Created the lean FastAPI backend and React frontend skeleton with purpose comments in every placeholder file.
- Included source extraction, proposal generation, publication, island mapping, read-only MCP, and focused test locations.
- Used a descriptive `//` property in package.json because JSON does not support comments.

## Files
- Added placeholder files under `backend/` and `frontend/`.
- Added `docs/knowledge-item-rules.md`, `docs/island-level-rules.md`, `.env.example`, and `.gitignore`.
- Added this work log.

## Checks
- Verified every backend/frontend placeholder has a purpose description and no application implementation.
- Parsed Python placeholders as empty syntax trees and checked TypeScript, Markdown, HTML, TOML, and environment placeholders contain only comments.
- Parsed the frontend package manifest successfully as JSON with only its descriptive property.

## Decisions and follow-up
- The files contain no application implementation or dependencies; the project is not runnable yet.
- Configure dependencies, tooling, environment variables, and database migrations during implementation.
