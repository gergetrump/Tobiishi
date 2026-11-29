/* A community-published dashboard as a full page over the map: a solid top bar (Back, title, status) above a
 * sandboxed frame. The frame gets `allow-scripts` only: no same-origin access, no top navigation, forms or popups.
 * Escape (handled by the shell) or Back returns to the map. */
import { useEffect, useRef, useState } from "react";
import { isSafeCommunityEntry, type CommunityDashboard } from "../../map";

export interface CommunityViewProps {
  dashboard: CommunityDashboard;
  onClose(): void;
}

/** How long the frame may take to finish loading before the page offers "Try again". */
const LOAD_TIMEOUT_MS = 12000;

type Phase = "loading" | "ready" | "failed";

export default function CommunityView({ dashboard, onClose }: CommunityViewProps) {
  const entryOk = isSafeCommunityEntry(dashboard.entry);
  const [phase, setPhase] = useState<Phase>(entryOk ? "loading" : "failed");
  const [attempt, setAttempt] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => { title.current?.focus(); }, []);

  // A missing page answers 404 inside the frame without any load error: ask first. The timeout covers a hung load.
  // Keyed on the strings (not the dashboard object) so a re-render with an equal dashboard never restarts the loading
  // state after the frame has already loaded, whatever way the overlay was opened.
  const { entry, srcDoc } = dashboard;
  const loadedKey = useRef("");
  const frameKey = `${attempt}|${entry}`;
  useEffect(() => {
    if (!entryOk) { setPhase("failed"); return; }
    // The frame may report `load` before this effect runs (a keyboard-opened overlay flushes effects late): stay ready.
    if (loadedKey.current === frameKey) { setPhase("ready"); return; }
    let live = true;
    setPhase("loading");
    const timer = window.setTimeout(() => { if (live && phaseRef.current === "loading") setPhase("failed"); }, LOAD_TIMEOUT_MS);
    if (srcDoc === undefined) {
      fetch(entry, { method: "HEAD", credentials: "omit" })
        .then(response => { if (live && (response.status === 404 || response.status === 410)) setPhase("failed"); })
        .catch(() => { if (live && phaseRef.current === "loading") setPhase("failed"); });
    }
    return () => { live = false; window.clearTimeout(timer); };
  }, [entry, srcDoc, entryOk, attempt, frameKey]);

  return (
    <div className="shell-page community-page" role="region" aria-label={`Community dashboard: ${dashboard.title}`}>
      <div className="shell-page-bar community-bar">
        <button type="button" onClick={onClose}>Back to map</button>
        <div className="community-heading">
          <h1 ref={title} tabIndex={-1} className="community-title">{dashboard.title}</h1>
          <p className="community-meta">
            <span>{dashboard.author || "Community upload"}</span>
            <span className="community-chip">{dashboard.status}</span>
          </p>
        </div>
        {entryOk && dashboard.srcDoc === undefined && dashboard.entry.startsWith("/community/") && (
          <a className="community-open" href={dashboard.entry} target="_blank" rel="noopener noreferrer">Open in a new tab</a>
        )}
      </div>
      <p className="community-note">Shared by another student; opens in a sandbox.</p>
      <div className="community-stage">
        {entryOk && phase !== "failed" && (
          <iframe
            key={attempt}
            className="community-frame"
            title={`${dashboard.title} (community dashboard)`}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            onLoad={() => { loadedKey.current = frameKey; phaseRef.current = "ready"; setPhase(current => current === "loading" ? "ready" : current); }}
            {...(dashboard.srcDoc !== undefined ? { srcDoc: dashboard.srcDoc } : { src: dashboard.entry })}
          />
        )}
        {phase === "loading" && <p className="community-state" role="status">Loading dashboard…</p>}
        {phase === "failed" && (
          <div className="community-state" role="alert">
            <p>{entryOk ? "This dashboard could not be loaded. It may have been moved or your connection is slow." : "This dashboard has an address that cannot be opened."}</p>
            <div className="disc-actions">
              {entryOk && <button type="button" onClick={() => setAttempt(n => n + 1)}>Try again</button>}
              <button type="button" onClick={onClose}>Back to map</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
