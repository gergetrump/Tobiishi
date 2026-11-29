/* Join / Leave controls of one public group, shared by the Discover page and the map-native Discover mode.
 * Leaving asks for confirmation first because it deletes the member's progress and notes in that group. */
import { useState } from "react";
import type { MapApi } from "../../map";

export interface GroupControlsProps {
  api: MapApi;
  groupId: string;
  joined: boolean;
  /** Called after a successful join or leave. */
  onChanged(groupId: string, joined: boolean): void;
  /** Extra button for a joined group (e.g. "Show on map"). */
  extra?: React.ReactNode;
  /** Another group is joining or leaving: disable the buttons. */
  disabled?: boolean;
  onBusy?(busy: boolean): void;
}

export default function GroupControls({ api, groupId, joined, onChanged, extra, disabled, onBusy }: GroupControlsProps) {
  const [busy, setBusy] = useState<"join" | "leave">();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");

  async function run(kind: "join" | "leave") {
    setBusy(kind);
    onBusy?.(true);
    setError("");
    try {
      if (kind === "join") await api.joinPublicGroup(groupId);
      else await api.leaveGroup(groupId);
      setConfirm(false);
      onChanged(groupId, kind === "join");
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : kind === "join" ? "Could not join this study group." : "Could not leave this study group.");
    } finally {
      setBusy(undefined);
      onBusy?.(false);
    }
  }

  return (
    <div className="disc-controls">
      {!joined && (
        <button type="button" disabled={disabled || busy !== undefined} onClick={() => void run("join")}>
          {busy === "join" ? "Joining…" : "Join"}
        </button>
      )}
      {joined && !confirm && (
        <div className="disc-actions">
          <button type="button" disabled>Joined</button>
          {extra}
          <button type="button" className="secondary" disabled={disabled} onClick={() => { setError(""); setConfirm(true); }}>Leave</button>
        </div>
      )}
      {joined && confirm && (
        <div className="disc-confirm" role="group" aria-label="Confirm leaving">
          <p>Leaving removes your progress and notes in this group.</p>
          <div className="disc-actions">
            <button type="button" className="secondary" disabled={busy !== undefined} onClick={() => setConfirm(false)}>Cancel</button>
            <button type="button" className="disc-danger" disabled={busy !== undefined} onClick={() => void run("leave")}>
              {busy === "leave" ? "Leaving…" : "Leave group"}
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="disc-error">{error}</p>}
    </div>
  );
}
