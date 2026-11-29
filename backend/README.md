# Tobiishi testing backend

FastAPI runs on Lambda behind API Gateway. The testing CloudFront site forwards `/api/*` to the API. Backend state is in private RDS PostgreSQL with IAM authentication for the application. PDF objects go to a private S3 bucket. The pipeline Lambda processes labelled course PDFs and bounded research jobs through durable PostgreSQL checkpoints.

## Development

Use Python 3.12. From the repository root:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install './backend[dev]'
cd backend
python -m unittest discover -s tests
uvicorn app.main:app
```

Set `TOBIISHI_TEST_DATABASE_URL` to a fresh PostgreSQL database named `tobiishi_test` to run the integration suite. Its setup creates roles, tables and the pgvector extension (use `pgvector/pgvector:pg16` for a disposable service). The [backend workflow](../.github/workflows/validate-backend.yml) supplies a disposable database and publishes a ZIP named for the checked commit.

## Testing API

Send a Cognito testing-client access token in `Authorization: Bearer <token>` for authenticated calls. Keep tokens out of logs and Git.

| Request | Use |
| --- | --- |
| `GET /api/healthz` | Verify process health and deployed Git revision. |
| `GET /api/readyz` | Verify database connectivity and the schema. |
| `GET /api/me` | Read your Cognito subject for invitations. |
| `GET /api/groups`, `POST /api/groups` | List your study groups or create one with `{"name":"Study group"}`. |
| `GET /api/groups/{group_id}/members` | List member display names and profile photos for a group you belong to. Use the returned `next_cursor` as `?after=` for another page. |
| `POST /api/groups/{group_id}/invite-links` | As owner, create a seven-day single-use link with an optional `{"email":"member@example.org"}` restriction. |
| `POST /api/invites/accept` | Accept a link with `{"token":"<invite token>"}`. This route takes the testing-client Cognito **ID token** to verify the recipient's email. |
| `POST /api/groups/{group_id}/invites` | As owner, invite a user with `{"user_sub":"<their Cognito subject>"}`. |
| `POST /api/groups/{group_id}/invites/accept` | Accept an invite addressed to you. |
| `DELETE /api/groups/{group_id}/members/{user_sub}` | As owner, revoke access for a member. |
| `GET /api/groups/{group_id}/courses`, `POST /api/groups/{group_id}/courses` | As a member, list courses. As owner, create a course with `{"name":"Course"}`. |
| `POST /api/groups/{group_id}/materials` | Legacy upload of a PDF of at most 3 MiB as the raw body. Send `Content-Type: application/pdf` and a UUID in `Idempotency-Key`. Reuse that key when retrying the same body. |
| `GET /api/groups/{group_id}/materials/{material_id}` | Read processing status and obtain a short-lived download URL. |

PostgreSQL group membership is authoritative for access. Cognito supplies the authenticated user ID. The app does not use Cognito group claims. Test with an owner, a member and an outsider. The outsider should receive HTTP 404 for resources outside their groups.

### Private user documents

Use `GET /api/me/documents/{kind}` and `PUT /api/me/documents/{kind}` for `profile`, `learning-personality`, and `knowledge-graph`. Every document belongs to the user in the access token. Keep sensitive account data such as credentials out of document contents.

GET returns a JSON object containing `revision` and `document`. PUT accepts that same shape. Use revision `0` for the first write and the revision from the last read for subsequent writes. A stale revision returns HTTP 409. Each document is limited to 256 KiB. A Graph experiment might start with:

```json
{
  "revision": 0,
  "document": {
    "nodes": [{"id":"linear-algebra","weight":0.7}, {"id":"vectors","weight":0.5}],
    "edges": [{"source":"linear-algebra","target":"vectors","weight":0.9}]
  }
}
```

Node weights can represent understanding and edge weights can represent relationship importance. The client can experiment with scales, direction, and graph shape. These endpoints expose private JSON over HTTP. Shared published course knowledge is a separate feature.

## Repeat a testing deployment

1. Confirm the AWS account and region with STS. Use the team profile and the designated Terraform state owner.
2. From a clean checkout of the candidate revision, run `backend/package.sh` under Python 3.12 or download that revision's backend CI artifact to `backend/.build/api.zip`.
3. Run `terraform -chdir=infra/terraform/backend init`. Plan with `-var="release_sha=$(git rev-parse HEAD)" -out=backend.tfplan`, review the saved plan, then apply it. Retain the previous vetted ZIP and commit SHA for a rollback.
4. Run the IAM-restricted migration Lambda and check for a successful schema revision:

   ```bash
   aws lambda invoke --function-name team15-tobiishi-testing-migrate \
     --profile ai-campus --region eu-west-1 /tmp/tobiishi-migration.json
   cat /tmp/tobiishi-migration.json
   ```

5. Verify both `/api/healthz` and `/api/readyz` on the [testing site](https://d2trqxtvcco5u3.cloudfront.net/). Check the deployed commit and confirm `/api/me` returns 401 without a token. Run the authorized and cross-group checks before promotion.
6. For an app rollback after a compatible migration, reapply the previous vetted package and SHA using the current infrastructure configuration. Keep the schema in place. Review any incompatible change and recovery plan separately.

The hosting stack's ignored `backend.auto.tfvars` sets `testing_api_origin` to the DNS hostname from the backend stack's `api_origin` output. Keep that input in place for future hosting plans.

## Open-join groups

Migration `011_open_join.sql` adds `study_groups.open_join` (default `false`, so groups stay private). Migration `012_open_advanced_control.sql` sets it for the group named exactly `Advanced Control` (case-sensitive; re-running is harmless and touches only that column). Migration `013_group_delete_and_open.sql` grants the app role `DELETE` on `study_groups` and `UPDATE (open_join)`, and rebuilds every foreign key without a cascade that points at group-owned tables with `ON DELETE CASCADE`.

- `GET /api/groups/public` lists up to 50 open groups: id, name, description, member count and whether the caller joined. An owner who opens a group publishes exactly its name, description and member count to every signed-in user; owner and member IDs are never returned.
- `GET /api/groups` now includes `open_join` for each of the caller's groups.
- `POST /api/groups/{group_id}/join` (204, idempotent; 404 for a missing or non-open group). Joining changes neither owner nor configuration revision.
- `POST /api/groups/{group_id}/leave` (204): 404 for a missing group or non-member, 409 for the owner. The progress and lesson-insight tables reference the membership row with `ON DELETE CASCADE`, so leaving also deletes the caller's topic progress and lesson insights; rejoining starts fresh.
- `PUT /api/groups/{group_id}/open` with `{"open": true|false}` (204): owner only. Members stay when a group is closed again.
- `DELETE /api/groups/{group_id}` (204): owner only; foreign-key cascades remove members, invites, progress, insights, courses, materials, jobs and knowledge graph rows. Known limitation: uploaded S3 objects are not deleted and stay orphaned.
- Both owner routes answer 404 to non-members and 403 (`Only the owner can ...`) to members who are not the owner.

Fallback runbook, if the automatic flip in 012 did not match (for example the group was renamed), run as an administrator with the migrate-style admin Lambda or an admin database session:

```sql
-- 1. Read-only: find the group by name and confirm the id.
SELECT id, name, open_join FROM study_groups WHERE name ILIKE '%Advanced Control%';

-- 2. Publish exactly that group.
UPDATE study_groups SET open_join = true WHERE id = '<uuid from step 1>';

-- 3. Unpublish (members who already joined stay members).
UPDATE study_groups SET open_join = false WHERE id = '<uuid from step 1>';
```

### Lesson import API

`PUT /api/groups/{group_id}/topics/{topic_id}/lesson` (body: lesson JSON, `lesson/2`, 204) replaces the topic's lesson; `DELETE` on the same path removes it (204, idempotent). Owner only: 404 for a non-member or missing group or unknown topic, 403 for a member who is not the owner. Invalid bodies get 422 with a list of messages (unknown keys, duplicate section titles or question ids, bad `correctIndex`, over-long text, NUL characters, body over 400 KB). The validated body is stored as sent, nothing is stripped. Schema: `backend/app/lesson_import.py`. The write locks the group row like the other owner routes and touches only that topic. It does not bump `configuration_revision`: a lesson is content, so a configuration form opened earlier can still save, and `PUT /configuration` keeps lessons by topic id. Example (token in `$TOKEN`):

```sh
curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  --data @lesson.json "$BASE/api/groups/$GROUP/topics/$TOPIC/lesson"
```

### Reading progress API

Migration `014_topic_reading.sql` adds `study_group_topic_reading` (group, user, topic, `percent` 0..100, `updated_at`; cascades with the membership row, so leaving or deleting the group removes it) and grants the app role `SELECT, INSERT` and `UPDATE (percent, updated_at)`. Re-running is harmless. Completion (`study_group_topic_progress`) is unchanged and independent: a completed topic needs no reading row.

`PUT /api/groups/{group_id}/topics/{topic_id}/reading` (body `{"percent": 0..100}`, strict integer, no extra keys, 204): members only, with the same 404s as the completion route (non-member, missing group, unknown topic). One upsert keeps `GREATEST(existing, new)`: reading progress never goes down, and `updated_at` moves only when the value increases. Non-integer, out-of-range, boolean or extra-key bodies get 422.

`GET /api/groups/{group_id}/members/{user_sub}/progress` now returns `{"completed_topic_ids": [...], "reading": {"<topic_id>": percent}}`. `reading` lists only topics still in the group's configuration with percent above 0 (`{}` when none).

### API Gateway routes for these endpoints

`infra/terraform/backend/main.tf` lists the five new routes in `local.group_routes` (JWT authorizer, `api` integration, plus a matching `aws_lambda_permission` through `backend_routes`): `GET /api/groups/public`, `POST /api/groups/{group_id}/join`, `POST /api/groups/{group_id}/leave`, `DELETE /api/groups/{group_id}`, `PUT /api/groups/{group_id}/open`. `/api/groups/public` needs its own route key; a literal segment next to `{group_id}` does not collide because no `GET /api/groups/{group_id}` route exists.

Manual deploy runbook, for a stack whose Terraform state is not available. Use the testing account and region, `$API` is the HTTP API id:

```sh
# 1. Discover the authorizer and integration used by an existing group route.
aws apigatewayv2 get-routes --api-id "$API" \
  --query "Items[?RouteKey=='GET /api/groups'].[AuthorizerId,Target,AuthorizationType]" --output text
#    -> <AUTHORIZER_ID>  integrations/<INTEGRATION_ID>  JWT

# 2. Create the five routes (skip any that get-routes already lists).
for KEY in "GET /api/groups/public" "POST /api/groups/{group_id}/join" "POST /api/groups/{group_id}/leave" \
           "DELETE /api/groups/{group_id}" "PUT /api/groups/{group_id}/open"; do
  aws apigatewayv2 create-route --api-id "$API" --route-key "$KEY" \
    --target "integrations/<INTEGRATION_ID>" \
    --authorization-type JWT --authorizer-id "<AUTHORIZER_ID>"
done

# 2b. Lesson import routes (owner only; skip any that get-routes already lists).
aws apigatewayv2 create-route --api-id "$API" --route-key "PUT /api/groups/{group_id}/topics/{topic_id}/lesson" \
  --target "integrations/<INTEGRATION_ID>" --authorization-type JWT --authorizer-id "<AUTHORIZER_ID>"
aws apigatewayv2 create-route --api-id "$API" --route-key "DELETE /api/groups/{group_id}/topics/{topic_id}/lesson" \
  --target "integrations/<INTEGRATION_ID>" --authorization-type JWT --authorizer-id "<AUTHORIZER_ID>"

# 2c. Reading progress route (needs migration 014; skip if get-routes already lists it).
aws apigatewayv2 create-route --api-id "$API" --route-key "PUT /api/groups/{group_id}/topics/{topic_id}/reading" \
  --target "integrations/<INTEGRATION_ID>" --authorization-type JWT --authorizer-id "<AUTHORIZER_ID>"

# 3. Allow API Gateway to invoke the function for each route (copy the principal and function
#    name from `aws lambda get-policy` of an existing route; the statement id is free-form but
#    must be unique). Skip this if the existing policy already uses a wildcard source ARN.
#    source-arn pattern: arn:aws:execute-api:<region>:<account>:$API/*/GET/api/groups/public
#                        .../*/POST/api/groups/*/join   .../*/POST/api/groups/*/leave
#                        .../*/DELETE/api/groups/*      .../*/PUT/api/groups/*/open
```

Deploy order: package and publish the new Lambda code and run the migration (013 is required before the delete and open routes work, 014 before the reading route) before creating the routes. Verify each route answers 401 without a token and, with a token, `GET /api/groups/public` returns 200.

State handoff: whoever owns the Terraform state of the testing stack must import these routes before the next `terraform apply`, or the apply fails with a route-key conflict. Addresses (route id from `aws apigatewayv2 get-routes`, import id is `<api-id>/<route-id>`; the Lambda permissions import as `<function-name>/<statement-id>` with the statement id `team15-route-<first 12 hex of sha256(route key)>` that Terraform computes, so prefer using that statement id in step 3):

```sh
terraform import 'aws_apigatewayv2_route.groups["GET /api/groups/public"]'                 "$API/<route-id>"
terraform import 'aws_apigatewayv2_route.groups["POST /api/groups/{group_id}/join"]'        "$API/<route-id>"
terraform import 'aws_apigatewayv2_route.groups["POST /api/groups/{group_id}/leave"]'       "$API/<route-id>"
terraform import 'aws_apigatewayv2_route.groups["DELETE /api/groups/{group_id}"]'           "$API/<route-id>"
terraform import 'aws_apigatewayv2_route.groups["PUT /api/groups/{group_id}/open"]'         "$API/<route-id>"
terraform import 'aws_apigatewayv2_route.groups["PUT /api/groups/{group_id}/topics/{topic_id}/reading"]' "$API/<route-id>"
```

The migration runner applies `app/sql/*.sql` in filename order and the production workflow only requires `schema_revision >= 8`; no test pins the latest revision.

## Shared course knowledge

Migration `008_knowledge_graph.sql` follows the existing group configuration, material explorer, and direct-upload migrations. It enables RDS's `vector` extension and adds source pages, reviewed proposal batches, stable published items/relationships, publication history and leased jobs. The migration user needs extension privileges. Existing courses/materials are preserved. New course creation permits one course per study group under the existing group lock; if a group already has multiple courses, choose the intended course before rollout (no automatic merge/deletion). Existing group uploads have no course or user-chosen origin labels and **are never processed** until a member assigns them explicitly.

The frontend teammate owns upload/review/search/chat screens and interaction design. These APIs supply both bounded synchronous research and asynchronous research; this does not decide streaming versus asynchronous chat UX.

All paths below have prefix `/api/groups/{group_id}/courses/{course_id}` and require the existing API Gateway verified Cognito access token and current PostgreSQL group membership. Unknown and cross-group resources return 404.

| Request | Contract |
| --- | --- |
| `POST /materials/uploads` | Send `Idempotency-Key: <UUID>` and JSON `filename`, `document_type` (`lecture`, `exercise_sheet`, `past_exam`, `summary`, `other`), `origin` (`official`, `supplementary`), `byte_size`, base64 `sha256`. Returns a 15-minute signed S3 PUT URL, required headers and material ID. PDFs may be up to 50 MiB/500 pages; encrypted files are rejected by processing. The signed checksum, length and `If-None-Match: *` prevent substitution/overwriting. |
| `POST /materials/{id}/complete` | After direct upload, verify S3 size/checksum and queue processing. Repeating completion is safe. A missing object must be uploaded before completion. |
| `POST /materials/{id}/assign` | Assign a legacy raw upload to this course with explicit `filename`, `document_type`, `origin`; queue it without changing the original. Only unassigned materials in this group qualify. |
| `GET /materials`, `GET /materials/{id}` | List with `limit`/`after` cursor, or read processing status/progress/error/batch ID and a 60-second original download URL. |
| `POST /materials/{id}/retry` | Retry a failed job from its last committed page/embedding checkpoint. |
| `GET /batches`, `GET /batches/{id}` | Paginated batches or full proposal JSON, notices, revision and base graph revision. `generating` becomes `review` after page coverage, embeddings and duplicate comparison complete. |
| `PUT /batches/{id}` | Send `revision`, current `base_graph_revision`, complete `proposal: {items, links, notices}`. Existing server-assigned proposal IDs must be retained. Remove items or set `action: reject`; remove/reject dependent links too. Modified embeddings are regenerated before review resumes. Any member, including the uploader, may edit. |
| `POST /batches/{id}/publish` | Send `{"revision": n}`. Publish all accepted changes in one transaction, preserving published IDs and citations. Repeated publication returns its original graph revision. Stale batch, item or graph revisions return 409. Refresh the graph, consolidate duplicate targets and explicitly rebase with PUT. |
| `POST /batches/{id}/reject` | Send `{"revision": n}`; any member can reject the complete reviewed batch. |
| `GET /knowledge/search?q=...` | Published items only; independent full-text and exact cosine pgvector candidates merged with reciprocal-rank fusion. `limit` 1–40. Actual Titan embeddings are required. |
| `GET /knowledge/graph` | Bounded course-scoped snapshot of published item titles/kinds and links for the preview graph. Returns the graph revision and truncation flags; unpublished proposals are excluded. |
| `GET /knowledge/{id}` | Stable-ID item with revision, source citations, conflicts and incoming/outgoing links. `links_truncated` reports a bounded neighbor list. |
| `GET /knowledge/{id}/neighbors` | Filter `type=requires|related_to`, `direction=incoming|outgoing|both`, `limit` 1–80. Prerequisite links precede related links; `truncated` reports omitted results. |
| `GET /sources/search?q=...`, `GET /sources/{id}` | Hybrid search or exact retrieval of original uploaded page passages, document/page/official-supplementary provenance and extraction notices. No arbitrary source URL fetching. |
| `POST /chat/research` | Bounded synchronous research. Send `question` and optional recent context `[{role: user|assistant, content}]`. Default `max_seconds=20`; synchronous maximum 20 seconds. |
| `POST /chat/jobs`, `GET /chat/jobs/{id}` | Optional longer research (maximum 240 seconds), created with UUID `Idempotency-Key`; poll queued/processing/succeeded/failed and structured result. Jobs are readable only by their requester while still a member. Default transient lifetime is one hour (`RESEARCH_JOB_TTL_SECONDS`, 300–86400 seconds); successful/final-failed jobs clear request/context, expired results return 404 and the scheduled worker deletes expired rows. This is polling state, with no conversation history/list feature. |

An item proposal has `id`, `action` (`create`, `merge`, `update`, `reject`), `kind`, `title`, `content`, `citations`; a merge/update also names `target_id` and `expected_revision`. `solution` is reserved for an exercise solution supplied by an uploaded source, with separate `solution_citations`. Each citation names an existing course `source_id` and an exact quote and/or normalized `[left,top,right,bottom]` page image region. Links name `source_id`, `target_id`, `type`, `inferred`, `rationale`, `citations` and optional `rejected`. Generation assigns UUIDs on the server, rejects unresolved IDs and outside-course citations, and never publishes automatically. Semantic similarity supplies duplicate candidates; a source-only model comparison proposes matches for review. Distinct exercise statements remain separate even when on the same page. Multiple proposals modifying one published target must be consolidated before publication.

Research returns `parts: [{text,evidence_ids,derived}]`, `evidence`, `unresolved`, `notices`, `partial` and usage counters. Evidence identifies official/supplementary source provenance or external search URLs. Derived parts show working and cite the applied methods. Invalid citation IDs are withheld. Retrieval first searches published items, follows model-selected relevant links with visited-node protection, then searches uploaded passages, and calls AWS AgentCore Web Search only for remaining gaps. Time/call/token/item/hop/content budgets bound the work; exhausted budgets return supported source excerpts and unresolved questions without claiming the course lacks an answer. Answers never write to the graph.

### Processing deployment and validation

The existing pipeline Lambda polls PostgreSQL through EventBridge every minute. No request depends on FastAPI background work surviving the response. Workers use five-minute leases, bounded 240-second work, three retry attempts and durable page/embedding checkpoints. Expected scheduling latency is up to a minute per dispatch, plus retry/processing time; long PDFs span invocations. The next oldest eligible job across PDF/research work is selected to prevent starvation. A killed worker's lease expires; fencing rejects its later writes. A processing error exposes a safe generic error, while generated page uncertainty/coverage notices remain in the review batch.

Native PDF text **and rendered page images** are sent to Bedrock, so scanned pages, mathematical notation and diagrams are eligible. Each page is classified, with readable source transcription, administrative skips or unreadable/uncertain notices; truncated model output fails the unit instead of silently declaring coverage. Originals remain in private S3. Each source page and item gets a real 1024-dimensional Titan embedding; the embedding input uses the first 6,000 characters to stay within the model input budget, while full extracted text remains indexed for keyword search. Dense/ambiguous pages remain subject to human review and representative-document quality validation.

Configure `BEDROCK_MODEL_ID` (default Terraform `eu.amazon.nova-pro-v1:0`), `EMBEDDING_MODEL_ID` (`amazon.titan-embed-text-v2:0`), `WEB_SEARCH_ID` (`web-search.v1`) with account access/quotas. The current adapter expects a multimodal Converse model supporting forced tool output (Nova Pro by default) and Titan V2's 1024-dimension request format; selecting another model requires checking those capabilities and regenerating embeddings if the embedding space changes. Worker/API IAM and PrivateLink cover RDS/S3/Bedrock/AgentCore without public website fetching. No apply or live model call is needed for local tests.

AWS adapter contracts were checked against [Nova tool choice](https://docs.aws.amazon.com/nova/latest/userguide/tool-choice.html), [Nova tool schema guidance](https://docs.aws.amazon.com/nova/latest/userguide/tools-troubleshooting.html), [Titan V2 embeddings](https://docs.aws.amazon.com/bedrock/latest/userguide/model-parameters-titan-embed-text.html), [AgentCore request/response](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/web-search-api-reference.html) and [web search IAM](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/web-search-api-get-started.html). Local synthetic PDFs and AWS stubs validate code paths; live account model availability, private endpoint access, quality on representative lecture/scanned/exercise PDFs, latency and actual pilot cost still require deployment validation.

Local verification for this implementation: all 53 tests passed against disposable PostgreSQL 16 + pgvector 0.8.7 on Python 3.13, including application-role publication and signed-token MCP checks. CI additionally targets Python 3.12 and imports/renders the packaged Linux dependencies inside the AWS Lambda Python 3.12 image. Optional external MCP setup is documented in [MCP.md](MCP.md).
### Study group configuration

Members can read `GET /api/groups/{group_id}/configuration`. Owners can replace the name, description and ordered topic list with `PUT` at the same path. Send the most recent revision and preserve the UUID of each retained topic. The server assigns the next revision and returns HTTP 409 if another editor has saved since the client read it.

A future AI editor can read the snapshot and propose changes keyed by topic UUID for owner review. This endpoint enforces owner writes, including when a reviewed proposal is submitted. AI access and the review interface are future work.

### Group materials explorer

- `GET /api/groups/{group_id}/materials` lists active files and reports the category, filename, job status and whether the current member can delete each file.
- For uploads, set `X-Material-Type` to `lecture`, `exercise`, or `exam`, and send the original filename as a URL-encoded `X-Filename` header. Legacy uploads default to lecture.
- `DELETE /api/groups/{group_id}/materials/{material_id}` requires the uploader to remain a group member. For unassigned files it deletes the private object, removes it from the explorer, and cancels a queued job. Deleting it again is safe. Files assigned to a course are retained as knowledge sources and return 409, preserving their original PDFs and citations.
- S3 uploads preserve category routing and wake the durable dispatcher. Group uploads stay queued until course and origin labels are explicitly assigned; the minute schedule recovers dispatch and interrupted processing.

### Direct uploads up to 50 MiB

Start with `POST /api/groups/{group_id}/materials/uploads` and send the request UUID, filename, category and byte size. The response supplies a private S3 POST ticket scoped to a staging key and exact byte size. The browser uploads the bytes directly to S3, then calls `POST /api/groups/{group_id}/materials/uploads/{upload_id}/complete`.

The API checks the staged size and PDF signature, copies the object into the group materials prefix, and publishes the database entry. The copy fires the same category notification as the legacy API. Reuse the request UUID for a retry. An already published upload can be finalized again without duplicating the file or queued job. Unfinished staging objects expire through the bucket lifecycle rule.
