# AWS backend deployment checklist

## Testing baseline · 2026-11-28

- [x] Testing serves the React/Vite frontend over HTTPS through CloudFront and private S3. The root returned HTTP 200 at [the testing URL](https://d2trqxtvcco5u3.cloudfront.net/).
- [x] Tobiishi serves its own account forms. Cognito has separate testing and production app clients on one pool and an existing `team15-tobiishi-demo-study` group. Previous checks covered the forms with mocked responses and verified that the live testing client accepts SRP requests.
- [x] Testing commit `1899aad` passed [frontend deployment](https://github.com/gergetrump/Tobiishi/actions/runs/46166555442) and [Terraform validation](https://github.com/gergetrump/Tobiishi/actions/runs/46166555406). The Terraform workflow covers Cognito and hosting.
- [ ] Confirm email delivery and successful sign-in with two team-controlled inboxes. Add the users to the demo Cognito group and sign in again to check fresh group claims.
- [ ] Deploy the first API. Testing `/api/healthz` returned HTTP 403. The FastAPI app, routes, worker, migrations, and tests are placeholders. In account `216740421823`, read-only checks in `eu-west-1` returned no team-prefixed EC2 instances in active or stopped states, RDS DB instances, or API Gateway v2 APIs. The existing [EC2/S3 starter](../infra/terraform/README.md) is infrastructure code awaiting deployment.

## 1. Make the smallest backend runnable locally

- [ ] Branch from `origin/testing` under `feature/<name>`. Declare the Python runtime and dependencies in `backend/pyproject.toml`, and document a clean install and a repeatable test command.
- [ ] Implement a FastAPI entry point and `GET /api/healthz` for process liveness. Return HTTP 200 and the deployed commit SHA. Add `GET /api/readyz` when the database is wired. It should return 503 when a required dependency is down.
- [ ] Start Uvicorn locally, run the backend tests, and confirm the health response. Keep group, database, and AI work out of this first deploy.

## 2. Deploy the health endpoint to AWS testing

- [ ] Run `AWS_PROFILE=ai-campus aws sts get-caller-identity --region eu-west-1` and confirm account `216740421823`. Confirm the approved VPC, subnet, small EC2 type, SSM instance profile, and outbound path for package installation and SSM. Use the `team15-` prefix and follow the [event AWS guidelines](../infra/AWS_GUIDELINES.md).
- [ ] Reuse the EC2 starter where applicable. Have the state owner review the saved Terraform plan before applying. Use encrypted EBS and IMDSv2. Confirm the instance is managed by Systems Manager and reachable through Session Manager. Keep SSH closed.
- [ ] Install a versioned build and run FastAPI as an unprivileged systemd service on the host. Verify the health response from the instance before opening an external path. Initially use SSM port forwarding for end-to-end API checks if the lab has yet to approve the ingress.
- [ ] For browser integration, keep the static CloudFront origin and add a testing `/api/*` behavior pointing at the private EC2 origin if permitted. Confirm VPC origin and service-linked role permissions before changing the distribution. Disable API caching, forward `Authorization` and required query strings, and allow the API methods. If the lab blocks that route, agree on an approved HTTPS API origin before changing frontend configuration. [CloudFront VPC origin requirements](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html)
- [ ] **Pass when** `curl -fsS https://d2trqxtvcco5u3.cloudfront.net/api/healthz` returns HTTP 200 and the expected SHA, and the frontend root still loads.

## 3. Make each change quick to test and roll back

- [ ] Add backend CI for pull requests and pushes to `testing`. Install pinned dependencies, run tests, and package an artifact identified by Git SHA. Run checks before merging. Keep the frontend workflow independent.
- [ ] Start with a repeatable SSM deploy command. Use a private artifact location and verify the artifact checksum. Scope a separate GitHub OIDC deployment role to the testing branch, testing artifacts, and intended SSM target when automating. Run one deployment per environment at a time.
- [ ] Deploy the candidate into a separate release directory, switch the service to it, and check the SSM command result, systemd status, and public health SHA. Keep the previous release. If health or a smoke test fails, switch back and repeat the check. Use backward-compatible migrations so a code rollback can run against the migrated database.
- [ ] Record the candidate SHA, deployment result, and smoke-test results on the PR. Check systemd logs with `journalctl -u <api-unit> -n 100 --no-pager` over SSM when a deployment fails. Keep credentials and tokens out of logs.

## 4. Verify identity, group membership, and course creation

- [ ] Provision small private RDS PostgreSQL in the approved VPC. Restrict its security group to the app security group. Use environment-scoped credentials from an approved secret store, encrypted connections, and migration credentials separate from the application role.
- [ ] Implement and run versioned migrations for users keyed by Cognito `sub`, study groups, memberships and roles, and courses. Confirm `/api/readyz` succeeds after migration. Seed only synthetic testing data.
- [ ] Send the Cognito **access token** from the app to a minimal `GET /api/me`. Verify signature, issuer, expiry, `token_use=access`, and the environment's app-client ID. Confirm missing, invalid, expired, and wrong-client tokens return 401. [Cognito JWT verification](https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-tokens-verifying-a-jwt.html)
- [ ] Confirm the membership model with the team. The existing proposal uses the Cognito group for the demo cohort and PostgreSQL for authoritative study-group membership and roles. If Cognito must mirror each study group, define server-side synchronization and how revocations work before exposing group management. Cognito tokens reflect membership at issuance.
- [ ] Implement group and course creation, member invitation and acceptance, and authorization checks. Connect the frontend through the same testing origin. Use three test users: A creates a group and course, B joins and sees the same course, and C cannot access it. Confirm a removed member loses API access. When checking the demo Cognito cohort, have A and B sign in again after manual assignment and confirm both see the same claim.

## 5. Add the study-material pipeline in small releases

- [ ] **Uploads:** Store one synthetic PDF in private S3 under a server-generated key. Record metadata and a job in PostgreSQL. Verify authorized download, denied cross-group access, and safe retry.
- [ ] **Worker:** Run a separate systemd service. Claim persisted jobs with bounded retries, extract page references, and call the event-approved EU Bedrock inference profile. Verify status transitions, one completed result per job, and readable failures.
- [ ] **Review and publication:** Create a source-backed draft, review it, and publish the graph and island revision together. Verify drafts stay private and committed revisions are visible to authorized members.
- [ ] **Read-only MCP:** Expose only published group data after testing authentication with the intended client. Verify a member can read, a non-member cannot read, and mutation tools are unavailable.

## 6. Promote a verified milestone

- [ ] Keep production data, secrets, artifacts and service permissions scoped to production. Record any planned Cognito pool sharing explicitly.
- [ ] Obtain milestone approval, then merge `testing` into `main`. Promote the exact backend artifact tested in staging. Apply reviewed production infrastructure and migrations separately where required.
- [ ] Check production health and readiness, its release SHA, and the authorized and denied smoke flows. Keep the previous release available and verify recovery if a rollback is needed.

## Testing implementation update

- [x] FastAPI health endpoint deployed through testing CloudFront on Lambda and HTTP API Gateway. No existing SSM profile was available. The serverless path replaces checklist steps for the EC2 host, VPC origin and systemd.
- [x] Added a backend CI workflow for Python, disposable PostgreSQL tests, ZIP packaging and Terraform validation. The state owner applies reviewed plans. See the [backend runbook](../backend/README.md) for deployments and rollback.
- [x] Applied PostgreSQL schema revision 3. Health reports `e7a651a` and readiness confirms database connectivity through testing CloudFront.
- [x] Verified live testing-client sign-in, demo cohort claims, wrong-client and ID-token denial, three-user group/course access and removal, private document isolation, and idempotent PDF upload with a queued job and authorized download. Temporary test Cognito users were removed.
- [ ] Verify email delivery and confirmation with team-controlled inboxes. Synthetic test accounts exercised sign-in without sending email.
- [ ] Connect the queued document jobs to the custom processor, then implement review, publication and MCP. The placeholder worker has no event trigger.
- [ ] Approve production promotion once the testing slice is verified.

Personal profile, learning-personality and experimental graph documents are private per Cognito subject. They are separate from published course knowledge. Their versioned JSON API is in the backend runbook.
