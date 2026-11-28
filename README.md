# Tobiishi

Tobiishi is a study-group app for turning shared course materials into source-backed knowledge and an interactive course island. Group members upload original materials, review proposed changes, and use published course knowledge in the app or through read-only MCP.

The [MVP status and roadmap](infra/docs/STUDY_GROUP_MVP.md) tracks what works on testing, what remains, and the proposed PDF and AI pipeline. See the [backend deployment checklist](docs/backend-deployment-checklist.md) for release steps.

## Objective knowledge graph

[Feature summary for teammates](docs/objective-knowledge-graph.md): agreed behavior, implementation approach, and reasons for the technical choices.

Planned retrieval flow for answering a query:

```text
Keyword + semantic search of knowledge items
  → follow relevant graph links, going deeper as needed
  → search original uploaded documents for remaining gaps
  → search the internet for evidence still missing
  → answer with sources and any necessary working
```

### Frontend proposal

Status: proposal for the teammate responsible for frontend implementation.

The proposed first interface includes upload and review screens, searchable knowledge item pages, clickable relationships, and source citations. A visual node-map could follow later.
