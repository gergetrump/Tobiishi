# Backend deployment checklist

Date: 2026-11-28
Owner: Codex

## Summary
- Documented the testing baseline and ordered AWS backend delivery, validation, repeatable release and rollback steps.

## Files
- `docs/backend-deployment-checklist.md`.

## Checks
- Verified testing frontend and Terraform workflow results for `1899aad`, testing root HTTP 200, and `/api/healthz` HTTP 403.
- Confirmed AWS account and checked team EC2, RDS and API Gateway v2 inventory. Reviewed backend placeholders and the Terraform starter. Verified checklist relative links and Git whitespace.

## Decisions and follow-up
- The first proposed slice is a health endpoint. Confirm sponsor networking and the group membership model before their implementation.
