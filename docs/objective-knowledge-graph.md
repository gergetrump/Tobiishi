# Objective knowledge graph implementation summary

Original graph design agreed 28 November 2026; level-chat direction updated 29 November 2026. The [MVP roadmap](../ROADMAP.md) remains the source of truth for current scope and status.

Each study group has one shared objective knowledge graph for one course. An LLM turns uploaded course documents into small, connected knowledge items that members can inspect, review, and use to answer questions. The graph preserves the sources behind its content. The individual memory graph is outside this feature.

## Knowledge items and sources

Graph generation uses only uploaded material. Stored knowledge must be supported by those sources.

An item represents one independently useful piece of knowledge: a definition, theorem, method, factual claim, example, or exercise task. Exercise items preserve the original task statement and include a solution only when the uploaded material supplies one. The chat can calculate a solution using course methods and show its working.

Repeated coverage of the same concept enriches one item with multiple citations. Separately assigned exercise tasks retain their identities. Each item cites the original PDF, specific pages, and the supporting passage or image region where possible.

Uploaders choose a document type, such as lecture, exercise sheet, past exam, summary, or other, and label its origin as official or supplementary. Labels belong to the source documents, so an item combining several sources retains their different origins. Official course material takes precedence over supplementary summaries. Conflicting statements, including disagreements between official documents, are flagged for review.

## From upload to published knowledge

```text
Upload and label PDF
  → retain original in S3
  → process pages and generate proposed items and relationships
  → find possible matches in existing knowledge
  → review and edit the proposed batch
  → publish accepted changes together
```

The first version accepts PDFs, including scanned pages, equations, and diagrams. Processing covers the document's substantive knowledge and tasks, skips administrative announcements, and reports unreadable pages or uncertain interpretations.

Processing runs asynchronously. The API returns a processing ID, while a background worker records progress and failures in PostgreSQL. Retries must avoid duplicate changes. Each upload produces a proposed batch containing new items, updates, citations, and relationships. Any group member, including the uploader, can edit or remove proposals before publishing the remaining changes together. Existing published knowledge remains available during review.

Publishing related changes in one database transaction keeps readers from seeing a partially published graph. [PostgreSQL transactions](https://www.postgresql.org/docs/current/tutorial-transactions.html)

## Links and search serve different purposes

Every item has a stable ID and a readable title. A relationship stores its source ID, target ID, and type. Initially, types are `requires` and `related_to`.

```text
Exercise 3.2 → requires → Bayes' theorem
Bayes' theorem → requires → Conditional probability
```

Opening a link retrieves its target by ID through an ordinary database index. Renaming the title preserves the connection. Incoming and outgoing relationship indexes support backlinks and context gathering. The LLM receives target IDs and titles, then requests the relevant items.

Relationships may be explicitly stated in a document or inferred from its content. Inferred relationships include an explanation and supporting passages and undergo review.

Search finds items when their IDs are unknown. Keyword search handles names, phrases, and exercise identifiers. Semantic search uses embeddings—numerical representations of meaning—to find differently worded but relevant content. Both run in parallel; the backend merges duplicate results and combines their rankings.

For example, “How likely am I to be ill after a positive test?” could retrieve Bayes' theorem without naming it. During upload processing, semantic search also finds possible duplicate concepts. Similarity supplies candidates; comparing their content and sources determines whether to propose a merge.

## Answering questions inside a level

Members ask questions in the website chat while viewing a topic level. The level contains that topic's published knowledge items, ordered by prerequisite links so foundational theory, theorems and methods lead into examples and exercise tasks. The revised product flow is:

```text
Load the current level's published items in prerequisite order
  → find relevant items with keyword and semantic search
  → follow connected prerequisites and related links, going deeper as needed
  → search original uploaded passages for remaining gaps
  → search the internet for evidence still missing, labeled separately
  → give bounded, membership-authorized context to the member's connected local AI client
  → show its answer with sources and any necessary working in the same website chat
```

The current level supplies the first context. Keyword and semantic search select relevant items, including material outside that initial neighborhood. Follow relevant relationships to identify missing definitions, assumptions, methods, or task details. Retrieval stays bounded by context and time limits.

Original-document search uses indexed extracted passages with document and page references to recover information that has no knowledge item yet. Search the internet only for evidence still missing after checking the graph and uploads; label outside sources separately from official and supplementary course material. Outside evidence does not become published graph knowledge without review.

Answers cite evidence, distinguish official and supplementary material, and flag discrepancies. Derived answers show their working and cite the methods applied. When support remains incomplete, the answer explains the unresolved part. Reaching a retrieval limit does not establish that the course material lacks an answer.

Chat answers do not change the graph or bypass review. The member's local AI client generates the answer; a connection between that client and the website must be selected and validated. An AI subscription alone does not guarantee that its provider permits use inside an arbitrary website. The browser must not receive another service's secret credentials. Follow-up questions may use recent conversation supplied by the frontend; saved conversation history across visits is outside the first version.

## Why PostgreSQL with pgvector and RDS

| Component | Responsibility |
|---|---|
| Python and FastAPI | Upload, review, publication, and membership-checked graph retrieval APIs |
| PostgreSQL with pgvector | Items, relationships, citations, proposals, processing jobs, keyword and semantic search |
| Amazon RDS PostgreSQL | Managed database hosting |
| Amazon S3 | Unchanged original PDFs |
| Amazon Bedrock | Item generation and existing server-side research implementation; the revised level chat targets a member-connected local AI client |
| Local AI client and connector | Generate an answer for the website chat using the member's own supported AI account and authorized level context |
| Amazon Cognito | Existing user identity and sign-in |

PostgreSQL fits both the graph and its surrounding workflow. Indexed relationships support direct navigation, and [recursive queries](https://www.postgresql.org/docs/current/queries-with.html) support deeper traversal. Keeping publication state, citations, and search records together simplifies consistency.

[pgvector supports hybrid search](https://github.com/pgvector/pgvector#hybrid-search) alongside PostgreSQL full-text search. Start with exact similarity search scoped to eligible course items. Measure retrieval quality and latency before adding approximate vector indexes: filtering approximate results can return too few eligible items.

A dedicated graph database such as Neo4j remains an alternative if complex path analysis becomes central. A separate search service would introduce another copy of data to synchronize. The current choice follows the agreed workload and simplicity goals; real course material still needs benchmarking.

RDS reduces the database installation, patching, backup, and recovery work the team would operate on EC2. Schema design, indexing, and application behavior remain our responsibility. The pilot uses Single-AZ hosting with automated backups, accepting the absence of automatic cross-zone failover. [RDS responsibilities](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Welcome.html)

## Existing foundation and team ownership

The existing backend should be extended. At inspected `testing` commit `f45acc3`, it defines FastAPI through Mangum on Lambda and API Gateway, private PostgreSQL 16 RDS with IAM application authentication, S3 material storage, database migrations, memberships, and invitations. Cognito and frontend account screens already exist. [Existing backend infrastructure](https://github.com/gergetrump/Tobiishi/blob/f45acc3/infra/terraform/backend/main.tf)

The frontend teammate owns all frontend implementation. Upload and review screens, searchable item pages, clickable relationships, and a later visual graph remain interface proposals. The in-app chat behavior is agreed; its UI belongs to that teammate.

The existing optional read-only MCP endpoint remains an implementation path for authorized graph retrieval, but it is no longer the intended standalone MVP experience. The product target is the website's level chat backed by a member-connected local AI client. Whether that connection reuses MCP or another supported bridge is an implementation decision; answering questions alone does not require graph write tools.

## Implementation and deployment validation

The [backend runtime evaluation](backend-runtime-evaluation.md) compares Lambda, managed containers, and EC2, including the open choice between asynchronous chat and streaming.

The feature branch implements source-only multimodal Bedrock extraction, PostgreSQL page/embedding checkpoints, reviewed atomic publications, hybrid retrieval and bounded research. An EventBridge schedule dispatches the existing Lambda worker; PostgreSQL owns leases and retries. Terraform extends the existing workers’ database/service permissions, private endpoints and runtime budgets. This records a repository implementation, not a deployed AWS validation.

Migration 008 follows the existing group configuration and upload migrations and enables `vector`. The [backend API guide](../backend/README.md) documents the endpoints for the frontend teammate; [MCP setup](../backend/MCP.md) documents the separate OAuth configuration. Group explorer and staging uploads are preserved; a member assigns course and origin labels before graph generation. Assigned source PDFs are retained with their citations, and cross-page relationships can refer to earlier draft items before publication.

Synthetic tests cover graph/review/retrieval/research and PDF scans, formulas, diagrams, citations and duplicate rules. Representative course PDFs must still validate model quality, page batching and retrieval budgets before production. Verify selected models, RDS-supported extension versions and private endpoint access in the deployment account. [RDS extension support](https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-extensions.html)
