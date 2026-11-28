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
