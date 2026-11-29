# Tobiishi development roadmap

Updated 2026-11-29. This is the source of truth for MVP scope, implementation status, and development priorities. The [backend deployment checklist](docs/backend-deployment-checklist.md) covers infrastructure and release steps.

## What the MVP should prove

One study-group member uploads lecture material. The system extracts its content, proposes source-backed knowledge items and a lecture level within the selected topic, and an authorized reviewer publishes them. A second member can use the published level, check its source pages, and ask a question in the level's website chat. The chat gathers that level's ordered knowledge items and connected prerequisites; the member's own connected local AI client generates the answer. A nonmember cannot access the group's material or knowledge. Then add an exercise after its prerequisite lectures and an exam near the end of the island.

## What works on testing

| Area | Current status |
| --- | --- |
| Accounts and profiles | App-owned Cognito sign-up, sign-in and password reset screens, email confirmation, profile onboarding, avatars and session persistence. A full live sign-up with a team-controlled inbox remains an acceptance check. |
| Groups and access | Group creation, expiring invite links, automatic invite handoff, member rosters and uploader/member permissions. PostgreSQL stores memberships and owner roles. Cognito supplies verified identity. |
| Course configuration | Owners can edit a group's name, description and ordered topics. Members can read them. Topic UUIDs and configuration revisions support future reviewed AI changes. Basic course API routes are available. |
| Materials | Members can see the configured topics, upload PDFs up to 50 MiB directly to private S3, see categories and status in the explorer, and download files. Only the uploader can delete a file. Live tests covered cross-account access, deletion, the 50 MiB boundary and rejection just above it. |
| Processing handoff | Finalized uploads record a queued job in PostgreSQL. S3 invokes the existing testing worker Lambda on object creation or copy. The worker routes lecture, exercise and exam notifications to placeholders. It does not claim jobs or extract content. |
| Deployment | The testing frontend is served by CloudFront and private S3. Its FastAPI backend runs on Lambda and HTTP API Gateway with private RDS PostgreSQL and CloudWatch logs. At this review, testing branch `9c0ab13` was current and the API reported backend revision `d1dfc44` and healthy readiness. |

Same-repository PRs run CI without deployment. The production backend and merge-to-live release workflow are running their first release; do not count the production app as deployed until the `main` run verifies the API, migration, and site together. Previously created previews are cleaned up when their PRs close.

[Testing site](https://d2trqxtvcco5u3.cloudfront.net/) · [Backend runbook](backend/README.md) · [Verified 50 MiB deployment](https://github.com/gergetrump/Tobiishi/actions/runs/46176713819)

## Knowledge graph backend in review

[PR #2](https://github.com/gergetrump/Tobiishi/pull/2) implements the graph backend on `feature/knowledge-graph`: bounded PDF processing with durable retries, cited item and relationship proposals, atomic graph publication, hybrid retrieval, bounded Bedrock research, and optional read-only MCP. It preserves the existing material explorer and direct S3 uploads. All 60 tests, Python 3.12/Lambda packaging, and Terraform validation passed in CI.

This is implementation in review, not a testing deployment or completion of the full island demo. The remaining rollout includes reviewed migration 008 and infrastructure changes, approved model access and live PDF quality checks, frontend integration by its owner, and a validated local-AI connection for level chat. The branch's optional read-only MCP endpoint remains implemented but is no longer the MVP's chat experience. Any current group member, including the uploader, may review and publish graph proposals; group configuration editing remains owner-only.

## Missing MVP work, in order

| Priority | Missing slice | Acceptance check |
| --- | --- | --- |
| 1 | **Execute uploaded-file jobs.** Implement the worker and the three category handlers. Add bounded retries, status updates and recovery for a job whose event arrives before database finalization. | Upload a synthetic lecture and see the job move from queued to processing and then to a saved draft or a visible failure. Replaying the event does not duplicate the result. |
| 2 | **Extract and generate source-backed proposals.** Extract page-indexed text, match topics by stable IDs, and draft knowledge items, concept links, explanations and checks. Use Bedrock for generation after proving the approved model works from the worker role. | A lecture produces useful items with verifiable citations to original page numbers. Unparseable or unsupported material produces an actionable failure. |
| 3 | **Review and publish.** Add storage, API and UI for draft proposals, review, and publication. Persist the published knowledge graph and course island revision together. | A reviewer can edit and approve a draft. A second member sees the published revision. Unpublished drafts never appear in ordinary reads or level chat. Reprocessing and deletion cannot publish stale content. |
| 4 | **Read the graph and course island.** Build the group knowledge and level views. Within a topic level, order published knowledge items by prerequisite relationships, presenting theory and methods before examples and exercise tasks. Then add exercise placement, detached supplemental levels, and island-wide exam walkthroughs. | Two members open the same published level and its source. The level presents its topic's knowledge in prerequisite order; exercise and exam placement match the examples below. |
| 5 | **Track individual progress in the group.** Add a short assessment to each level, record completion, award badges, and show them on member avatars. | A member passes a lecture assessment and an exercise level and earns the distinct badges. A second group member can identify them as someone to ask for help by opening their avatar on the map. |
| 6 | **Level chat with a member's own AI.** In the website chat, search the current level's published knowledge items by keyword and meaning, follow relevant graph links as needed, search original uploads for gaps, then search the internet for evidence still missing. Label outside sources separately and answer with sources and any necessary working. Connect to a supported AI client running under the member's own account on their device; the connection method and subscription compatibility require validation. | A member asks within a level and sees a cited answer in that same chat window, generated by their connected local client from authorized graph, document, and, when needed, outside context. A nonmember is denied, and chat cannot publish graph changes. |
| 7 | **Release acceptance.** Run the live two-account onboarding and end-to-end course flow, verify failure and retry behavior, and approve a production promotion. | The complete flow passes in testing with a known frontend and backend revision and a tested rollback procedure. |

### Build the island from uploaded material

A course island contains ordered topics. Members upload lecture and exercise PDFs within a topic. Approved processor output supplies the level pages. An exam can be uploaded from a topic, but its processor uses the full island.

Within a topic level, the published knowledge items form the learning content. Prerequisite links determine the order: foundational theory, including definitions and theorems, and methods lead into examples and exercise tasks. A level chat question starts with this set, finds relevant items through keyword and semantic search, follows prerequisite and related links as deeply as needed within retrieval limits, and searches original uploads for remaining gaps. If evidence is still missing, it searches the internet and labels that evidence separately from course sources. Keep the retrieved context bounded, preserve citations, and show any necessary working.

1. **Lecture processor.** Read the PDF, extract text by page, and draft Markdown or equivalent structured content for that lecture's level within the selected topic. Include concept explanations, shared knowledge links, and citations to the source PDF pages. After review, the app renders the approved draft as the lecture page.
2. **Exercise processor.** Read the exercise sheet and identify the concepts needed to solve it. Match those concepts to lectures, then place the exercise level immediately after the last prerequisite lecture. Draft the exercise page with questions, hints, and separately stored solutions when available. For required knowledge that the lectures do not cover, emit a separate instruction to generate a supplemental level detached from the island's main path. Link to it from the exercise page and submit both proposals for review. For example, if Exercise Sheet 1 requires Lectures 1–3 plus an uncovered concept, place the exercise after Lecture 3 and link it to the detached level explaining that concept.
3. **Exam processor.** Analyze the exam against the available lectures across all topics. Place the exam level near the end of the island, once multiple lectures are available. For each question, explain which concepts apply, link to the relevant lecture pages, and show how the concepts work together in a solution approach. Flag gaps in course coverage for review and propose supplemental levels when needed.

A single worker with three handlers fits the current shape. Use finalized database jobs as the source of truth. S3 notifications can arrive before the API commits a job or can be delivered more than once. Make job claims and proposal writes idempotent, and add a bounded retry or reconciliation path for pending work. Confirm the document is still active before saving or publishing a result. Keep the original PDF private and attach provenance such as material ID, page and topic ID to every proposed item.

### Group progress and peer help

- Include a short, self-contained assessment in every lecture or level. Define passing criteria with the assessment and include both in the existing review flow. A member earns a level-completion badge by passing the assessment. Completing an exercise level also earns a distinct exercise badge.
- Store progress per member, study group, and level. Allow retries and award each badge once. Keep individual answers and failed attempts private.
- On the island map, show badges with the associated lecture or topic when a group member hovers over an avatar. Support keyboard focus and tap as well. This lets members find classmates who have completed the material and may be able to help.

## AWS options for PDF extraction and AI

1. **Text-based PDFs:** Start with a local PDF parser in the Lambda worker to extract text by page and retain source coordinates where needed. Test lecture slides and exercise sheets first. Define page, runtime and memory bounds separately from the 50 MiB upload limit. Preserve the original file in S3 for reference.
2. **Scanned PDFs:** Add asynchronous [Amazon Textract text detection](https://docs.aws.amazon.com/textract/latest/APIReference/API_StartDocumentTextDetection.html) as a fallback if the event account grants access. It can extract page-associated text from documents in S3. Retrieve results after completion. Review parsing quality for equations, diagrams, or low-confidence text before using them for generation.
3. **Course-specific generation:** Send bounded, page-labeled excerpts and the group's existing topics to [Amazon Bedrock Converse](https://docs.aws.amazon.com/bedrock/latest/userguide/conversation-inference.html). Start with one lecture prompt and validate the proposed JSON and every source reference in the app. `eu.amazon.nova-lite-v1:0` returned `ACTIVE` from `eu-west-1` in the event account on 2026-11-28. A control-plane lookup confirms the profile exists. Worker-role invocation, networking, sponsor permissions and output quality still need a synthetic smoke test. The [Nova Lite model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-lite.html) lists model-native structured outputs as unsupported, so schema validation belongs in the app for this candidate.
4. **Direct PDF input and agent integration:** Bedrock also has a [Nova PDF-input example](https://docs.aws.amazon.com/bedrock/latest/userguide/bedrock-runtime_example_bedrock-runtime_DocumentUnderstanding_AmazonNova_section.html). Evaluate it on a small authorized sample when image or layout understanding matters and check the selected model's document limits. For the first end-to-end slice, use explicit worker stages and one model call per bounded chunk. Later, an agent can propose topic edits or invoke approved read tools through a tool interface. The owner reviews the proposed patch and its revision before publication.

Before the first Bedrock integration, give the worker least-privilege S3, database and approved inference access. Confirm the network path and EU inference destinations from Ireland. Treat document text and model output as untrusted inputs and keep both out of logs. Log job IDs, duration, status and token counts. Limit pages, chunks and output tokens. OCR adds per-page usage and model generation adds token usage, so start with small synthetic samples. See the [event AWS guidelines](infra/AWS_GUIDELINES.md) and [geographic inference requirements](https://docs.aws.amazon.com/bedrock/latest/userguide/geographic-cross-region-inference.html).

## Scope decisions

- Keep the first demo to one group, two members, one lecture and one reviewed lecture level. Extend to exercises and exams once that path works.
- Add assessments and badges after published levels are readable. Use map avatars to surface badges for peer help.
- Personal profile, learning-personality and experimental graph storage exist. The individual memory graph is outside the current MVP.
