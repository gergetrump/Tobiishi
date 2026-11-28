import { useEffect, useState } from "react";
import type { User } from "oidc-client-ts";
import { auth, signOut } from "./auth";
import "./landing.css";

let callback: Promise<User> | undefined;

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!auth) return;

    const clearUser = () => setUser(null);
    const unsubscribe = auth.events.addAccessTokenExpired(clearUser);
    const params = new URLSearchParams(window.location.search);
    const result = params.has("code") || params.has("error")
      ? (callback ??= auth.signinRedirectCallback().finally(() => {
          window.history.replaceState(null, "", "/");
        }))
      : auth.getUser();

    result.then((session) => setUser(session?.expired ? null : session))
      .catch(() => setError("Sign-in did not complete. Please try again."))
      .finally(() => setBusy(false));

    return unsubscribe;
  }, []);

  function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    action().catch(() => {
      setError("Could not reach sign-in. Please try again.");
      setBusy(false);
    });
  }

  const groupClaim = user?.profile["cognito:groups"];
  const groups = Array.isArray(groupClaim)
    ? groupClaim.filter((group): group is string => typeof group === "string")
    : [];

  return (
    <main className="landing">
      <header className="brand">Tobiishi</header>
      {user ? (
        <section className="landing-content" aria-labelledby="landing-title">
          <h1 id="landing-title">Your study space</h1>
          <p>Signed in as <strong>{user.profile.email ?? user.profile.sub}</strong>.</p>
          <dl className="account-details">
            <div>
              <dt>Email verification</dt>
              <dd>{user.profile.email_verified === true ? "Verified" : "Unverified"}</dd>
            </div>
            <div>
              <dt>Cognito groups</dt>
              <dd>{groups.length ? (
                <ul>{groups.map((group) => <li key={group}>{group}</li>)}</ul>
              ) : "No groups assigned"}</dd>
            </div>
          </dl>
          <button disabled={busy} onClick={() => run(signOut)}>Sign out</button>
        </section>
      ) : (
        <section className="landing-content" aria-labelledby="landing-title">
          <h1 id="landing-title">Study together.</h1>
          <p>A shared space for your courses and study groups.</p>
          {auth ? (
            <>
              <button disabled={busy} onClick={() => run(() => auth.signinRedirect())}>
                Continue to sign in
              </button>
              <p className="signup-help">New here? Choose <strong>Sign up</strong> on the next screen, then verify your email.</p>
            </>
          ) : (
            <p role="status">Set the Cognito values in the frontend environment to enable sign-in.</p>
          )}
        </section>
      )}
      {error && <p className="feedback" role="alert">{error}</p>}
      {auth && busy && <p className="feedback" role="status">Loading sign-in…</p>}
    </main>
  );
}
