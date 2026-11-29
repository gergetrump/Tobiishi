/* Sign-in, sign-up, verification and password screens (Cognito via Amplify). Owns the session; once signed in it
 * renders `renderSignedIn` with the claims and the session controls. */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { errors, type Claims, type Screen } from "./amplify";
import { authAvailable, getAuthClient } from "./authClient";
import { HeroAuth } from "./HeroAuth";

/** What the signed-in app receives from the auth flow. */
export interface SignedInSession {
  subject: string;
  claims: Claims;
  /** Invite token from the `#invite=` hash, kept while the user signs in. */
  inviteToken: string;
  clearInvite: () => void;
  /** True while an auth request (e.g. sign-out) runs. */
  busy: boolean;
  onSignOut: () => void;
}

export default function AuthFlow({ renderSignedIn }: { renderSignedIn: (session: SignedInSession) => ReactNode }) {
  const auth = getAuthClient();
  const configured = authAvailable();
  const verificationPassword = useRef("");
  const [screen, setScreen] = useState<Screen>("login");
  const [email, setEmail] = useState("");
  const [claims, setClaims] = useState<Claims>();
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(configured);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!configured) return;
    let active = true;
    auth.sessionClaims()
      .then(profile => { if (active) setClaims(profile); })
      .catch(() => { if (active) setError("Couldn’t restore the session. You can try reloading or sign in again."); })
      .finally(() => { if (active) setRestoring(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const expiry = claims?.exp;
    if (typeof expiry !== "number") return;
    let active = true;
    let timer: number;

    async function refresh() {
      try {
        const profile = await auth.sessionClaims(true);
        if (!active) return;
        setClaims(profile);
        if (!profile) {
          setScreen("login");
          setNotice("Your session expired. Sign in again.");
        }
      } catch (failure) {
        if (!active) return;
        if (failure instanceof Error && failure.name === "NotAuthorizedException") {
          setClaims(undefined);
          setScreen("login");
          setNotice("Your session expired. Sign in again.");
        } else {
          timer = window.setTimeout(refresh, 30_000);
        }
      }
    }

    timer = window.setTimeout(refresh, Math.max(0, expiry * 1000 - Date.now()));
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [claims]);

  function go(next: Screen, message = "") {
    if (next !== "verify") verificationPassword.current = "";
    setError("");
    setNotice(message);
    setScreen(next);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (failure) {
      const name = failure instanceof Error ? failure.name : "";
      setError(Object.hasOwn(errors, name) ? errors[name] : "We couldn’t complete that request. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function loadAccount() {
    const profile = await auth.sessionClaims();
    if (!profile) {
      setError("We couldn’t load your signed-in account. Please sign in again.");
      await auth.signOut();
      return;
    }
    setClaims(profile);
  }

  async function finishSignup(step: string) {
    const password = verificationPassword.current;
    verificationPassword.current = "";
    try {
      const result = step === "COMPLETE_AUTO_SIGN_IN"
        ? await auth.autoSignIn()
        : password
          ? await auth.signIn({ username: email.trim(), password })
          : undefined;
      if (result?.isSignedIn) {
        await loadAccount();
        return;
      }
    } catch {
      // Account verification has already succeeded. Keep the invite available on sign-in.
    }
    go("login", "Email verified. Sign in to continue.");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const username = email.trim();
    const password = String(data.get("password") ?? "");
    const confirmationCode = String(data.get("code") ?? "").trim();

    await run(async () => {
      switch (screen) {
        case "signup": {
          const result = await auth.signUp({ username, password });
          if (result.isSignUpComplete || result.nextStep.signUpStep === "COMPLETE_AUTO_SIGN_IN") {
            await finishSignup(result.nextStep.signUpStep);
          }
          else go("verify", "Enter the verification code sent to your email.");
          break;
        }
        case "verify": {
          const result = await auth.confirmSignUp({ username, confirmationCode });
          await finishSignup(result.nextStep.signUpStep);
          break;
        }
        case "forgot": {
          try {
            const result = await auth.resetPassword({ username });
            if (result.isPasswordReset) {
              go("login", "You can sign in with your password.");
              break;
            }
          } catch (failure) {
            if (!(failure instanceof Error) || failure.name !== "UserNotFoundException") throw failure;
          }
          go("reset", "If the account can be reset, you’ll receive a code by email.");
          break;
        }
        case "reset":
          await auth.confirmResetPassword({ username, confirmationCode, newPassword: password });
          go("login", "Password updated. You can sign in.");
          break;
        case "temporary": {
          const result = await auth.confirmSignIn({ challengeResponse: password });
          if (result.isSignedIn) await loadAccount();
          else setError("This account requires an additional sign-in step.");
          break;
        }
        case "login": {
          const result = await auth.signIn({ username, password });
          if (result.isSignedIn) await loadAccount();
          else if (result.nextStep.signInStep === "CONFIRM_SIGN_UP") {
            verificationPassword.current = password;
            go("verify", "Verify your email before signing in. You can request a new code.");
          }
          else if (result.nextStep.signInStep === "RESET_PASSWORD") go("forgot", "Reset your password before signing in.");
          else if (result.nextStep.signInStep === "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED") go("temporary");
          else setError("This account requires an additional sign-in step.");
          break;
        }
      }
    });
  }

  const readInviteToken = () => new URLSearchParams(location.hash.slice(1)).get("invite") ?? "";
  const [inviteToken, setInviteToken] = useState(readInviteToken);
  useEffect(() => {
    const update = () => setInviteToken(readInviteToken());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const hasInvite = Boolean(inviteToken) || new URLSearchParams(location.search).has("invite");
  if (claims && typeof claims.sub === "string") {
    return (
      <main className="landing">
        {renderSignedIn({
          subject: claims.sub, claims, inviteToken,
          clearInvite: () => setInviteToken(""), busy, onSignOut: () => void run(async () => {
            await auth.signOut();
            setClaims(undefined);
            go("login", "You’re signed out.");
          }),
        })}
        {error && <p className="workspace-feedback feedback" role="alert">{error}</p>}
      </main>
    );
  }

  if (restoring || !configured) {
    return (
      <main className="landing">
        <header className="brand">
          <a href="/" className="wordmark"><span className="brand-mark" aria-hidden="true" />Tobiishi</a>
        </header>
        <div className="landing-layout">
          <section className="landing-content" aria-labelledby="landing-title">
            <h1 id="landing-title">Tobiishi</h1>
            <p role="status">{restoring ? "Restoring your session…" : "Account configuration is unavailable."}</p>
            {error && <p className="feedback" role="alert">{error}</p>}
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="landing">
      <HeroAuth screen={screen} email={email} setEmail={setEmail} busy={busy} error={error} notice={notice}
        hasInvite={hasInvite} onSubmit={submit} go={go}
        onResend={() => run(async () => {
          await auth.resendSignUpCode({ username: email.trim() });
          setNotice("A new verification code was sent.");
        })} />
    </main>
  );
}
