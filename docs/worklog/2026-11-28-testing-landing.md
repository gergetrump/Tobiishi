# Testing landing page

Date: 2026-11-28
Owner: Codex

## Summary
- Add a public landing page with a Cognito sign-in entry point and email sign-up instructions.
- Show the signed-in identity, email verification and Cognito groups for the two-account smoke test.

## Files
- `frontend/src/App.tsx` and `frontend/src/landing.css`.

## Checks
- Confirmed the existing demo group in the shared Cognito pool.
- Local Vite production build and Git whitespace checks passed.
- The study group route remains a backend stub.

## Decisions and follow-up
- Use the existing Cognito group for manual assignment after test account creation. Sign in again to see fresh token claims.
- Deploy this step to testing. Course and study group creation will need backend routes and a membership model.
