# Tobiishi testing backend

FastAPI runs on Lambda behind API Gateway. The testing CloudFront site forwards `/api/*` to the API. Backend state is in private RDS PostgreSQL with IAM authentication for the application. PDF objects go to a private S3 bucket. The pipeline Lambda is a placeholder and queued jobs remain available for future processing.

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

Set `TOBIISHI_TEST_DATABASE_URL` to a fresh PostgreSQL database named `tobiishi_test` to run the integration suite. Its setup creates roles and tables. The [backend workflow](../.github/workflows/validate-backend.yml) supplies a disposable database and publishes a ZIP named for the checked commit.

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

### Study group configuration

Members can read `GET /api/groups/{group_id}/configuration`. Owners can replace the name, description and ordered topic list with `PUT` at the same path. Send the most recent revision and preserve the UUID of each retained topic. The server assigns the next revision and returns HTTP 409 if another editor has saved since the client read it.

A future AI editor can read the snapshot and propose changes keyed by topic UUID for owner review. This endpoint enforces owner writes, including when a reviewed proposal is submitted. AI access and the review interface are future work.

### Group materials explorer

- `GET /api/groups/{group_id}/materials` lists active files and reports the category, filename, job status and whether the current member can delete each file.
- For uploads, set `X-Material-Type` to `lecture`, `exercise`, or `exam`, and send the original filename as a URL-encoded `X-Filename` header. Legacy uploads default to lecture.
- `DELETE /api/groups/{group_id}/materials/{material_id}` requires the uploader to remain a group member. It deletes the private object, removes it from the explorer, and cancels a queued job. Deleting it again is safe.
- New S3 uploads invoke the worker and select the category-specific pipeline placeholder. The durable processing job stays queued for future extraction.

### Direct uploads up to 50 MiB

Start with `POST /api/groups/{group_id}/materials/uploads` and send the request UUID, filename, category and byte size. The response supplies a private S3 POST ticket scoped to a staging key and exact byte size. The browser uploads the bytes directly to S3, then calls `POST /api/groups/{group_id}/materials/uploads/{upload_id}/complete`.

The API checks the staged size and PDF signature, copies the object into the group materials prefix, and publishes the database entry. The copy fires the same category notification as the legacy API. Reuse the request UUID for a retry. An already published upload can be finalized again without duplicating the file or queued job. Unfinished staging objects expire through the bucket lifecycle rule.
