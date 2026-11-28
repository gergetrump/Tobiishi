# App-owned account screens and Git workflow

Date: 2026-11-28
Owner: Codex

## Summary
- Replace hosted authentication redirects with Tobiishi forms for account creation, email confirmation, sign-in, password reset and sign-out.
- Document feature branches from testing, integration back to testing, and approved milestone promotion to main.

## Files
- `frontend/src/App.tsx`, `frontend/src/AccountDetails.tsx`, `frontend/src/landing.css`, frontend dependency manifests and environment example.
- `AGENTS.md`, frontend and infrastructure documentation, and the frontend deployment workflow.

## Checks
- Node 22 Vite build and Git whitespace checks passed.
- A mocked frontend test passed account creation, code resend and verification, sign-in, groups, sign-out and password reset without leaving the app origin.
- Both live Cognito clients accepted SRP and rejected an unknown login without creating any account.

## Decisions and follow-up
- Use the existing public Cognito clients and shared pool. Amplify uses SRP and keeps browser tokens in memory.
- Complete email delivery and successful real-account sign-in with a team-controlled inbox.
