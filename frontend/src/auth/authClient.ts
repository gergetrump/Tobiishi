/* The few identity calls the sign-in screens make, behind one interface. The default implementation is Amplify
 * (Cognito); a dev-only in-memory mock (`mockAuthClient.ts`) replaces it for `?mock=1&auth=1` when no Cognito
 * settings exist, so the whole sign-up and onboarding flow can be clicked through without a backend. */
import {
  autoSignIn, confirmResetPassword, confirmSignIn, confirmSignUp, resendSignUpCode,
  resetPassword, signIn, signOut, signUp,
} from "aws-amplify/auth";
import { configured, sessionClaims, type Claims } from "./amplify";

export interface AuthClient {
  signIn(input: { username: string; password: string }): Promise<{ isSignedIn: boolean; nextStep: { signInStep: string } }>;
  signUp(input: { username: string; password: string }): Promise<{ isSignUpComplete: boolean; nextStep: { signUpStep: string } }>;
  confirmSignUp(input: { username: string; confirmationCode: string }): Promise<{ nextStep: { signUpStep: string } }>;
  autoSignIn(): Promise<{ isSignedIn: boolean }>;
  resendSignUpCode(input: { username: string }): Promise<unknown>;
  resetPassword(input: { username: string }): Promise<{ isPasswordReset: boolean }>;
  confirmResetPassword(input: { username: string; confirmationCode: string; newPassword: string }): Promise<unknown>;
  confirmSignIn(input: { challengeResponse: string }): Promise<{ isSignedIn: boolean }>;
  signOut(): Promise<unknown>;
  sessionClaims(forceRefresh?: boolean): Promise<Claims | undefined>;
}

const amplifyAuthClient: AuthClient = {
  signIn: ({ username, password }) => signIn({ username, password, options: { authFlowType: "USER_SRP_AUTH" } }),
  signUp: ({ username, password }) => signUp({
    username, password,
    options: { userAttributes: { email: username }, autoSignIn: { authFlowType: "USER_SRP_AUTH" } },
  }),
  confirmSignUp: input => confirmSignUp(input),
  autoSignIn: () => autoSignIn(),
  resendSignUpCode: input => resendSignUpCode(input),
  resetPassword: input => resetPassword(input),
  confirmResetPassword: input => confirmResetPassword(input),
  confirmSignIn: input => confirmSignIn(input),
  signOut: () => signOut(),
  sessionClaims,
};

let client: AuthClient = amplifyAuthClient;

/** The active client. Read it when a call is made, not at module load, because the dev mock is installed later. */
export const getAuthClient = (): AuthClient => client;

/** The dev mock is wanted: a dev build, no Cognito settings, and `?mock=1&auth=1`. Always false in a production build. */
export function wantsMockAuth(search = typeof location === "undefined" ? "" : location.search): boolean {
  if (!import.meta.env.DEV || configured) return false;
  const params = new URLSearchParams(search);
  return params.get("mock") === "1" && params.get("auth") === "1";
}

/** Whether sign-in can work at all (Cognito configured or the dev mock active). */
export const authAvailable = (): boolean => configured || client !== amplifyAuthClient;

/** Install the dev mock when wanted. Call (and await) once before the first render. */
export async function prepareAuthClient(): Promise<void> {
  // `import.meta.env.DEV` is replaced by `false` in a production build, so this whole branch and the dynamic import
  // below are removed and the mock module is never emitted.
  if (import.meta.env.DEV && wantsMockAuth()) {
    client = (await import("./mockAuthClient")).mockAuthClient;
  }
}
