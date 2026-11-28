# Pull request previews

Each same-repository pull request to `main` gets an isolated `team15-tobiishi-pr-N` stack in AWS account `216740421823`, region `eu-west-1`. The stack contains its own VPC, private PostgreSQL, API and worker Lambdas, material bucket, and CloudFront site. It reuses only the existing Cognito user pool and a configured app client. Production and the retained `testing` environment are not modified.

The [GitHub workflow](../../../.github/workflows/preview.yml) automatically builds the exact PR head without AWS credentials, then uses trusted Terraform from `main` with S3-backed state at `previews/pr-N.tfstate`. It applies the stack, runs migrations, publishes the existing React app, checks site/API readiness, and attaches the URL to the PR as a GitHub deployment. Closing the PR automatically destroys its stack and uploaded preview data. This is intentionally disposable: do not use real course material in a preview. The existing app supplies account, group, and material screens; a small course-knowledge panel adds lecture upload, processing status, proposal review/publication, and a published graph with clickable source-backed items. It does not replace the planned full graph interface.

## Deployment setup

The private, encrypted, versioned state bucket `team15-tobiishi-preview-state-216740421823` and OIDC role `team15-tobiishi-preview-deploy` are configured. The [trust policy](oidc-trust-policy.json) uses this repository's immutable GitHub subject and accepts only jobs running from `main` with audience `sts.amazonaws.com`. The attached [permission policy](oidc-permissions-policy.json) covers the preview Terraform resources and state bucket, scopes named resources to `team15-tobiishi-pr-`, and uses the provider's `Application=TobiishiPreview` tag for network and CloudFront mutations. API Gateway child resources and CloudFront origin access controls use AWS-generated IDs, so their actions cannot be narrowed by the PR name. GitHub Actions uses these repository variables:

| Variable | Value |
| --- | --- |
| `PREVIEW_AWS_ROLE_ARN` | ARN of that preview deployment role |
| `PREVIEW_STATE_BUCKET` | `team15-tobiishi-preview-state-216740421823` |
| `PREVIEW_COGNITO_USER_POOL_ID` | Existing user pool ID (`eu-west-1_ImaKPs6Jl` in current infrastructure) |
| `PREVIEW_COGNITO_CLIENT_ID` | App client ID authorized for preview sign-in |

Do not configure long-lived AWS keys in GitHub. Do not point the state bucket variable at an empty replacement for an existing preview state: Terraform would then see no resources to update or destroy. The workflow checks the AWS account and state bucket before applying. Each push to a same-repository PR targeting `main` builds and deploys automatically; forks do not deploy. The build job executes feature-branch code with a read-only token and no AWS identity. The deploy and cleanup jobs run on separate runners, check out only `main`, and treat the build artifact as files. Changes to preview Terraform take effect only after they are merged to `main`. The old protected `preview` environment is not used by this workflow. The preview role should not be able to edit the main/production stack.

The AWS account's Nova Pro and Titan model access, RDS quota, and VPC endpoint support were checked for the first preview. Every open preview has its own RDS instance, endpoints, and CloudFront distribution, so limit concurrent previews to what the account can support. A first deployment can take over 10 minutes while AWS provisions the database and VPC Lambdas; later pushes reuse those resources. Each preview incurs AWS charges until its PR is closed and cleanup succeeds. Preview databases and buckets are destroyed without final snapshots when a PR closes.

## Verification and recovery

Open a same-repository PR to `main`. The first run may take over 10 minutes while AWS creates the database and network; later pushes reuse them. Wait for `Pull request preview` to succeed, open the PR's `preview-pr-N` deployment URL, and check the account/group/material screens. The workflow checks the website bytes, `/api/healthz` revision, `/api/readyz`, and migration revision 8. Run one synthetic PDF through the course-knowledge panel and check its citations before declaring the graph flow validated.

If deployment fails, inspect the failed workflow and Terraform state for that PR. Re-running the workflow should converge on the same isolated stack. If cleanup fails, re-run the `cleanup` job or run `terraform destroy` using that PR's exact state key and variables; never initialize a new state key to clean up an existing preview. The administrator should regularly compare open PRs against `team15-tobiishi-pr-` resources and remove orphaned previews after reviewing their state.
