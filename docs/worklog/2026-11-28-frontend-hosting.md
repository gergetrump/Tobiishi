# Frontend hosting

Date: 2026-11-28
Owner: Codex

## Summary
- Deployed separate HTTPS testing and production sites from private S3 buckets and CloudFront.
- Added GitHub Actions for branch-based publishing using AWS OIDC. Each branch has a role scoped to its site bucket.
- Added a testing OAuth client and a production callback to the existing Cognito stack. Localhost remains registered on the production client.

## Files
- `infra/terraform/hosting/` defines hosting and IAM.
- `infra/terraform/cognito/main.tf` configures the hosted app clients.
- `.github/workflows/deploy-frontend.yml` builds and deploys on branch pushes. `frontend/deploy.sh` publishes assets first and the entry point last.

## Checks
- STS confirmed account 216740421823. Amplify denied app discovery. Existing S3 and CloudFront access supported the static hosting deployment.
- Reviewed the saved hosting, IAM and Cognito plans before applying. No replacements or deletions. Both stacks reported no drift after apply.
- Built and deployed both variants. Both public URLs returned HTML and JavaScript with the expected client ID and passed PKCE login, sign-up page and logout redirect checks.
- Updated the role trust subjects to use GitHub’s immutable repository and owner IDs after the first run reached the AWS credential step. The reviewed fix changes only the two trust policies.
- GitHub Actions run 46164259991 completed successfully on testing commit `a786eaa`. The workflow built, authenticated through OIDC, published to S3 and verified the hosted entry point. The original run failed before publishing.
- Terraform formatting, deployment script syntax, workflow YAML parsing, Git ignore checks and Git diff whitespace checks passed.

## Decisions and follow-up
- Integrate changes on `testing` and promote through a PR into `main`. Production is serving the manually uploaded initial build. Production automation begins when the workflow is merged to `main`.
- Both clients share one user pool. Complete the interactive verification-code and authenticated callback test using a team-controlled inbox.
