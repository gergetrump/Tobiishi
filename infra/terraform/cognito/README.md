# Cognito sign-up and sign-in

This independent Terraform stack uses account `216740421823` in `eu-west-1`. It creates an email-verified user pool, a public OAuth app client with authorization code and PKCE, a Cognito-hosted sign-in domain, and a demo cohort group. It can be deployed before EC2 or RDS.

## Deploy

From the repository root, in the AWS-authenticated terminal:

```sh
export AWS_PROFILE=ai-campus
aws sts get-caller-identity --region eu-west-1
terraform -chdir=infra/terraform/cognito init
terraform -chdir=infra/terraform/cognito validate
terraform -chdir=infra/terraform/cognito plan -out=cognito.tfplan
terraform -chdir=infra/terraform/cognito apply cognito.tfplan
```

If the domain prefix is unavailable, set a unique `domain_prefix` beginning with `team15-` before planning. Maintain one designated state owner until the team configures a shared state backend. Commit the provider lockfile after initialization. Share the frontend config with teammates. It contains public identifiers. Keep AWS credentials and state outside Git.

## Run and check

For local testing, set these public values in `frontend/.env.local`:

```dotenv
VITE_COGNITO_USER_POOL_ID=eu-west-1_ImaKPs6Jl
VITE_COGNITO_CLIENT_ID=20shnbm2711p9ahh98mkf6u91e
```

Run `npm ci` and `npm run dev` from `frontend/`. Open `http://localhost:5173/`, choose **Create an account**, register with an email you control, enter its verification code, and sign in. Confirm the app shows your verified email and groups. Sign out, exercise **Forgot password?**, then sign in with the new password. Testing and production use separate public clients on the shared user pool.

The frontend uses Cognito SRP for sign-in and restores the current browser’s session and refreshes tokens while the Cognito refresh token is valid. Protected API endpoints still need server-side verification of the Cognito access token and a group membership check.

## Study groups

The demo Cognito group is available for manual assignment. Self-signup creates an account without granting access to course materials. Use verified Cognito `sub` as the application identity and PostgreSQL memberships for study group invitations, owner roles and timely revocations. Cognito group claims reflect the token's issue time. Use Cognito groups for coarse roles or demo cohorts. Course-specific groups and synchronization can be revisited when real membership workflows exist.
