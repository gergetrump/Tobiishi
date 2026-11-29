/* Owner-only controls of one study group: open it to everyone in Discover, or delete it.
 * Renders nothing for a non-owner. Shared by the group configuration screen and Settings > Study groups. */
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { isOwnerControlsUnavailable, type MapApi, type StudyGroup } from "../../map/api";
import "./ownerControls.css";

export interface OwnerControlsProps {
  api: MapApi;
  groupId: string;
  /** The group when the caller already has it (Settings lists them); otherwise it is read with `api.listGroups()`. */
  group?: StudyGroup;
  /** The group is gone: the caller shows the map again. The map has already been reloaded. */
  onDeleted(groupId: string): void;
  /** Open state changed. */
  onOpenChanged?(groupId: string, open: boolean): void;
}

function messageOf(failure: unknown, fallback: string): string {
  if (isOwnerControlsUnavailable(failure)) return "Not available on this server yet.";
  return failure instanceof Error && failure.message ? failure.message : fallback;
}

export default function OwnerControls({ api, groupId, group: given, onDeleted, onOpenChanged }: OwnerControlsProps) {
  const [group, setGroup] = useState<StudyGroup | undefined>(given);
  const [owner, setOwner] = useState(given !== undefined);
  const [busy, setBusy] = useState<"open" | "delete">();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [openError, setOpenError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const ids = useId();
  const typedRef = useRef<HTMLInputElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    if (given) return;
    let live = true;
    Promise.all([api.currentUserId(), api.listGroups()]).then(([me, groups]) => {
      const found = groups.find(item => item.id === groupId);
      if (!live) return;
      setGroup(found);
      setOwner(found !== undefined && found.ownerId === me);
    }).catch(() => { if (live) setOwner(false); });
    return () => { live = false; };
  }, [api, groupId, given]);

  useEffect(() => { if (confirming) typedRef.current?.focus(); }, [confirming]);

  if (!owner || !group) return null;
  const open = group.openJoin;
  const matches = typed.trim() === group.name.trim();

  async function toggle() {
    if (busy || !group) return;
    const next = !group.openJoin;
    setBusy("open");
    setOpenError("");
    try {
      await api.setGroupOpen(group.id, next);
      if (!alive.current) return;
      setGroup({ ...group, openJoin: next });
      onOpenChanged?.(group.id, next);
    } catch (failure) {
      if (alive.current) setOpenError(messageOf(failure, "Could not change this setting. Please try again."));
    } finally {
      if (alive.current) setBusy(undefined);
    }
  }

  function cancel() {
    setConfirming(false);
    setTyped("");
    setDeleteError("");
    requestAnimationFrame(() => deleteButton.current?.focus());
  }

  async function remove(event: FormEvent) {
    event.preventDefault();
    if (busy || !group || !matches) return;
    setBusy("delete");
    setDeleteError("");
    try {
      await api.deleteGroup(group.id);
      onDeleted(group.id);
    } catch (failure) {
      if (alive.current) setDeleteError(messageOf(failure, "Could not delete this study group. Please try again."));
    } finally {
      if (alive.current) setBusy(undefined);
    }
  }

  return (
    <div className="owner-controls">
      <div className="owner-open">
        <button type="button" role="switch" aria-checked={open} aria-labelledby={`${ids}-label`} aria-describedby={`${ids}-help`}
          className="owner-switch" disabled={busy !== undefined} onClick={() => void toggle()}>
          <span className="owner-switch-knob" aria-hidden="true" />
        </button>
        <div>
          <p id={`${ids}-label`} className="owner-label">Open to everyone <span className="owner-state">{busy === "open" ? "Saving…" : open ? "On" : "Off"}</span></p>
          <p id={`${ids}-help`} className="owner-help">
            Anyone signed in can find and join this group; they will see member names and avatars.
            You can close it again; existing members stay.
          </p>
          {openError && <p role="alert" className="owner-error">{openError}</p>}
        </div>
      </div>

      <div className="owner-danger">
        <h4>Delete this group</h4>
        {!confirming ? (
          <>
            <p className="owner-help">Permanently removes the group for all of its members.</p>
            <button ref={deleteButton} type="button" className="owner-danger-button" disabled={busy !== undefined}
              onClick={() => { setDeleteError(""); setConfirming(true); }}>Delete this group…</button>
          </>
        ) : (
          <form onSubmit={event => void remove(event)} onKeyDown={event => { if (event.key === "Escape" && !busy) { event.stopPropagation(); cancel(); } }}>
            <p className="owner-help">
              This deletes <strong className="owner-name">{group.name}</strong> for everyone: its topics, all progress, notes and
              members' access. Uploaded files become inaccessible. This cannot be undone.
            </p>
            <label>Type the group name to confirm
              <input ref={typedRef} value={typed} autoComplete="off" spellCheck={false} disabled={busy !== undefined}
                onChange={event => setTyped(event.target.value)} />
            </label>
            <div className="owner-actions">
              <button type="button" className="secondary" disabled={busy !== undefined} onClick={cancel}>Cancel</button>
              <button className="owner-danger-button" disabled={!matches || busy !== undefined}>
                {busy === "delete" ? "Deleting…" : "Delete group"}
              </button>
            </div>
          </form>
        )}
        {deleteError && <p role="alert" className="owner-error">{deleteError}</p>}
      </div>
    </div>
  );
}
