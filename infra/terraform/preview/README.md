# Pull request previews

Each same-repository pull request to `main` gets an isolated `team15-tobiishi-pr-N` stack in AWS account `216740421823`, region `eu-west-1`. The stack contains its own VPC, private PostgreSQL, API and worker Lambdas, material bucket, and CloudFront site. It reuses only the existing Cognito user pool and a configured app client. Production and the retained `testing` environment are not modified.

The [GitHub workflow](../../../.github/workflows/preview.yml) builds the exact PR head, uses S3-backed Terraform state at `previews/pr-N.tfstate`, applies the stack, runs migrations, publishes the existing React app, checks site/API readiness, and places the URL on the pull request. Closing the PR destroys its stack and uploaded preview data. This is intentionally disposable: do not use real course material in a preview. The existing app supplies account, group, and material screens; a small course-knowledge panel adds lecture upload, processing status, proposal review/publication, and published-item search with citations for preview checks. It does not replace the planned full graph interface.

## One-time setup before enabling the workflow

An AWS administrator must provision a versioned, private S3 Terraform state bucket with server-side encryption and an OIDC deployment role. This repository uses GitHub's immutable OIDC subject prefix, so the role must trust only `repo:gergetrump@135437968/Tobiishi@1475613083:environment:preview` with audience `sts.amazonaws.com`. The role needs the preview stack's Terraform operations plus read/write/delete of `previews/pr-*.tfstate` and their `.tflock` objects. Scope resource creation to the `team15-tobiishi-pr-` prefix where AWS supports resource-level permissions. GitHub Actions needs repository variables:

| Variable | Value |
| --- | --- |
| `PREVIEW_AWS_ROLE_ARN` | ARN of that preview deployment role |
| `PREVIEW_STATE_BUCKET` | Existing versioned Terraform state bucket |
| `PREVIEW_COGNITO_USER_POOL_ID` | Existing user pool ID (`eu-west-1_ImaKPs6Jl` in current infrastructure) |
| `PREVIEW_COGNITO_CLIENT_ID` | App client ID authorized for preview sign-in |

Do not configure long-lived AWS keys in GitHub. Do not point the state bucket variable at an empty replacement for an existing preview state: Terraform would then see no resources to update or destroy. The workflow checks the AWS account and state bucket before applying. Configure the `preview` GitHub environment with required reviewers if PR authors are not all trusted to run Terraform with the deployment role. Fork PRs do not deploy. The preview role should not be able to edit the main/production stack.

The current AWS event account's Bedrock model access, quotas, IAM permissions, VPC endpoint support, and capacity for multiple small RDS instances must be checked before activation. Every open preview has its own RDS instance, endpoints, and CloudFront distribution, so limit concurrent previews to what the account can support. This buys simple, strong isolation at the cost of slower startup and per-PR AWS charges. Preview databases and buckets are destroyed without final snapshots when a PR closes.

## Verification and recovery

Open a same-repository PR to `main`. Wait for `Pull request preview` to succeed, open **View deployment**, and check the account/group/material screens. The workflow checks the website bytes, `/api/healthz` revision, `/api/readyz`, and migration revision 8. Run one synthetic PDF through the course-knowledge panel and check its citations before declaring the graph flow validated.

If deployment fails, inspect the failed workflow and Terraform state for that PR. Re-running the workflow should converge on the same isolated stack. If cleanup fails, re-run the `cleanup` job or run `terraform destroy` using that PR's exact state key and variables; never initialize a new state key to clean up an existing preview. The administrator should regularly compare open PRs against `team15-tobiishi-pr-` resources and remove orphaned previews after reviewing their state.
