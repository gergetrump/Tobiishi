# Tobiishi frontend

React and Vite provide the frontend entry point in `src/App.tsx`. Authentication lives in `src/auth.ts` and redirects to Cognito for sign-in, account creation and email verification.

Run `npm install` and `npm run dev` from this directory. Without local Cognito settings, the shell shows a configuration message. Follow the [Cognito deployment guide](../infra/terraform/cognito/README.md) to generate the public settings for `.env.local` and test the sign-in flow.
