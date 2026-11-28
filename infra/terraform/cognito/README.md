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
terraform -chdir=infra/terraform/cognito output -raw frontend_env > frontend/.env.local
```

If the domain prefix is unavailable, set a unique `domain_prefix` beginning with `team15-` before planning. Maintain one designated state owner until the team configures a shared state backend. Commit the provider lockfile after initialization. Share the frontend config with teammates. It contains public identifiers. Keep AWS credentials and state outside Git.

## Run and check

```sh
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173/`. Choose **Sign in or create an account**, then use Cognito's **Sign up** link. Register with a test email you control, enter the email verification code, sign in, confirm the app displays your email, and sign out. Test a second account as well. Admins can also create users in the Cognito console. For hosted deployments, add the exact HTTPS landing URL to `frontend_urls` before building the frontend.

The frontend keeps tokens in memory. Refreshing the page requires returning to Cognito, where the hosted session can still be active. The frontend is a UI starting point. Protected API endpoints still need server-side verification of the Cognito access token and a group membership check.

## Study groups

The demo Cognito group is available for manual assignment. Self-signup creates an account without granting access to course materials. Use verified Cognito `sub` as the application identity and PostgreSQL memberships for study group invitations, owner roles and timely revocations. Cognito group claims reflect the token's issue time. Use Cognito groups for coarse roles or demo cohorts. Course-specific groups and synchronization can be revisited when real membership workflows exist.
