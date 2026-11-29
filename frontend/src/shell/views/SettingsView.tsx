/* The page behind the settings cog: links to the existing account and study-group screens, and sign-out.
 * Escape or "Back to map" closes it (handled by the shell, which restores focus). */
import type { Claims } from "../../auth/amplify";
import type { MapApi } from "../../map/api";
import type { MapIsland } from "../../map/contract";
import { useEffect, useState } from "react";
import MaterialPicker from "../slots/MaterialPicker";
import OwnerControls from "../../features/groups/OwnerControls";
import type { StudyGroup } from "../../map/api";

export type SettingsTarget = "profile" | "groups" | "create" | "join" | "discover";

export interface SettingsViewProps {
  claims: Claims;
  /** When given, the page offers a "Course materials" section (file picker without drag and drop). */
  api?: MapApi;
  /** The islands the map already shows (the shell passes them; Settings does not load the map itself). */
  islands?: MapIsland[];
  /** True while an auth request runs; disables sign-out. */
  busy: boolean;
  onOpen(target: SettingsTarget): void;
  onClose(): void;
  /** The owner deleted a group from Settings; the shell shows the map again. */
  onGroupDeleted?(groupId: string): void;
  onSignOut(): void;
}

export default function SettingsView({ claims, api, islands = [], busy, onOpen, onClose, onGroupDeleted, onSignOut }: SettingsViewProps) {
  const [owned, setOwned] = useState<StudyGroup[]>([]);
  const [ownedState, setOwnedState] = useState<"loading" | "ready" | "failed">("loading");
  const [reload, setReload] = useState(0);
  // The list is read again when the map's groups change (a group that loaded late, a created or deleted group), and
  // a failed read is retried once and then offered as "Try again": it must never look like "you own nothing".
  const islandKey = islands.map(island => island.id).join("|");
  useEffect(() => {
    if (!api) return;
    let live = true;
    let timer: number | undefined;
    const read = (retry: boolean) => {
      Promise.all([api.currentUserId(), api.listGroups()])
        .then(([me, groups]) => {
          if (!live) return;
          setOwned(groups.filter(group => group.ownerId.trim() === me.trim()));
          setOwnedState("ready");
        })
        .catch(() => {
          if (!live) return;
          if (retry) timer = window.setTimeout(() => read(false), 1200);
          else setOwnedState("failed");
        });
    };
    setOwnedState(state => state === "ready" ? state : "loading");
    read(true);
    return () => { live = false; window.clearTimeout(timer); };
  }, [api, islandKey, reload]);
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
            <button type="button" onClick={() => onOpen("discover")}>Discover study groups</button>
            <button type="button" onClick={() => onOpen("join")}>Join with an invitation</button>
          </div>
          {api && ownedState === "failed" && (
            <div className="settings-owned">
              <p role="alert">Your own groups could not be loaded.</p>
              <button type="button" onClick={() => { setOwnedState("loading"); setReload(count => count + 1); }}>Try again</button>
            </div>
          )}
          {api && ownedState === "loading" && <p role="status" className="settings-owned">Loading the groups you own…</p>}
          {api && ownedState === "ready" && owned.length > 0 && (
            <div className="settings-owned">
              <h3>Groups you own</h3>
              {owned.map(group => (
                <details key={group.id} className="settings-owned-group">
                  <summary>{group.name}</summary>
                  <OwnerControls api={api} groupId={group.id} group={group} onDeleted={id => onGroupDeleted?.(id)} />
                </details>
              ))}
            </div>
          )}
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
