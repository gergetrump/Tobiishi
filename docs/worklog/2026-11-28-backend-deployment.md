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
