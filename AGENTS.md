# Project agent instructions

This repository is for a study-group app. The current MVP centers on uploaded course material, a shared source-backed knowledge graph, a course island with topic and exercise levels, review and publication of proposed changes, and read-only MCP access for group members. The individual memory graph is out of scope for now. Architectural choices discussed in chat are proposals until implemented or recorded as decisions.

## Keep it simple

Implement only the work the user explicitly requests. Choose the simplest approach that meets the current requirement; avoid speculative features, abstractions, dependencies, and infrastructure.

## Work log

Use the single shared `docs/worklog.md` for substantive tasks. Add a short entry with the date, task, and owner. Do not add entries for routine questions or tiny edits.

Update your entry as work progresses and before finishing. Record what changed, why, files affected, checks run and their results, and any open decisions or follow-up work. If a task changes only documentation, record the documentation checks performed. Do not include secrets or private course content.

Keep code changes and their work log entry in the same pull request.
