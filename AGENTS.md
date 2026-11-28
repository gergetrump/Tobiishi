# Project agent instructions

This repository is for a study-group app. The current MVP centers on uploaded course material, a shared source-backed knowledge graph, a course island with topic and exercise levels, review and publication of proposed changes, and read-only MCP access for group members. The individual memory graph is out of scope for now. Architectural choices discussed in chat are proposals until implemented or recorded as decisions.

Use the root [MVP roadmap](STUDY_GROUP_MVP.md) as the source of truth for MVP scope, status, and development priorities. Update it when a change affects MVP scope or milestone status.

## Keep it simple

Implement only the work the user explicitly requests. Choose the simplest approach that meets the current requirement; avoid speculative features, abstractions, dependencies, and infrastructure.

## Git workflow

- Fetch the latest remote branches and start every feature or fix from `origin/testing` on a dedicated `feature/<short-name>` branch. Use a separate worktree if the current checkout has unrelated changes.
- Keep commits on the feature branch while developing. Run the relevant checks, then push the branch and merge it into `testing` through a pull request when available. Use a normal merge and push if PR tooling is unavailable and the user has authorized the merge.
- Verify the testing deployment after merging. Promote `testing` to `main` only for a milestone the user approves. Open a promotion pull request when available and verify the production deployment after merging.
- Preserve branch history and concurrent changes. Use a force push only at the user's explicit request, with an explicit lease against the expected remote commit.

## Work log

Use the single shared `docs/worklog.md` for substantive tasks. Add a short entry with the date, task, and owner. Do not add entries for routine questions or tiny edits.

Update your entry as work progresses and before finishing. Record what changed, why, files affected, checks run and their results, and any open decisions or follow-up work. If a task changes only documentation, record the documentation checks performed. Do not include secrets or private course content.

Keep code changes and their work log entry in the same pull request.
