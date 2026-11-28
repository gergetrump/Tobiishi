# Cognito deployment

Date: 2026-11-28
Owner: Codex

## Summary
- Deployed the existing Cognito stack in account `216740421823`, region `eu-west-1`, with the `ai-campus` profile. The pool enables email sign-up and verification. The public web client uses authorization code with PKCE through the existing React app.
- Generated the live public Cognito configuration and started Vite at `http://localhost:5173/`.

## Files
- `infra/terraform/cognito/.terraform.lock.hcl` records the signed AWS provider selection.
- `frontend/package-lock.json` records the installed dependencies.
- `frontend/.env.local` contains public app settings and is Git-ignored.

## Checks
- STS verified the account and team IAM identity. The pool inventory returned no team-prefixed pools, and the domain lookup returned no assigned pool for `team15-tobiishi-auth`.
- Terraform format and validation passed. Reviewed the saved plan before applying. It contained four Cognito creates with the team prefix and no updates, replacements, or deletions. Apply succeeded, and the post-apply plan reported no changes.
- npm install and production build with the live environment passed. A live HTTP smoke check confirmed Vite, OIDC discovery, the S256 PKCE request, Cognito's hosted login and email sign-up pages, and the logout redirect to localhost.
- Git ignore checks passed for state, plans, downloaded providers, and the local environment. Git diff whitespace check passed.

## Decisions and follow-up
- Retained the team's existing Terraform and frontend implementation. Local Cognito state is in this checkout. Use this state for subsequent Terraform changes until the team coordinates a shared backend.
- Complete the interactive email-verification and authenticated callback test with a team-controlled inbox. No test user was created during the smoke check.
