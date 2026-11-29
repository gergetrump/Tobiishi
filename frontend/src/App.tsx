import { configured } from "./auth/amplify";
import AuthFlow from "./auth/AuthFlow";
import { wantsMockMapApi } from "./map";
import AppShell from "./shell/AppShell";

/** Without Cognito settings, `?mock=1` opens the shell with a local mock user so the map runs with no backend. */
const mockSession = !configured && wantsMockMapApi();
const mockClaims = { sub: "mock-user", email: "mock.user@example.com", email_verified: true };

export default function App() {
  if (mockSession) {
    return (
      <main className="landing">
        <AppShell subject={mockClaims.sub} claims={mockClaims} inviteToken="" clearInvite={() => {}} busy={false}
          onSignOut={() => location.assign("/")} />
      </main>
    );
  }
  return <AuthFlow renderSignedIn={session => <AppShell key={session.subject} {...session} />} />;
}
