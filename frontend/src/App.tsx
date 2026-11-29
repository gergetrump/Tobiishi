import { Amplify } from "aws-amplify";
import {
  autoSignIn, confirmResetPassword, confirmSignIn, confirmSignUp, fetchAuthSession, resendSignUpCode,
  resetPassword, signIn, signOut, signUp,
} from "aws-amplify/auth";
import { cognitoUserPoolsTokenProvider } from "aws-amplify/auth/cognito";
import { defaultStorage } from "aws-amplify/utils";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import AccountDetails from "./AccountDetails";
import placeholder from "./assets/default-avatar.png";
import Profile from "./Profile";
import Groups from "./features/groups/Groups";

const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID;
const userPoolClientId = import.meta.env.VITE_COGNITO_CLIENT_ID;
const configured = Boolean(userPoolId && userPoolClientId);
const minimumPasswordLength = 8;

if (configured) {
  Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId } } });
  cognitoUserPoolsTokenProvider.setKeyValueStorage(defaultStorage);
}

const titles = {
  login: "Sign in",
  signup: "Create an account",
  verify: "Verify your email",
  forgot: "Reset your password",
  reset: "Choose a new password",
  temporary: "Replace your temporary password",
};

type Screen = keyof typeof titles;
type Claims = Record<string, unknown>;

async function sessionClaims(forceRefresh = false): Promise<Claims | undefined> {
  const session = await fetchAuthSession({ forceRefresh });
  return session.tokens?.idToken?.payload;
}

const errors: Record<string, string> = {
  CodeMismatchException: "That code did not match. Check your email and try again.",
  ExpiredCodeException: "That code expired. Request a new code and try again.",
  InvalidPasswordException: `Use at least ${minimumPasswordLength} characters.`,
  LimitExceededException: "Too many requests. Try again in a few minutes.",
  TooManyRequestsException: "Too many requests. Try again in a few minutes.",
  NotAuthorizedException: "We couldn’t verify those details. Check them and try again.",
  UsernameExistsException: "This email already has an account. Try signing in or resetting your password.",
};

function StudyPreview() {
  return (
    <aside className="study-preview" aria-labelledby="study-preview-title">
      <div className="preview-heading">
        <p className="section-label">Example course</p>
        <h2 id="study-preview-title">Algorithms &amp; data structures</h2>
      </div>
      <ol className="preview-path" aria-label="Sample course levels">
        <li><span className="level-ring complete" aria-hidden="true" /><span>Growth rates</span><small>Lecture</small></li>
        <li><span className="level-ring current" aria-hidden="true" /><span>Binary search</span><small>Lecture</small></li>
        <li><span className="level-ring" aria-hidden="true" /><span>Practice set</span><small>Exercise</small></li>
      </ol>
      <a className="preview-link" href="/prototype.html">Explore the sample map <span aria-hidden="true">↗</span></a>
    </aside>
  );
}

function Workspace({ subject, claims, inviteToken, clearInvite, busy, onSignOut }: {
  subject: string;
  claims: Claims;
  inviteToken: string;
  clearInvite: () => void;
  busy: boolean;
  onSignOut: () => void;
}) {
  const [profileComplete, setProfileComplete] = useState<boolean>();
  const [picture, setPicture] = useState("");
  const hasInvite = Boolean(inviteToken) || new URLSearchParams(location.search).has("invite");
  const [view, setView] = useState<"map" | "profile" | "groups" | "create" | "join">(hasInvite ? "join" : "map");
  const menu = useRef<HTMLDetailsElement>(null);
  const createNav = useRef<HTMLButtonElement>(null);
  const panelTrigger = useRef<HTMLElement>(null);
  const visibleView = profileComplete ? view : "profile";

  useEffect(() => {
    if (hasInvite) setView("join");
  }, [hasInvite]);

  function navigate(next: typeof view) {
    if (view === "map" && next !== "map" && document.activeElement instanceof HTMLElement) {
      panelTrigger.current = menu.current?.open
        ? menu.current.querySelector("summary")
        : document.activeElement;
    }
    if (menu.current) menu.current.open = false;
    setView(next);
    if (next === "create" || next === "join") {
      requestAnimationFrame(() => document.getElementById(`group-${next}-input`)?.focus());
    }
  }

  const closePanel = useCallback(() => {
    if (menu.current) menu.current.open = false;
    setView("map");
    requestAnimationFrame(() => {
      const trigger = panelTrigger.current;
      if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus();
      else createNav.current?.focus();
      panelTrigger.current = null;
    });
  }, []);

  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (menu.current?.open) {
        event.preventDefault();
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      } else if (profileComplete && visibleView !== "map") {
        event.preventDefault();
        closePanel();
      }
    }
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [closePanel, profileComplete, visibleView]);

  return (
    <>
      <header className="brand workspace-header">
        <span className="wordmark"><span className="brand-mark" aria-hidden="true" />Tobiishi</span>
        {profileComplete && (
          <nav className="workspace-nav" aria-label="Workspace">
            <button ref={createNav} type="button" aria-pressed={visibleView === "create"} onClick={() => navigate("create")}>Create study group</button>
            <button type="button" aria-pressed={visibleView === "join"} onClick={() => navigate("join")}>Join study group</button>
          </nav>
        )}
        <details ref={menu} className="profile-menu">
          <summary aria-label="Account menu">
            <img src={picture.startsWith("data:image/jpeg;base64,") ? picture : placeholder} alt="" width="36" height="36" />
            <span aria-hidden="true">⌄</span>
          </summary>
          <div className="profile-menu-panel">
            <button type="button" onClick={() => {
              navigate("profile");
              requestAnimationFrame(() => document.getElementById("landing-title")?.focus());
            }}>Your profile</button>
            <button type="button" disabled={busy} onClick={onSignOut}>Sign out</button>
          </div>
        </details>
      </header>
      <div className="map-layout">
        <div className="workspace-overlay" hidden={visibleView !== "profile"}>
          <div className="workspace-panel" role="region" aria-label="Your profile">
            {profileComplete && <div className="panel-controls">
              <button type="button" onClick={closePanel}>Back to map</button>
            </div>}
            <AccountDetails claims={claims} />
            <Profile onLoad={(complete, photo) => {
              setProfileComplete(complete);
              setPicture(photo);
            }} hasInvite={hasInvite} />
          </div>
        </div>
        {profileComplete && (
          <Groups subject={subject} inviteToken={inviteToken} clearInvite={clearInvite}
            mapActive={visibleView === "map"}
            panel={visibleView === "map" || visibleView === "profile" ? undefined : visibleView}
            openGroups={navigate} closeGroups={closePanel} />
        )}
      </div>
    </>
  );
}

export default function App() {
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
    sessionClaims()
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
        const profile = await sessionClaims(true);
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
    const profile = await sessionClaims();
    if (!profile) {
      setError("We couldn’t load your signed-in account. Please sign in again.");
      await signOut();
      return;
    }
    setClaims(profile);
  }

  async function finishSignup(step: string) {
    const password = verificationPassword.current;
    verificationPassword.current = "";
    try {
      const result = step === "COMPLETE_AUTO_SIGN_IN"
        ? await autoSignIn()
        : password
          ? await signIn({ username: email.trim(), password, options: { authFlowType: "USER_SRP_AUTH" } })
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
          const result = await signUp({
            username, password,
            options: { userAttributes: { email: username }, autoSignIn: { authFlowType: "USER_SRP_AUTH" } },
          });
          if (result.isSignUpComplete || result.nextStep.signUpStep === "COMPLETE_AUTO_SIGN_IN") {
            await finishSignup(result.nextStep.signUpStep);
          }
          else go("verify", "Enter the verification code sent to your email.");
          break;
        }
        case "verify": {
          const result = await confirmSignUp({ username, confirmationCode });
          await finishSignup(result.nextStep.signUpStep);
          break;
        }
        case "forgot": {
          try {
            const result = await resetPassword({ username });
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
          await confirmResetPassword({ username, confirmationCode, newPassword: password });
          go("login", "Password updated. You can sign in.");
          break;
        case "temporary": {
          const result = await confirmSignIn({ challengeResponse: password });
          if (result.isSignedIn) await loadAccount();
          else setError("This account requires an additional sign-in step.");
          break;
        }
        case "login": {
          const result = await signIn({ username, password, options: { authFlowType: "USER_SRP_AUTH" } });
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
  const needsCode = screen === "verify" || screen === "reset";
  const newPassword = screen === "signup" || screen === "reset" || screen === "temporary";
  const needsPassword = screen === "login" || newPassword;

  if (claims && typeof claims.sub === "string") {
    return (
      <main className="landing">
        <Workspace key={claims.sub} subject={claims.sub} claims={claims} inviteToken={inviteToken}
          clearInvite={() => setInviteToken("")} busy={busy} onSignOut={() => void run(async () => {
            await signOut();
            setClaims(undefined);
            go("login", "You’re signed out.");
          })} />
        {error && <p className="workspace-feedback feedback" role="alert">{error}</p>}
      </main>
    );
  }

  return (
    <main className="landing">
      <header className="brand">
        <a href="/" className="wordmark"><span className="brand-mark" aria-hidden="true" />Tobiishi</a>

      </header>
      <div className={restoring ? "landing-layout" : "landing-layout welcome-layout"}>
        <section className="landing-content" aria-labelledby="landing-title">
          {restoring ? (
            <>
              <h1 id="landing-title">Tobiishi</h1>
              <p role="status">Restoring your session…</p>
            </>
          ) : (
            <>
              <h1 id="landing-title">{titles[screen]}</h1>
              {!hasInvite && screen === "login" && <p className="auth-intro">Pick up where you left off with your study group.</p>}
              {hasInvite && screen === "login" && (
                <p>Sign in or create an account to join the study group you were invited to.</p>
              )}
              {configured ? (
                <>
                  <form key={screen} className="auth-form" onSubmit={submit}>
                    <label>
                      Email address
                      <input type="email" name="email" autoComplete="username" required
                        value={email} onChange={(event) => setEmail(event.target.value)}
                        readOnly={needsCode || screen === "temporary"} disabled={busy} />
                    </label>
                    {needsCode && (
                      <label>
                        Email code
                        <input name="code" inputMode="numeric" autoComplete="one-time-code" required disabled={busy} />
                      </label>
                    )}
                    {needsPassword && (
                      <label>
                        {newPassword ? "New password" : "Password"}
                        <input type="password" name="password" required disabled={busy}
                          autoComplete={newPassword ? "new-password" : "current-password"}
                          minLength={newPassword ? minimumPasswordLength : undefined}
                          aria-describedby={newPassword ? "password-help" : undefined} />
                      </label>
                    )}
                    {newPassword && <small id="password-help">Use at least {minimumPasswordLength} characters.</small>}
                    <button type="submit" disabled={busy}>
                      {screen === "verify" ? "Verify email" : screen === "forgot" ? "Send reset code" : newPassword && screen !== "signup" ? "Save new password" : titles[screen]}
                    </button>
                  </form>
                  <div className="auth-actions">
                    {screen === "login" ? (
                      <>
                        <button type="button" disabled={busy} onClick={() => go("signup")}>Create an account</button>
                        <button type="button" disabled={busy} onClick={() => go("forgot")}>Forgot password?</button>
                      </>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => go("login")}>Back to sign in</button>
                    )}
                    {screen === "verify" && (
                      <button type="button" disabled={busy} onClick={() => run(async () => {
                        await resendSignUpCode({ username: email.trim() });
                        setNotice("A new verification code was sent.");
                      })}>Resend verification code</button>
                    )}
                    {screen === "reset" && (
                      <button type="button" disabled={busy} onClick={() => go("forgot")}>Request a new reset code</button>
                    )}
                  </div>
                </>
              ) : <p role="status">Account configuration is unavailable.</p>}
            </>
          )}
          {error && <p className="feedback" role="alert">{error}</p>}
          {notice && <p className="feedback" role="status">{notice}</p>}
          {busy && <p className="feedback" role="status">Working…</p>}
        </section>
        {!restoring && <StudyPreview />}
      </div>
    </main>
  );
}
