/* Amplify (Cognito) setup and the pure helpers of the sign-in flow. Importing this module configures Amplify once. */
import { Amplify } from "aws-amplify";
import { fetchAuthSession } from "aws-amplify/auth";
import { cognitoUserPoolsTokenProvider } from "aws-amplify/auth/cognito";
import { defaultStorage } from "aws-amplify/utils";

const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID;
const userPoolClientId = import.meta.env.VITE_COGNITO_CLIENT_ID;
export const configured = Boolean(userPoolId && userPoolClientId);
export const minimumPasswordLength = 8;

if (configured) {
  Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId } } });
  cognitoUserPoolsTokenProvider.setKeyValueStorage(defaultStorage);
}

export const titles = {
  login: "Sign in",
  signup: "Create an account",
  verify: "Verify your email",
  forgot: "Reset your password",
  reset: "Choose a new password",
  temporary: "Replace your temporary password",
};

export type Screen = keyof typeof titles;
/** ID token payload of the signed-in user. */
export type Claims = Record<string, unknown>;

export async function sessionClaims(forceRefresh = false): Promise<Claims | undefined> {
  const session = await fetchAuthSession({ forceRefresh });
  return session.tokens?.idToken?.payload;
}

export const errors: Record<string, string> = {
  CodeMismatchException: "That code did not match. Check your email and try again.",
  ExpiredCodeException: "That code expired. Request a new code and try again.",
  InvalidPasswordException: `Use at least ${minimumPasswordLength} characters.`,
  LimitExceededException: "Too many requests. Try again in a few minutes.",
  TooManyRequestsException: "Too many requests. Try again in a few minutes.",
  NotAuthorizedException: "We couldn’t verify those details. Check them and try again.",
  UsernameExistsException: "This email already has an account. Try signing in or resetting your password.",
};
