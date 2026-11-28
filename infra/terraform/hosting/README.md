# Frontend hosting

| Environment | Push branch | Public URL |
| --- | --- | --- |
| Testing | `testing` | [Testing](https://d2trqxtvcco5u3.cloudfront.net/) |
| Production | `main` | [Production](https://d3w0khtymfj2ih.cloudfront.net/) |

Merge feature PRs into `testing`. After verifying the testing site, open a PR from `testing` to `main` to promote those changes. GitHub Actions builds each pushed revision and deploys it to the matching site. The workflow and the Cognito frontend changes must be committed on each deployment branch for its workflow to run. Check the **Deploy frontend** run in the repository's Actions tab after each push.

CloudFront serves each site over HTTPS from its own private S3 bucket. The workflow uses short-lived AWS credentials via GitHub OIDC. The role for each branch can write objects in its corresponding bucket. Authentication uses separate app clients on the shared hackathon Cognito pool, so test and production accounts share a directory.

The designated deployer should use the existing local state for this stack and the Cognito stack. Use the team AWS profile in `eu-west-1`; review plans before applying. The Cognito variables for the current hosted sites are:

```hcl
frontend_urls = ["http://localhost:5173/", "https://d3w0khtymfj2ih.cloudfront.net/"]
testing_url   = "https://d2trqxtvcco5u3.cloudfront.net/"
```

Save those public inputs in the Cognito stack's ignored `hosting.auto.tfvars` for consistent plans. If site URLs or pool IDs change, update the workflow's public build settings. For a manual deploy, build using `frontend_env` (production) or `testing_frontend_env` (testing) from the Cognito stack as exported Vite variables, then run `AWS_PROFILE=ai-campus frontend/deploy.sh testing` or `AWS_PROFILE=ai-campus frontend/deploy.sh production` from the repository root.
