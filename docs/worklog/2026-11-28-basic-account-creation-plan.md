# Plan basic account creation

Date: 2026-11-28
Owner: Codex

## Summary

- Added admin-provisioned accounts to the MVP. The primary path uses Cognito user creation. The fallback uses seeded application accounts and backend sessions.

## Files

- `infra/docs/AWS_ARCHITECTURE.md`
- `infra/docs/STUDY_GROUP_MVP.md`

## Checks

- Verified the MVP link to the account plan and reviewed the diagram against both sign-in paths.

## Decisions and follow-up

- Cognito access is pending organizer confirmation. Test the owner, a member and an authenticated outsider. Confirm MCP authentication separately.
