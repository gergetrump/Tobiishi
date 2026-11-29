# Tobiishi

Tobiishi is a study-group app for turning shared course materials into source-backed knowledge and an interactive course island. Group members upload original materials, review proposed changes, and study published knowledge in ordered topic levels. The planned level chat uses the member's own connected local AI client to answer within the website.

The [MVP status and roadmap](ROADMAP.md) tracks what works on testing, what remains, and the proposed PDF and AI pipeline. See the [backend deployment checklist](docs/backend-deployment-checklist.md) for release steps.

## Objective knowledge graph

[Feature summary for teammates](docs/objective-knowledge-graph.md): agreed behavior, implementation approach, and reasons for the technical choices.

Planned flow for answering a question inside a level:

```text
Load the current level's published knowledge items in prerequisite order
  → find relevant items with keyword and semantic search
  → follow relevant prerequisite and related graph links as needed
  → search original uploaded documents for remaining gaps
  → search the internet for evidence still missing, labeled separately
  → pass bounded context to the member's connected local AI client
  → show its answer with sources and any necessary working in the website chat
```

### Frontend proposal

Status: proposal for the teammate responsible for frontend implementation.

The proposed first interface includes upload and review screens, searchable knowledge item pages, clickable relationships, and source citations. A visual node-map could follow later.
