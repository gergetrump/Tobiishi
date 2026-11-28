import { useEffect, useState } from "react";
import type { User } from "oidc-client-ts";
import { auth, signOut } from "./auth";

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

  return (
    <main>
      <h1>Tobiishi</h1>
      {!auth ? (
        <p>Set the Cognito values in the frontend environment to enable sign-in.</p>
      ) : (
        <>
          {error && <p role="alert">{error}</p>}
          {busy && <p role="status">Loading sign-in…</p>}
          {user ? (
            <>
              <p>Signed in as {user.profile.email ?? user.profile.sub}.</p>
              <button disabled={busy} onClick={() => run(signOut)}>Sign out</button>
            </>
          ) : (
            <button disabled={busy} onClick={() => run(() => auth.signinRedirect())}>
              Sign in or create an account
            </button>
          )}
        </>
      )}
    </main>
  );
}
