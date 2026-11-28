# Add Cognito sign-up and frontend login

Date: 2026-11-28
Owner: Codex

## Summary

- Added an independent Terraform stack for Cognito email signup, verification, a public OAuth client, hosted sign-in and one optional demo cohort.
- Added a React entry point for login, callback and logout using Authorization Code with PKCE. Tokens are kept in memory.

## Files

- `infra/terraform/cognito/` and `infra/README.md`
- `frontend/` entry point, auth module and environment example
- `.gitignore`

## Checks

- Checked Git whitespace, frontend source syntax, and Terraform configuration structure.
- AWS Cognito and STS endpoints were unreachable in the workspace. Terraform is unavailable, and npm failed to resolve its registry. Live deployment, build and browser verification remain pending.

## Decisions and follow-up

- Used the Lite tier with classic hosted UI for the first demo. Course access remains an application membership check. Test registration and email verification after Terraform apply.
