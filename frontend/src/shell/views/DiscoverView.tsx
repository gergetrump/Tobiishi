/* "Discover study groups": public groups anyone may join. Joining adds the island to the map and the shell
 * focuses it. Handles loading, empty, throttled/failed and "backend not deployed yet" states. */
import { useCallback, useEffect, useState } from "react";
import IslandPreview from "./IslandPreview";
import { PublicGroupsUnavailable, type MapApi, type PublicGroup } from "../../map";

export interface DiscoverViewProps {
  api: MapApi;
  /** Called after a successful join, or from "Show on map" for a group the user is already in. */
  onShowGroup(groupId: string): void;
  onClose(): void;
}

type Load =
  | { state: "loading" }
  | { state: "ready"; groups: PublicGroup[] }
  | { state: "unavailable" }
  | { state: "error"; message: string };

export default function DiscoverView({ api, onShowGroup, onClose }: DiscoverViewProps) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [retry, setRetry] = useState(0);
  const [joining, setJoining] = useState<string>();
  const [joinError, setJoinError] = useState<{ id: string; message: string }>();

  useEffect(() => {
    let live = true;
    setLoad({ state: "loading" });
    api.listPublicGroups()
      .then(groups => { if (live) setLoad({ state: "ready", groups }); })
      .catch((failure: unknown) => {
        if (!live) return;
        if (failure instanceof PublicGroupsUnavailable || (failure as Error | undefined)?.name === "PublicGroupsUnavailable") setLoad({ state: "unavailable" });
        else setLoad({ state: "error", message: failure instanceof Error && failure.message ? failure.message : "Could not load study groups." });
      });
    return () => { live = false; };
  }, [api, retry]);

  const join = useCallback(async (group: PublicGroup) => {
    setJoining(group.id);
    setJoinError(undefined);
    try {
      await api.joinPublicGroup(group.id);
      onShowGroup(group.id);
    } catch (failure) {
      setJoinError({ id: group.id, message: failure instanceof Error && failure.message ? failure.message : "Could not join this study group." });
    } finally {
      setJoining(undefined);
    }
  }, [api, onShowGroup]);

  return (
    <div className="shell-page" role="region" aria-label="Discover study groups">
      <div className="shell-page-bar">
        <span className="wordmark"><span className="brand-mark" aria-hidden="true" />Discover study groups</span>
        <button type="button" onClick={onClose}>Back to map</button>
      </div>
      <div className="disc-body">
        {load.state === "loading" && <p role="status">Looking for study groups…</p>}
        {load.state === "unavailable" && (
          <p className="disc-note" role="status">No public study groups are available yet. Check back soon, or join one with an invitation link.</p>
        )}
        {load.state === "error" && (
          <div className="disc-note">
            <p role="alert">{load.message}</p>
            <button type="button" onClick={() => setRetry(n => n + 1)}>Try again</button>
          </div>
        )}
        {load.state === "ready" && load.groups.length === 0 && (
          <p className="disc-note" role="status">No public study groups to join right now.</p>
        )}
        {load.state === "ready" && load.groups.length > 0 && (
          <ul className="disc-list" aria-label="Open study groups">
            {load.groups.map(group => (
              <li key={group.id} className="disc-card">
                <IslandPreview seed={group.id} />
                <h2 className="disc-name">{group.name}</h2>
                <p className="disc-meta">{group.memberCount} {group.memberCount === 1 ? "member" : "members"}</p>
                {group.description && <p className="disc-desc">{group.description}</p>}
                <div className="disc-actions">
                  {group.joined ? (
                    <>
                      <button type="button" disabled>Joined</button>
                      <button type="button" className="secondary" onClick={() => onShowGroup(group.id)}>Show on map</button>
                    </>
                  ) : (
                    <button type="button" disabled={joining !== undefined} onClick={() => void join(group)}>
                      {joining === group.id ? "Joining…" : "Join"}
                    </button>
                  )}
                </div>
                {joinError?.id === group.id && <p role="alert" className="disc-error">{joinError.message}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
