/* The page behind the settings cog: links to the existing account and study-group screens, and sign-out.
 * Escape or "Back to map" closes it (handled by the shell, which restores focus). */
import type { Claims } from "../../auth/amplify";

export type SettingsTarget = "profile" | "groups" | "create" | "join";

export interface SettingsViewProps {
  claims: Claims;
  /** True while an auth request runs; disables sign-out. */
  busy: boolean;
  onOpen(target: SettingsTarget): void;
  onClose(): void;
  onSignOut(): void;
}

export default function SettingsView({ claims, busy, onOpen, onClose, onSignOut }: SettingsViewProps) {
  const identity = typeof claims.email === "string" ? claims.email : String(claims.sub ?? "");
  return (
    <div className="workspace-overlay">
      <div className="workspace-panel shell-settings" role="region" aria-labelledby="settings-title">
        <div className="panel-controls">
          <button type="button" onClick={onClose}>Back to map</button>
        </div>
        <h1 id="settings-title" tabIndex={-1}>Settings</h1>

        <section aria-labelledby="settings-account">
          <h2 id="settings-account">Account</h2>
          <p>{identity}</p>
          <div className="auth-actions">
            <button type="button" onClick={() => onOpen("profile")}>Your profile</button>
          </div>
        </section>

        <section aria-labelledby="settings-groups">
          <h2 id="settings-groups">Study groups</h2>
          <p>Members, file storage, topics and invite links of each group.</p>
          <div className="auth-actions">
            <button type="button" onClick={() => onOpen("groups")}>Manage study groups</button>
            <button type="button" onClick={() => onOpen("create")}>Create study group</button>
            <button type="button" onClick={() => onOpen("join")}>Join study group</button>
          </div>
        </section>

        <section aria-labelledby="settings-session">
          <h2 id="settings-session">Session</h2>
          <div className="auth-actions">
            <button type="button" disabled={busy} onClick={onSignOut}>Sign out</button>
          </div>
        </section>
      </div>
    </div>
  );
}
