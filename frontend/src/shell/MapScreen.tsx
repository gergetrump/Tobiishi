/* The main screen: the hex isles map filling the viewport, fed by the map API, with the lanes' slot layers on top. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MapApi, MapInput } from "../map";
import type { MapHandle } from "../map/contract";
import { mountMap } from "../studymap-lab/f-isles/mount";
import AvatarLayer from "./slots/AvatarLayer";
import DropZoneLayer from "./slots/DropZoneLayer";
import EdgeUi from "./slots/EdgeUi";
import GenerationLayer from "./slots/GenerationLayer";
import { transitions } from "./transitions";

export interface MapScreenProps {
  api: MapApi;
  /** False while a page covers the map: the map becomes inert. */
  active: boolean;
  /** Change it to load the map again (e.g. after groups changed outside the map API). */
  reloadKey: number;
  /** Called with the data the map currently shows (undefined until the first load), e.g. for Settings' course list. */
  onInput?(input: MapInput | undefined): void;
  onOpenSettings(): void;
  onCreateGroup(): void;
  onJoinGroup(): void;
  /** Opens the "Discover study groups" page. */
  onDiscover(): void;
  /** Opens the lesson reader for a ready topic. */
  onOpenLesson(islandId: string, topicId: string): void;
  /** Fly to this island as soon as it is on the map (e.g. just joined). A new object requests a new fly-to. */
  focusIsland?: { islandId: string };
}

type Data = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; input: MapInput };

export default function MapScreen({ api, active, reloadKey, onInput, onOpenSettings, onCreateGroup, onJoinGroup, onDiscover, onOpenLesson, focusIsland }: MapScreenProps) {
  const host = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Data>({ state: "loading" });
  const [retry, setRetry] = useState(0);
  const [handle, setHandle] = useState<MapHandle | null>(null);
  const [mountError, setMountError] = useState("");
  const input = data.state === "ready" ? data.input : undefined;
  const latestInput = useRef(input);
  latestInput.current = input;
  useEffect(() => { onInput?.(input); }, [input, onInput]);
  /** The input the engine currently shows, so an unchanged input is not sent again. */
  const applied = useRef<MapInput>(undefined);

  // Data: one load, then every change made through the API.
  useEffect(() => {
    let live = true;
    const unsubscribe = api.subscribe(next => { if (live) setData({ state: "ready", input: next }); });
    api.loadMap()
      .then(next => { if (live) setData({ state: "ready", input: next }); })
      .catch((failure: unknown) => {
        if (!live) return;
        const message = failure instanceof Error && failure.message ? failure.message : "Could not load your study map.";
        setData(previous => previous.state === "ready" ? previous : { state: "error", message });
      });
    return () => { live = false; unsubscribe(); };
  }, [api, reloadKey, retry]);

  // Engine: mounted while there is at least one island, destroyed on unmount. The mount starts on the next task so
  // StrictMode's immediate unmount/remount never starts two engines; `disposed` covers a slow mount that loses a race.
  const canMount = Boolean(input && input.islands.length > 0);
  useEffect(() => {
    const el = host.current;
    if (!canMount || !el) return;
    let disposed = false;
    let mounted: MapHandle | null = null;
    let detach = () => {};
    const start = window.setTimeout(() => {
      const first = latestInput.current!;
      // The generation layer owns the topic card (generate / open lesson), so the engine's own card stays off.
      const abort = new AbortController(); detach = () => abort.abort(); // the cleanup stops a mount still building
      mountMap(el, first, { levelCard: false, ...transitions.mapMountOptions(), signal: abort.signal })
        .then(next => {
          if (disposed) { next.destroy(); return; }
          mounted = next;
          applied.current = first;
          setMountError("");
          setHandle(next);
          detach = transitions.mapMounted(next);
        })
        .catch((failure: unknown) => {
          if (disposed) return;
          console.error(failure);
          setMountError("This browser could not draw the map.");
        });
    }, 0);
    return () => {
      disposed = true;
      window.clearTimeout(start);
      detach();
      mounted?.destroy();
      applied.current = undefined;
      setHandle(null);
    };
  }, [canMount]);

  useEffect(() => {
    if (!handle || !input || input === applied.current) return;
    applied.current = input;
    handle.update(input);
  }, [handle, input]);

  // Focus a requested island once it is on the map: a joined group appears after the reload that follows the join.
  const pendingFocus = useRef<string>(undefined);
  useEffect(() => { pendingFocus.current = focusIsland?.islandId; }, [focusIsland]);
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id || !handle || !input || input !== applied.current || !input.islands.some(island => island.id === id)) return;
    pendingFocus.current = undefined;
    // The engine rebuilds for the new island and the page that covered the map fades out first: fly once both are done.
    const timer = window.setTimeout(() => handle.flyToIsland(id), 700);
    return () => window.clearTimeout(timer);
  }, [handle, input, focusIsland]);

  // Pages over the map: the islands dip while covered and come back afterwards (animation only, never awaited).
  const shownActive = useRef(true);
  useEffect(() => {
    if (!handle || shownActive.current === active) return;
    shownActive.current = active;
    void (active ? transitions.settingsToMap(handle) : transitions.mapToSettings(handle));
  }, [handle, active]);

  // No map will show (error or empty state): a transition waiting for one stops waiting.
  const noMap = data.state === "error" || Boolean(mountError) || input?.islands.length === 0;
  useEffect(() => { if (noMap) transitions.mapMounted(null); }, [noMap]);

  let message: ReactNode = null;
  if (data.state === "error" || mountError) {
    message = (
      <div className="map-message">
        <p role="alert">{mountError || (data.state === "error" ? data.message : "")}</p>
        <div className="auth-actions">
          {!mountError && <button type="button" onClick={() => { setData({ state: "loading" }); setRetry(n => n + 1); }}>Try again</button>}
          <button type="button" onClick={onOpenSettings}>Settings</button>
        </div>
      </div>
    );
  } else if (input && input.islands.length === 0) {
    message = (
      <div className="map-message map-empty">
        <h2>Find your first island</h2>
        <p>Create a study group or join one with an invitation code.</p>
        <div className="auth-actions">
          <button type="button" onClick={onCreateGroup}>Create a study group</button>
          <button type="button" onClick={onDiscover}>Discover study groups</button>
          <button type="button" onClick={onJoinGroup}>Join with an invitation</button>
          <button type="button" onClick={onOpenSettings}>Settings</button>
        </div>
      </div>
    );
  } else if (!handle) {
    message = <p className="shell-loading" role="status">Loading your study map…</p>;
  }

  return (
    <section className="shell-map" aria-label="Study map" inert={!active}>
      <div ref={host} className="shell-map-host" tabIndex={-1} />
      {handle && input && (
        <div className="shell-layers">
          <AvatarLayer handle={handle} input={input} api={api} />
          <DropZoneLayer handle={handle} input={input} api={api} />
          <GenerationLayer handle={handle} input={input} api={api} onOpenLesson={onOpenLesson} />
          <EdgeUi handle={handle} input={input} onOpenSettings={onOpenSettings} onDiscover={onDiscover} api={api} />
        </div>
      )}
      {message && <div className="shell-map-message">{message}</div>}
      {import.meta.env.DEV && api.mode === "mock" && <span className="shell-mock-badge">Mock data</span>}
    </section>
  );
}
