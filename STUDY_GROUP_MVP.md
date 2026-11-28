# Tobiishi MVP status and roadmap

Updated 2026-11-28. This is the source of truth for MVP scope, implementation status, and development priorities. The [backend deployment checklist](docs/backend-deployment-checklist.md) covers infrastructure and release steps.

## What the MVP should prove

One study-group member uploads a lecture PDF. The system extracts its content, proposes source-backed knowledge items and a topic level, and an authorized reviewer publishes them. A second member can use the published level, check its source pages, and retrieve the same published knowledge through read-only MCP. A nonmember cannot access the group's material or knowledge. Then repeat with an exercise sheet and a past exam.

## What works on testing

| Area | Current status |
| --- | --- |
| Accounts and profiles | App-owned Cognito sign-up, sign-in and password reset screens, email confirmation, profile onboarding, avatars and session persistence. A full live sign-up with a team-controlled inbox remains an acceptance check. |
| Groups and access | Group creation, expiring invite links, automatic invite handoff, member rosters and uploader/member permissions. PostgreSQL stores memberships and owner roles. Cognito supplies verified identity. |
| Course configuration | Owners can edit a group's name, description and ordered topics. Members can read them. Topic UUIDs and configuration revisions support future reviewed AI changes. Basic course API routes are available. |
| Materials | Members can see the configured topics, upload PDFs up to 50 MiB directly to private S3, see categories and status in the explorer, and download files. Only the uploader can delete a file. Live tests covered cross-account access, deletion, the 50 MiB boundary and rejection just above it. |
| Processing handoff | Finalized uploads record a queued job in PostgreSQL. S3 invokes the existing testing worker Lambda on object creation or copy. The worker routes lecture, exercise and exam notifications to placeholders. It does not claim jobs or extract content. |
| Deployment | The testing frontend is served by CloudFront and private S3. Its FastAPI backend runs on Lambda and HTTP API Gateway with private RDS PostgreSQL and CloudWatch logs. At this review, testing branch `9c0ab13` was current and the API reported backend revision `d1dfc44` and healthy readiness. |

[Testing site](https://d2trqxtvcco5u3.cloudfront.net/) · [Backend runbook](backend/README.md) · [Verified 50 MiB deployment](https://github.com/gergetrump/Tobiishi/actions/runs/46176713819)

## Knowledge graph backend in review

[PR #2](https://github.com/gergetrump/Tobiishi/pull/2) implements the graph backend on `feature/knowledge-graph`: bounded PDF processing with durable retries, cited item and relationship proposals, atomic graph publication, hybrid retrieval, bounded Bedrock research, and optional read-only MCP. It preserves the existing material explorer and direct S3 uploads. All 60 tests, Python 3.12/Lambda packaging, and Terraform validation passed in CI.

This is implementation in review, not a testing deployment or completion of the full island demo. The remaining rollout includes reviewed migration 008 and infrastructure changes, approved model access and live PDF quality checks, frontend integration by its owner, and target-client MCP OAuth setup. Any current group member, including the uploader, may review and publish graph proposals; group configuration editing remains owner-only.

## Missing MVP work, in order

| Priority | Missing slice | Acceptance check |
| --- | --- | --- |
| 1 | **Execute uploaded-file jobs.** Implement the worker and the three category handlers. Add bounded retries, status updates and recovery for a job whose event arrives before database finalization. | Upload a synthetic lecture and see the job move from queued to processing and then to a saved draft or a visible failure. Replaying the event does not duplicate the result. |
| 2 | **Extract and generate source-backed proposals.** Extract page-indexed text, match topics by stable IDs, and draft knowledge items, concept links, explanations and checks. Use Bedrock for generation after proving the approved model works from the worker role. | A lecture produces useful items with verifiable citations to original page numbers. Unparseable or unsupported material produces an actionable failure. |
| 3 | **Review and publish.** Add storage, API and UI for draft proposals, member review, and publication. Persist the published knowledge graph and course island revision together. | A reviewer can edit and approve a draft. A second member sees the published revision. Unpublished drafts never appear in ordinary reads or MCP. Reprocessing and deletion cannot publish stale content. |
| 4 | **Read the graph and course island.** Build the group knowledge and level views. Show source references and connect one lecture level to a checkpoint. Then add exercise and exam views. | Two members open the same published topic level and its source. Exercise hints link to the right topics, and exam gaps appear as proposals with citations. |
| 5 | **Read-only MCP.** Expose search and retrieval for published group knowledge through the same membership checks. Verify authentication with the intended external MCP client. | A member's client retrieves the published items and citations. A nonmember is denied. No mutation tools are exposed. |
| 6 | **Release acceptance.** Run the live two-account onboarding and end-to-end course flow, verify failure and retry behavior, and approve a production promotion. | The complete flow passes in testing with a known frontend and backend revision and a tested rollback procedure. |

### Pipeline outputs

| Upload type | First useful output |
| --- | --- |
| Lecture | Page-indexed text, topic matches, concept items and links, a cited explanation and a small checkpoint draft. |
| Exercises and solutions | Questions and separately stored solutions, links to relevant topics, and hints that avoid exposing answers before an attempt. |
| Past exam | Assessed topics and possible coverage gaps with page references. The reviewer confirms uncertain matches and merges duplicates. |

A single worker with three handlers fits the current shape. Use finalized database jobs as the source of truth. S3 notifications can arrive before the API commits a job or can be delivered more than once. Make job claims and proposal writes idempotent, and add a bounded retry or reconciliation path for pending work. Confirm the document is still active before saving or publishing a result. Keep the original PDF private and attach provenance such as material ID, page and topic ID to every proposed item.

## AWS options for PDF extraction and AI

1. **Text-based PDFs:** Start with a local PDF parser in the Lambda worker to extract text by page and retain source coordinates where needed. Test lecture slides and exercise sheets first. Define page, runtime and memory bounds separately from the 50 MiB upload limit. Preserve the original file in S3 for reference.
2. **Scanned PDFs:** Add asynchronous [Amazon Textract text detection](https://docs.aws.amazon.com/textract/latest/APIReference/API_StartDocumentTextDetection.html) as a fallback if the event account grants access. It can extract page-associated text from documents in S3. Retrieve results after completion. Review parsing quality for equations, diagrams, or low-confidence text before using them for generation.
3. **Course-specific generation:** Send bounded, page-labeled excerpts and the group's existing topics to [Amazon Bedrock Converse](https://docs.aws.amazon.com/bedrock/latest/userguide/conversation-inference.html). Start with one lecture prompt and validate the proposed JSON and every source reference in the app. `eu.amazon.nova-lite-v1:0` returned `ACTIVE` from `eu-west-1` in the event account on 2026-11-28. A control-plane lookup confirms the profile exists. Worker-role invocation, networking, sponsor permissions and output quality still need a synthetic smoke test. The [Nova Lite model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-lite.html) lists model-native structured outputs as unsupported, so schema validation belongs in the app for this candidate.
4. **Direct PDF input and agent integration:** Bedrock also has a [Nova PDF-input example](https://docs.aws.amazon.com/bedrock/latest/userguide/bedrock-runtime_example_bedrock-runtime_DocumentUnderstanding_AmazonNova_section.html). Evaluate it on a small authorized sample when image or layout understanding matters and check the selected model's document limits. For the first end-to-end slice, use explicit worker stages and one model call per bounded chunk. Later, an agent can propose topic edits or invoke approved read tools through a tool interface. The owner reviews the proposed patch and its revision before publication.

Before the first Bedrock integration, give the worker least-privilege S3, database and approved inference access. Confirm the network path and EU inference destinations from Ireland. Treat document text and model output as untrusted inputs and keep both out of logs. Log job IDs, duration, status and token counts. Limit pages, chunks and output tokens. OCR adds per-page usage and model generation adds token usage, so start with small synthetic samples. See the [event AWS guidelines](infra/AWS_GUIDELINES.md) and [geographic inference requirements](https://docs.aws.amazon.com/bedrock/latest/userguide/geographic-cross-region-inference.html).

## Scope decisions

- Keep the first demo to one group, two members, one lecture and one reviewed topic level. Extend to exercises and exams once that path works.
- Keep quizzes, badges and visible member positions as demo enhancements after source-backed publication and read access work.
- Personal profile, learning-personality and experimental graph storage exist. The individual memory graph is outside the current MVP.
