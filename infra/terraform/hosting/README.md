# Frontend hosting

| Environment | Push branch | Public URL |
| --- | --- | --- |
| Testing | `testing` | [Testing](https://d2trqxtvcco5u3.cloudfront.net/) |
| Production | `main` | [Production](https://d3w0khtymfj2ih.cloudfront.net/) |

Open feature PRs against `main`. A push to a same-repository PR builds an isolated full-stack preview; closing the PR destroys it. A merge to `main` runs **Deploy production app**, which updates the production backend, applies database migrations, connects `/api/*` to the production API, and then publishes the frontend. The retained `testing` branch still runs **Deploy frontend** for its site.

CloudFront serves each site over HTTPS from its own private S3 bucket. The workflow uses short-lived AWS credentials via GitHub OIDC. The role for each branch can write objects in its corresponding bucket. Authentication uses separate app clients on the shared hackathon Cognito pool, so test and production accounts share a directory.

The designated deployer should use the existing local state for this hosting stack and the Cognito stack. Use the team AWS profile in `eu-west-1`; review plans before applying. Hosting plans require `production_api_origin`, the hostname emitted by the production backend stack, so a later manual hosting apply cannot silently remove its `/api/*` route. Also pass the current `testing_api_origin` when planning hosting changes. The Cognito variables for the current hosted sites are:

```hcl
frontend_urls = ["http://localhost:5173/", "https://d3w0khtymfj2ih.cloudfront.net/"]
testing_url   = "https://d2trqxtvcco5u3.cloudfront.net/"
```

Save those public inputs in the Cognito stack's ignored `hosting.auto.tfvars` for consistent plans. If site URLs or pool IDs change, update the workflow's public build settings. For a manual deploy, export `VITE_COGNITO_USER_POOL_ID` and the target's `VITE_COGNITO_CLIENT_ID` as listed in the workflow, run `npm run build --prefix frontend`, then run `AWS_PROFILE=ai-campus frontend/deploy.sh testing` or `AWS_PROFILE=ai-campus frontend/deploy.sh production` from the repository root.

## Terraform checks in GitHub Actions

The Validate Terraform workflow checks formatting, installs providers using the tracked lockfiles, and validates the Cognito and hosting configuration. It uses no AWS credentials or state. It runs on infrastructure PRs and relevant pushes to `testing` or `main`.

To reproduce or modify the hosting or Cognito infrastructure, the designated state owner should use the existing state, review a Terraform plan, and apply it locally. Restore existing state or import existing AWS resources if state is lost. The production backend uses a separate, locked S3 state and a scoped deployment role; see [production deployment](../preview/PRODUCTION.md).
