# Testing backend deployment

Date: 2026-11-28
Owner: Codex

## Summary
- Start the AWS backend on the feature branch from testing. Use FastAPI on Lambda and HTTP API Gateway for the first slice because no team EC2 instance profile or SSM-managed host is available.
- Add health, a Cognito-protected identity endpoint, and a separate placeholder handler for future file processing.

## Checks
- Verified the AWS account and investigated existing SSM and Lambda resources before deploying.

## Decisions and follow-up
- Test the API through CloudFront. Integrate PostgreSQL, course and group routes, and the document workflow in subsequent steps.

## Testing delivery
- Health deployed through API Gateway and testing CloudFront. The health body reported the first backend commit. The unsigned identity request returned 401, and the placeholder worker returned `not_implemented`.
- Reviewed the first Lambda, CloudFront, and database plans. The CloudFront change targeted the testing distribution.
- Implemented private PostgreSQL storage for groups, courses, invitations, and personal JSON documents, plus idempotent PDF intake and queued jobs. The graph schema remains open for experiments.
- Added backend CI with disposable PostgreSQL, Terraform validation, and a release ZIP. Pipeline execution, review, publication and MCP remain follow-up features.

## Verification
- The testing API health endpoint reports `e7a651a`. Migration applied all three PostgreSQL revisions and the public readiness endpoint returned HTTP 200. Backend and hosting Terraform plans reported no drift after apply.
- Four tests passed locally with disposable PostgreSQL. [Backend CI](https://github.com/gergetrump/Tobiishi/actions/runs/46168065104) passed and published the backend artifact.
- Three temporary Cognito users passed the live cohort, token rejection, group invitation, course access and membership removal checks. Private profile, personality and graph documents were isolated by user. A stale graph write returned 409.
- A synthetic PDF uploaded to private S3, retried with the same idempotency key, and produced one queued job. An authorized download matched the original, and an outsider could not obtain the URL. The Cognito test users were removed. Synthetic test records remain in testing.
