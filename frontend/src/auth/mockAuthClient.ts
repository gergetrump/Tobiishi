/* Dev-only in-memory AuthClient. Only ever imported dynamically from `prepareAuthClient` behind `import.meta.env.DEV`.
 *
 * Behaviour (documented so the flows can be clicked through):
 *   - sign-up: any new email with a password of at least 8 characters; the email code is 123456
 *   - sign-in: any email with a password of at least 8 characters (shorter passwords are rejected); a sign-up that was
 *     never verified is sent to the verification screen
 *   - forgot password: any email; the reset code is 123456, and 000000 acts as an expired code
 *   - an email starting with "temp" gets the temporary-password challenge; one containing "offline" fails every call
 *     with a network error, to test the generic error message
 *   - the session lives in sessionStorage, so a reload stays signed in; sign-up starts a fresh mock map profile */
import { minimumPasswordLength, type Claims } from "./amplify";
import type { AuthClient } from "./authClient";

const sessionKey = "tobiishi.mock-auth.v1";
const mapStateKey = "tobiishi.map-mock.v1";
export const mockCode = "123456";

const accounts = new Map<string, { password: string; confirmed: boolean }>();
let pendingTemporary = "";
let justConfirmed = "";

const fail = (name: string, message = name): never => {
  const error = new Error(message);
  error.name = name;
  throw error;
};
const latency = () => new Promise<void>(resolve => setTimeout(resolve, 250));
const key = (username: string) => username.trim().toLowerCase();

async function call<T>(username: string, action: () => T): Promise<T> {
  await latency();
  if (key(username).includes("offline")) fail("NetworkError", "Network request failed");
  return action();
}

function claimsFor(email: string): Claims {
  return { sub: `mock-${key(email)}`, email: email.trim(), email_verified: true };
}

function startSession(email: string) {
  try { sessionStorage.setItem(sessionKey, JSON.stringify({ email })); } catch { /* memory only */ }
}

export const mockAuthClient: AuthClient = {
  signIn: ({ username, password }) => call(username, () => {
    const user = key(username);
    if (password.length < minimumPasswordLength) fail("NotAuthorizedException");
    const account = accounts.get(user);
    if (account && account.password !== password) fail("NotAuthorizedException");
    if (account && !account.confirmed) return { isSignedIn: false, nextStep: { signInStep: "CONFIRM_SIGN_UP" } };
    if (user.startsWith("temp")) {
      pendingTemporary = username.trim();
      return { isSignedIn: false, nextStep: { signInStep: "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED" } };
    }
    startSession(username);
    return { isSignedIn: true, nextStep: { signInStep: "DONE" } };
  }),

  signUp: ({ username, password }) => call(username, () => {
    if (password.length < minimumPasswordLength) fail("InvalidPasswordException");
    if (accounts.get(key(username))?.confirmed) fail("UsernameExistsException");
    accounts.set(key(username), { password, confirmed: false });
    // A new account starts with an empty mock profile and no groups.
    try { localStorage.removeItem(mapStateKey); } catch { /* ignore */ }
    return { isSignUpComplete: false, nextStep: { signUpStep: "CONFIRM_SIGN_UP" } };
  }),

  confirmSignUp: ({ username, confirmationCode }) => call(username, () => {
    if (confirmationCode === "000000") fail("ExpiredCodeException");
    if (confirmationCode !== mockCode) fail("CodeMismatchException");
    const account = accounts.get(key(username));
    if (account) account.confirmed = true;
    justConfirmed = username.trim();
    return { nextStep: { signUpStep: "COMPLETE_AUTO_SIGN_IN" } };
  }),

  autoSignIn: async () => {
    await latency();
    if (!justConfirmed) return { isSignedIn: false };
    startSession(justConfirmed);
    justConfirmed = "";
    return { isSignedIn: true };
  },

  resendSignUpCode: ({ username }) => call(username, () => undefined),

  resetPassword: ({ username }) => call(username, () => ({ isPasswordReset: false })),

  confirmResetPassword: ({ username, confirmationCode, newPassword }) => call(username, () => {
    if (confirmationCode === "000000") fail("ExpiredCodeException");
    if (confirmationCode !== mockCode) fail("CodeMismatchException");
    if (newPassword.length < minimumPasswordLength) fail("InvalidPasswordException");
    accounts.set(key(username), { password: newPassword, confirmed: true });
  }),

  confirmSignIn: ({ challengeResponse }) => call(pendingTemporary, () => {
    if (challengeResponse.length < minimumPasswordLength) fail("InvalidPasswordException");
    startSession(pendingTemporary);
    return { isSignedIn: true };
  }),

  signOut: async () => {
    try { sessionStorage.removeItem(sessionKey); } catch { /* ignore */ }
  },

  sessionClaims: async () => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(sessionKey) ?? "null") as { email?: string } | null;
      return saved?.email ? claimsFor(saved.email) : undefined;
    } catch {
      return undefined;
    }
  },
};
