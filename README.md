
We are building an app where users can create a study group per module.  The idea is that the friends upload the course content week by week and for lectures, exercises, old exams, etc. the app creates granular knowledge items with metadata labels for example the course title and the lecture week, and if its an exercise or lecture etc. the knowledge items have obsidian links to other related knowledge items. this is the objective knowledge base. the idea is that each user of the group can access this knowledge database from his own LLM via mcp. The original unedited course content stays on that platform as well next to the objective knowledge graph.

On top of that, we have an individual user knowledge graph that is also visible on the frontend of the app and the user can look into that like in obsidian. the granularity is larger and more intended for human reading compared to the objective knowledge graph that is the ground truth for agents. the user graph is build from that. The user then can open the vertices.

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
