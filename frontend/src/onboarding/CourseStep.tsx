/* Step 3: create a study group (a course) or join one with an invitation; then upload the queued PDFs. */
import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from "react";
import type { MapApi, StudyGroup } from "../map";
import { joinWithInvitation, pendingInvite } from "./invite";
import { startUploadQueue, type QueuedUpload, type UploadQueue } from "./uploadQueue";

export const maxCourseNameLength = 120;
type Mode = "create" | "join";

export function CourseStep({ api, files, onGroupReady, escapeRef, onBack, onSkip, onFinish }: {
  api: MapApi;
  files: File[];
  /** The group exists and the upload list is shown (the card heading takes focus). */
  onGroupReady(): void;
  /** Set to the Escape action: Back, unless busy or already past the choice. */
  escapeRef: MutableRefObject<() => void>;
  onBack(): void;
  /** Leave without a group; the map offers create and join. */
  onSkip(): void;
  /** `joined`: the group came from the invitation in the address bar. */
  onFinish(group: StudyGroup, usedInvite: boolean): void;
}) {
  const invite = useRef(pendingInvite()).current;
  const [mode, setMode] = useState<Mode>(invite ? "join" : "create");
  const [name, setName] = useState("");
  const [link, setLink] = useState(invite?.value ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [group, setGroup] = useState<StudyGroup>();
  const [uploads, setUploads] = useState<QueuedUpload[]>([]);
  const queue = useRef<UploadQueue | undefined>(undefined);
  const submitting = useRef(false);
  const alive = useRef(true);
  const usedInvite = useRef(false);
  useEffect(() => () => { alive.current = false; }, []);
  escapeRef.current = () => { if (!busy && !group) onBack(); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    setError("");
    const title = name.trim();
    if (mode === "create" && !title) { setError("Enter a course name."); return; }
    if (mode === "join" && !link.trim()) { setError("Enter an invitation link or code."); return; }
    submitting.current = true;
    setBusy(true);
    try {
      const created = mode === "create" ? await api.createGroup(title) : await joinWithInvitation(api, link);
      usedInvite.current = Boolean(invite);
      if (!alive.current) return;
      setGroup(created);
      if (files.length === 0) { onFinish(created, usedInvite.current); return; }
      queue.current = startUploadQueue(api, created.id, files, () => { if (alive.current) setUploads(queue.current!.items()); });
      setUploads(queue.current.items());
      onGroupReady();
    } catch (failure) {
      if (alive.current) setError((failure as Error).message || "We couldn’t complete that request. Please try again.");
    } finally {
      submitting.current = false;
      if (alive.current) setBusy(false);
    }
  }

  if (group) {
    const done = uploads.filter(item => item.status === "done").length;
    const failed = uploads.filter(item => item.status === "failed").length;
    const settled = done + failed === uploads.length;
    return (
      <div className="hero-form">
        <p className="hero-card-lead">{mode === "create" ? `Created “${group.name}”.` : `Joined “${group.name}”.`}</p>
        <p role="status">
          {settled
            ? failed ? `${done} of ${uploads.length} files uploaded; ${failed} failed. You can retry them or add them later.` : "All files are uploaded."
            : `Uploading your files: ${done} of ${uploads.length} done…`}
        </p>
        <ul className="ob-files" aria-label="Uploads">
          {uploads.map(item => (
            <li key={item.id}>
              <span className="ob-file-name">{item.file.name}</span>
              <small>
                {item.status === "failed" ? item.error : item.status === "done" ? "Uploaded" : item.status === "queued" ? "Waiting"
                  : `${item.label ?? "Uploading…"}${item.percent !== undefined ? ` ${item.percent}%` : ""}`}
              </small>
              {item.status === "failed" && (
                <button type="button" className="hero-btn link" aria-label={`Retry ${item.file.name}`}
                  onClick={() => queue.current?.retry(item.id)}>Retry</button>
              )}
            </li>
          ))}
        </ul>
        <div className="hero-actions">
          <button type="button" className="hero-btn primary" onClick={() => onFinish(group, usedInvite.current)}>
            {settled ? "Open my map" : "Open my map (uploads continue)"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className="hero-form" onSubmit={submit} noValidate>
      <p className="hero-card-lead">Your course lives on its own island. Start one, or join a group that already has one.</p>
      {invite && <p className="hero-msg notice" role="status">You arrived through an invitation link, so we filled it in below.</p>}
      <fieldset className="ob-modes" disabled={busy}>
        <legend className="ob-label">What would you like to do?</legend>
        <label className={mode === "create" ? "ob-choice on" : "ob-choice"}>
          <input type="radio" name="mode" value="create" checked={mode === "create"} onChange={() => { setMode("create"); setError(""); }} />
          Create a study group
        </label>
        <label className={mode === "join" ? "ob-choice on" : "ob-choice"}>
          <input type="radio" name="mode" value="join" checked={mode === "join"} onChange={() => { setMode("join"); setError(""); }} />
          Join with an invitation
        </label>
      </fieldset>
      {mode === "create" ? (
        <label>
          Course name
          <input value={name} maxLength={maxCourseNameLength} required aria-required="true" disabled={busy}
            placeholder="e.g. Introduction to Algorithms" onChange={event => setName(event.target.value)} />
        </label>
      ) : (
        <label>
          Invitation link or code
          <input value={link} required aria-required="true" disabled={busy} autoComplete="off" spellCheck={false}
            onChange={event => setLink(event.target.value)} />
        </label>
      )}
      <button type="submit" className="hero-btn primary" disabled={busy}>
        {busy ? "Working…" : mode === "create" ? "Create group" : "Join group"}
      </button>
      <div aria-live="polite">{error && <p className="hero-msg error" role="alert">{error}</p>}</div>
      <div className="hero-actions split">
        <button type="button" className="hero-btn link" disabled={busy} onClick={onBack}>Back</button>
        <button type="button" className="hero-btn link" disabled={busy} onClick={onSkip}>Skip for now</button>
      </div>
    </form>
  );
}
