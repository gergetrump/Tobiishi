# Project agent instructions

This repository is for a study-group app. The current MVP centers on uploaded course material, a shared source-backed knowledge graph, a course island with topic and exercise levels, review and publication of proposed changes, and level-scoped website chat powered by a member's connected local AI client. The individual memory graph is out of scope for now. Architectural choices discussed in chat are proposals until implemented or recorded as decisions.

Use the root [MVP roadmap](ROADMAP.md) as the source of truth for MVP scope, status, and development priorities. Update it when a change affects MVP scope or milestone status.

## Keep it simple

Implement only the work the user explicitly requests. Choose the simplest approach that meets the current requirement; avoid speculative features, abstractions, dependencies, and infrastructure.

## Git workflow

- Fetch the latest remote branches and start every feature or fix from `origin/main` on a dedicated `feature/<short-name>` branch. Use a separate worktree if the current checkout has unrelated changes.
- Keep commits on the feature branch while developing. Run the relevant checks, then open a pull request to `main`. Use the pull request's isolated preview for review once the preview pipeline is configured.
- Merge reviewed changes to `main`. The `testing` branch remains in the repository but is no longer part of the development flow.
- Preserve branch history and concurrent changes. Use a force push only at the user's explicit request, with an explicit lease against the expected remote commit.

## Work log

Use the single shared `docs/worklog.md` for substantive tasks. Add a short entry with the date, task, and owner. Do not add entries for routine questions or tiny edits.

Update your entry as work progresses and before finishing. Record what changed, why, files affected, checks run and their results, and any open decisions or follow-up work. If a task changes only documentation, record the documentation checks performed. Do not include secrets or private course content.

Keep code changes and their work log entry in the same pull request.
