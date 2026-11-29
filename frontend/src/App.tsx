import { useEffect, useState } from "react";
import { configured } from "./auth/amplify";
import AuthFlow from "./auth/AuthFlow";
import { prepareAuthClient, wantsMockAuth } from "./auth/authClient";
import { HeroProvider } from "./hero/HeroBackdrop";
import { wantsMockMapApi } from "./map";
import AppShell from "./shell/AppShell";

/** In dev builds without Cognito settings, `?mock=1` opens the shell with a local mock user so the map runs with no backend.
 * `?mock=1&auth=1` (dev builds only) instead runs the sign-in and onboarding screens against an in-memory auth mock. */
const mockSession = import.meta.env.DEV && !configured && wantsMockMapApi() && !wantsMockAuth();
const mockClaims = { sub: "mock-user", email: "mock.user@example.com", email_verified: true };

export default function App() {
  // The dev auth mock is loaded before the first render of the sign-in screens.
  const [authReady, setAuthReady] = useState(!wantsMockAuth());
  useEffect(() => { void prepareAuthClient().then(() => setAuthReady(true)); }, []);

  if (mockSession) {
    return (
      <HeroProvider>
        <main className="landing">
          <AppShell subject={mockClaims.sub} claims={mockClaims} inviteToken="" clearInvite={() => {}} busy={false}
            onSignOut={() => location.assign("/")} />
        </main>
      </HeroProvider>
    );
  }
  if (!authReady) return null;
  // The hero provider sits above the auth flow, so the scene survives from sign-in through onboarding.
  return (
    <HeroProvider>
      <AuthFlow renderSignedIn={session => <AppShell key={session.subject} {...session} />} />
    </HeroProvider>
  );
}
