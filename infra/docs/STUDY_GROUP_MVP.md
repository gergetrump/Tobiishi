# Study groups · MVP and AWS architecture

## What the demo should prove

One member uploads a lecture PDF. A second member sees the same lecture level without uploading a copy. They open it, answer a short question, earn a course badge and appear on that level on the study map. A nonmember cannot browse or download the materials. Only the uploader can delete their file.

Start with one group, two member accounts and one lecture PDF. Once that flow works, add one exercise sheet with a linked hint and one past exam that exposes a missing topic. Use reviewed fixtures to develop these views while AWS and document processing are being set up.

## AWS services

| Service | Responsibility |
| --- | --- |
| EC2 | Small CPU instance running the web app and API, plus a separate worker process for PDF parsing and Bedrock. Serve the browser app and API from the same origin. |
| S3 | One private bucket per environment. Store each uploaded document once per upload under a generated group/document key. Authorized members read the same object. Use short-lived presigned URLs where needed. [S3 presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html) |
| RDS PostgreSQL | Store app identity links, groups, memberships, uploads, jobs, editable topics, map levels, exam gaps, attempts and badges. Keep the database private and restrict connections to the app host. |
| Amazon Bedrock | Classify topics, summarize lecture content, and propose questions and hints as structured output. Call from the worker using its AWS role. Start with an event-approved EU inference profile and verify it with a small synthetic request. [Nova Lite model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-lite.html) |
| Cognito user pool, if approved | Issue application identities. Verify availability and permissions early. Provision basic accounts via the Cognito console or admin API if approved. Otherwise use seeded backend accounts for the demo. See the [account plan](AWS_ARCHITECTURE.md#basic-account-creation). |
| CloudWatch Logs, if available | Track job failures and deployment issues using document and job IDs. Keep document contents and credentials out of logs. |

Use `eu-west-1`, sponsor-approved sizes and the `team15-` resource prefix. See [AWS guidelines](../AWS_GUIDELINES.md). A PostgreSQL jobs table is enough for the first worker. Add SQS if separate workers or queue management become necessary. An S3 bucket alone does not enforce group membership.

## Group and file permissions

- Creating a named group creates a group row and an owner membership in one transaction. The course page is a route such as `/groups/:id`, rendered from those records.
- Owners update settings and invite friends. MVP assumption: an invitation is a single-use, expiring link. An authenticated recipient redeems it. If an invite is tied to an email, verify the recipient's email before accepting.
- Members can view the map, upload and download. Before any group read or file access, the API checks the authenticated user's membership for that group. Enforce uploader-only deletion server-side, including when the requester owns the group.
- Keep originals private. Issue authorized downloads with short expiry and avoid exposing S3 keys as an access mechanism. For the first demo, uploading through the API is fine and makes size/type validation simple. If adding direct S3 uploads, issue a unique key and enqueue processing only after an authenticated finalize call verifies the upload.
- Deleting a file hides it immediately, removes its derived content or marks it for regeneration, and schedules object deletion. A worker must check the file still exists logically before publishing. Any already issued download URL can remain valid until its expiry.

## Topic setup and upload jobs

The owner can enter topics manually or request an AI draft from a syllabus or uploaded material. An AI draft stays editable in settings. Editing topics keeps stable IDs where possible. A review or reclassification action can update relations after major edits. New files get a visible `queued → processing → ready/failed` status. Poll that status in the UI.

| Upload | What the worker does | What the map shows |
| --- | --- | --- |
| Lecture | Extract page-indexed PDF text. Match to existing topics and produce sections, cited explanations and a few answerable checkpoint questions. | A lecture level with a dedicated page, readable source references and a short quiz. |
| Exercises and solutions | Extract questions and optional solutions. Match each question to relevant lecture/topic IDs. Draft hints that lead students back to those lectures. Keep answers out of the pre-attempt response. | A distinct exercise level. Track attempts, elapsed time and hints used. Award completion from correctness with any scoring weights deferred. |
| Past exam | Extract required topics with page references. Compare against a compact topic coverage summary. Mark uncertain matches for review and deduplicate gap records by topic. | Unlinked islands for missing topics. When new lecture material demonstrably covers a gap, link the island to the new level. |

Use one worker with three handlers. Keep one processing version per document, make retries safe with unique job IDs and upserts or atomic replacement, and commit derived content together with the ready status. Limit file size and page count. Treat extracted text as untrusted input. Validate model output and render structured sections as text or sanitized markup. For the MVP, review a handful of generated questions and links before presenting them. Page references support users checking the originals.

## Map and student state

The API returns shared levels and links plus the requesting user's attempts and badges. Use stable IDs and simple 2D positions so adding a lecture does not move every node. Show newly uploaded lectures as revealed and exam gaps as islands. Store the last level each member opens. Within this group, clicking an avatar shows the member's display profile and course badges. Keep raw attempts, answers and timing private to the student. For the first demo, use a simple map with a clickable node and one badge rule.

## First API and data slice

| API | Minimum behavior |
| --- | --- |
| `POST /groups`, `GET /groups/{id}` | Create group with owner or return group details after membership check. |
| `POST /groups/{id}/invites`, `POST /invites/accept` | Issue invitation as owner and redeem as an authenticated recipient. |
| `POST /groups/{id}/documents` | Accept a lecture PDF and return document ID and queued status. |
| `GET /groups/{id}/documents/{docId}` | Return status to members. Use a separate authorized download action. |
| `DELETE /groups/{id}/documents/{docId}` | Allow the uploader to remove their own file. |
| `GET /groups/{id}/map`, `GET /groups/{id}/levels/{levelId}` | Return published content, member positions and badge summaries. |
| `POST /groups/{id}/levels/{levelId}/attempts` | Grade one simple question server-side and grant an idempotent badge. |

Start tables: `users`, `groups`, `memberships`, `invites`, `topics`, `documents`, `jobs`, `levels`, `attempts`, `badges`, and `member_positions`. Add exercise links and exam gaps when their handlers land. Carry the group ID through all course-owned records. Validate that child records belong to the same group at every lookup.

## Three-person split and build order

1. **Backend and AWS** verifies sponsor access, creates private storage and database, and implements group membership, upload and job status. Start with local PostgreSQL if RDS setup delays development.
2. **Frontend and UX** builds the group shell, upload status, map and lecture/checkpoint flow against agreed JSON fixtures. Integrate one end-to-end lecture before adding views.
3. **AI and learning content** prepares three authorized or synthetic sample PDFs, builds the lecture handler and validates page references and answers. Add exercise hints next and exam gaps after that.

First integration test: create a group, invite a second account, upload once, and open the lecture from both accounts. Try a download as a nonmember and deletion as the second account, then pass the quiz and verify the badge persists after reload. Use fixture-backed content if Bedrock is unavailable. Keep cloud resources small and record verification before opening the demo to others.

## Open decisions

Confirm the repo URL, deployment owner, sponsor access for Cognito, Bedrock and RDS, and which PDFs may be shared. This plan assumes a single demo environment while the first slice is built. No infrastructure has been provisioned.
