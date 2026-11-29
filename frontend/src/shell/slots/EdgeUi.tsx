/* Slot owned by the edge-ui lane: controls along the screen edges. Top left: settings cog, then the "Jump to" menu.
 * The engine owns the zoom buttons (top right) and the topic card (bottom left); nothing here sits on them. */
import { useEffect, useState } from "react";
import type { MapApi } from "../../map";
import type { MapHandle, MapInput } from "../../map/contract";
import JumpMenu from "./edge/JumpMenu";
import "./edge/edge.css";

export interface EdgeUiProps {
  /** The mounted map: camera calls (`flyToIsland`, `frameAll`, …) and `projectToScreen`. */
  handle: MapHandle;
  /** The data currently shown on the map. */
  input: MapInput;
  /** Opens the settings page; focus returns to the element that had it when settings close. */
  onOpenSettings(): void;
  /** Opens the "Discover study groups" page. */
  onDiscover?(): void;
  /** Used to find the signed-in user's own position (optional: without it "My position" falls back to the first island). */
  api?: MapApi;
}

export default function EdgeUi({ handle, input, onOpenSettings, onDiscover, api }: EdgeUiProps) {
  const [userId, setUserId] = useState<string>();
  useEffect(() => {
    let live = true;
    api?.currentUserId().then(id => { if (live) setUserId(id); }, () => undefined);
    return () => { live = false; };
  }, [api]);

  return (
    <>
      <button type="button" className="shell-cog" aria-label="Settings" title="Settings" onClick={onOpenSettings}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
        </svg>
      </button>
      <JumpMenu handle={handle} input={input} userId={userId} onDiscover={onDiscover} />
    </>
  );
}
