/* The page behind the settings cog: links to the existing account and study-group screens, and sign-out.
 * Escape or "Back to map" closes it (handled by the shell, which restores focus). */
import { useEffect, useState } from "react";
import type { Claims } from "../../auth/amplify";
import type { MapApi } from "../../map/api";
import type { MapIsland } from "../../map/contract";
import MaterialPicker from "../slots/MaterialPicker";

export type SettingsTarget = "profile" | "groups" | "create" | "join";

export interface SettingsViewProps {
  claims: Claims;
  /** When given, the page offers a "Course materials" section (file picker without drag and drop). */
  api?: MapApi;
  /** True while an auth request runs; disables sign-out. */
  busy: boolean;
  onOpen(target: SettingsTarget): void;
  onClose(): void;
  onSignOut(): void;
}

export default function SettingsView({ claims, api, busy, onOpen, onClose, onSignOut }: SettingsViewProps) {
  const [islands, setIslands] = useState<MapIsland[]>([]);
  useEffect(() => {
    if (!api) return;
    let live = true;
    api.loadMap().then(input => { if (live) setIslands(input.islands); }).catch(() => { /* the section simply stays empty */ });
    return () => { live = false; };
  }, [api]);
  const identity = typeof claims.email === "string" ? claims.email : String(claims.sub ?? "");
  return (
    <div className="workspace-overlay">
      <div className="workspace-panel shell-settings" role="region" aria-labelledby="settings-title">
        <div className="panel-controls">
          <button type="button" onClick={onClose}>Back to map</button>
        </div>
        <h1 id="settings-title" tabIndex={-1}>Settings</h1>

        <section aria-labelledby="settings-profile">
          <h2 id="settings-profile">Profile</h2>
          <p>Your name and picture, as other group members see them.</p>
          <div className="auth-actions">
            <button type="button" onClick={() => onOpen("profile")}>Your profile</button>
          </div>
        </section>

        <section aria-labelledby="settings-account">
          <h2 id="settings-account">Account</h2>
          <p>Signed in as</p>
          <p className="settings-identity">{identity}</p>
        </section>

        <section aria-labelledby="settings-groups">
          <h2 id="settings-groups">Study groups</h2>
          <p>Each study group is one course and one island. Manage members, materials and invite links, or add a group.</p>
          <div className="auth-actions">
            <button type="button" onClick={() => onOpen("groups")}>Manage study groups</button>
            <button type="button" onClick={() => onOpen("create")}>Create study group</button>
            <button type="button" onClick={() => onOpen("join")}>Join study group</button>
          </div>
        </section>

        {api && islands.length > 0 && (
          <section aria-labelledby="settings-materials">
            <h2 id="settings-materials">Course materials</h2>
            <p>You can also drag a PDF straight onto an island on the map.</p>
            <MaterialPicker api={api} islands={islands} />
          </section>
        )}

        <section aria-labelledby="settings-session">
          <h2 id="settings-session">Sign out</h2>
          <div className="auth-actions">
            <button type="button" className="settings-signout" disabled={busy} onClick={onSignOut}>Sign out</button>
          </div>
        </section>
      </div>
    </div>
  );
}
