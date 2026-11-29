/* The main screen: the hex isles map filling the viewport, fed by the map API, with the lanes' slot layers on top. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CommunityDashboard, MapApi, MapInput } from "../map";
import { PublicGroupsUnavailable } from "../map";
import { discoverGroups, discoverInput, discoverIslandId, type DiscoverGroup } from "./discover";
import type { MapHandle } from "../map/contract";
import { mountMap } from "../studymap-lab/f-isles/mount";
import AvatarLayer from "./slots/AvatarLayer";
import DropZoneLayer from "./slots/DropZoneLayer";
import DiscoverLayer from "./slots/DiscoverLayer";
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
  /** Opens a community dashboard (a community ship was clicked or activated). */
  onOpenCommunity?(dashboard: CommunityDashboard): void;
  /** Fly to this island as soon as it is on the map (e.g. just joined). A new object requests a new fly-to. */
  focusIsland?: { islandId: string };
  /** Map-native Discover mode: your islands sink and small public islands rise, each with Join or Leave. */
  discover?: boolean;
  /** Leave the mode (Back); `joinedId` is a group joined meanwhile, to focus once your islands are back. */
  onExitDiscover?(joinedId?: string): void;
  /** The mode cannot run (list failed, empty, engine error): the host falls back to the Discover page. */
  onDiscoverFail?(): void;
}

type Data = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; input: MapInput };

export default function MapScreen({ api, active, reloadKey, onInput, onOpenSettings, onCreateGroup, onJoinGroup, onDiscover, onOpenLesson, onOpenCommunity, focusIsland, discover = false, onExitDiscover, onDiscoverFail }: MapScreenProps) {
  const host = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Data>({ state: "loading" });
  const [retry, setRetry] = useState(0);
  const [handle, setHandle] = useState<MapHandle | null>(null);
  const [mountError, setMountError] = useState("");
  const input = data.state === "ready" ? data.input : undefined;
  const latestInput = useRef(input);
  latestInput.current = input;
  useEffect(() => { onInput?.(input); }, [input, onInput]);
  const community = useRef<CommunityDashboard[]>([]);
  const openCommunity = useRef(onOpenCommunity);
  openCommunity.current = onOpenCommunity;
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
      const abort = new AbortController(); detach = () => abort.abort(); // the cleanup stops a mount still building
      // Community dashboards become ships; the manifest never blocks the map for long and a failure means no ships.
      const manifest = Promise.race([
        api.listCommunityDashboards().catch(() => [] as CommunityDashboard[]),
        new Promise<CommunityDashboard[]>(resolve => window.setTimeout(() => resolve([]), 1500)),
      ]);
      void manifest.then(dashboards => {
        if (disposed) return;
        community.current = dashboards;
        const first = latestInput.current!;
        // The generation layer owns the topic card (generate / open lesson), so the engine's own card stays off.
        mountMap(el, first, {
          levelCard: false, ...transitions.mapMountOptions(), signal: abort.signal,
          community: dashboards.map(item => ({ dashboardId: item.id, title: item.title, status: item.status, course: item.course })),
        })
          .then(next => {
            if (disposed) { next.destroy(); return; }
            mounted = next;
            applied.current = first;
            setMountError("");
            setHandle(next);
            detach = transitions.mapMounted(next);
            next.on(event => {
              if (event.type !== "shipSelect") return;
              const item = community.current.find(entry => entry.id === event.dashboardId);
              if (item) openCommunity.current?.(item);
            });
          })
          .catch((failure: unknown) => {
            if (disposed) return;
            console.error(failure);
            setMountError("This browser could not draw the map.");
          });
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


  const pendingFocus = useRef<string>(undefined);
  // Discover mode: load the public groups; on any problem hand over to the Discover page.
  const [groups, setGroups] = useState<DiscoverGroup[] | null>(null);
  const [discoverShown, setDiscoverShown] = useState(false);
  const joinedMeanwhile = useRef<string>(undefined);
  const failRef = useRef(onDiscoverFail);
  failRef.current = onDiscoverFail;
  useEffect(() => {
    if (!discover) { setGroups(null); return; }
    let live = true;
    joinedMeanwhile.current = undefined;
    api.listPublicGroups().then(list => {
      if (!live) return;
      const all = discoverGroups(list, latestInput.current);
      if (all.length === 0) failRef.current?.(); else setGroups(all);
    }, (failure: unknown) => {
      if (!live) return;
      if (!(failure instanceof PublicGroupsUnavailable)) console.warn("Discover: could not load public groups", failure);
      failRef.current?.();
    });
    return () => { live = false; };
  }, [api, discover]);
  const inDiscover = discover && groups !== null;
  const discoverMapInput = useMemo(() => groups ? discoverInput(groups) : undefined, [groups?.map(group => group.id).join("\u0001"), groups?.map(group => group.name).join("\u0001")]); // eslint-disable-line react-hooks/exhaustive-deps
  /** What the engine shows: your islands, or in Discover mode the small public ones. */
  const shownInput = inDiscover && discoverMapInput ? discoverMapInput : input;
  // Community ships sail around your own islands: their labels stay hidden while Discover shows other islands.
  useEffect(() => { host.current?.toggleAttribute("data-discover", inDiscover); }, [inDiscover, handle]);
  const wasDiscover = useRef(false);
  useEffect(() => {
    if (!handle) return;
    setDiscoverShown(false);
    const leaving = wasDiscover.current && !inDiscover;
    wasDiscover.current = inDiscover;
    if (!inDiscover && !leaving) return;
    let live = true;
    const unsubscribe = handle.on(event => { if (event.type === "error" && live && inDiscover) failRef.current?.(); });
    // The update that swaps the islands starts in the next effect; wait for it, then for the rise to finish.
    void new Promise(resolve => setTimeout(resolve, 60)).then(() => handle.settled?.()).then(() => new Promise(resolve => setTimeout(resolve, inDiscover ? 900 : 300))).then(() => {
      if (!live) return;
      if (inDiscover) { handle.frameAll(); setDiscoverShown(true); }
      else if (!pendingFocus.current) handle.frameAll();
    });
    return () => { live = false; unsubscribe(); };
  }, [handle, inDiscover]);

  useEffect(() => {
    if (!handle || !shownInput || shownInput === applied.current) return;
    applied.current = shownInput;
    handle.update(shownInput);
  }, [handle, shownInput]);

  // Focus a requested island once it is on the map: a joined group appears after the reload that follows the join.
  useEffect(() => { pendingFocus.current = focusIsland?.islandId; }, [focusIsland]);
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id || !handle || inDiscover || !input || input !== applied.current || !input.islands.some(island => island.id === id)) return;
    pendingFocus.current = undefined;
    // The engine rebuilds for the new island and the page that covered the map fades out first: fly once both are done.
    const timer = window.setTimeout(() => handle.flyToIsland(id), 700);
    return () => window.clearTimeout(timer);
  }, [handle, input, focusIsland, inDiscover]);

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
          {inDiscover ? discoverShown && groups && (
            <DiscoverLayer handle={handle} api={api} groups={groups}
              onChanged={(groupId, joined) => {
                if (joined) joinedMeanwhile.current = groupId;
                else if (joinedMeanwhile.current === groupId) joinedMeanwhile.current = undefined;
                setGroups(current => current && current.flatMap(group => group.id !== groupId ? [group]
                  : !joined && group.ownOnly ? []
                  : [{ ...group, joined, memberCount: group.memberCount === null ? null : Math.max(0, group.memberCount + (joined ? 1 : -1)) }]));
              }}
              onBack={() => onExitDiscover?.(joinedMeanwhile.current)} />
          ) : (
            <>
              <AvatarLayer handle={handle} input={input} api={api} />
              <DropZoneLayer handle={handle} input={input} api={api} />
              <GenerationLayer handle={handle} input={input} api={api} onOpenLesson={onOpenLesson} />
              <EdgeUi handle={handle} input={input} onOpenSettings={onOpenSettings} onDiscover={onDiscover} api={api} />
            </>
          )}
        </div>
      )}
      {message && <div className="shell-map-message">{message}</div>}
      {import.meta.env.DEV && api.mode === "mock" && <span className="shell-mock-badge">Mock data</span>}
    </section>
  );
}
