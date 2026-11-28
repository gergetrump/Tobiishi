# Agent instructions and work log convention

Date: 2026-11-28
Owner: Codex

## Summary
- Added repository instructions for agents to keep one Markdown work log per substantive task.
- Chose per-task files so three contributors can work in parallel without editing one shared log.

## Files
- `AGENTS.md`
- `CLAUDE.md`
- `docs/worklog/README.md`
- `docs/worklog/2026-11-28-agent-instructions.md`

## Checks
- Reviewed repository contents and confirmed no existing agent instruction files or implementation stack.
- Confirmed all four new Markdown files exist, both instruction files require a per-task log, and the referenced work log template path exists.
- Obtained an independent review of the proposed MVP directory structure; it recommended a lean FastAPI layout over the earlier TypeScript monorepo.

## Decisions and follow-up
- `AGENTS.md` and `CLAUDE.md` use the conventional names recognized by coding agents.
- FastAPI, Cognito, PostgreSQL, S3, Bedrock, and React are recommendations, not yet implemented project decisions.
- Implement the backend layout and data schema only after the team accepts the stack and the first upload workflow is specified.
