/* The signed-in app: onboarding until the profile is complete, then the map with pages (settings, profile, study
 * groups) opened over it. Escape or "Back to map" closes a page and returns focus to what opened it. */
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import AccountDetails from "../AccountDetails";
import type { SignedInSession } from "../auth/AuthFlow";
import Groups from "../features/groups/Groups";
import { createMapApi, type CommunityDashboard, type MapInput } from "../map";
import Profile from "../Profile";
import CommunityView from "./views/CommunityView";
import DiscoverView from "./views/DiscoverView";
import LessonView from "./views/LessonView";
import MapScreen from "./MapScreen";
import OnboardingFlow from "./slots/OnboardingFlow";
import SettingsView, { type SettingsTarget } from "./views/SettingsView";
import "./theme.css";
import "./shell.css";

type View = "map" | "settings" | "profile" | "groups" | "discover" | "lesson" | "community";
type GroupsPanel = "create" | "join" | "groups";

export default function AppShell({ subject, claims, inviteToken, clearInvite, busy, onSignOut }: SignedInSession) {
  // One API per signed-in user: the identity it caches is never reused for the next user in this tab.
  const api = useMemo(() => createMapApi({ subject }), [subject]);
  const [profileComplete, setProfileComplete] = useState(false);
  const hasInvite = Boolean(inviteToken) || new URLSearchParams(location.search).has("invite");
  const [view, setView] = useState<View>(hasInvite ? "groups" : "map");
  /** Panel of the study-group screens; undefined shows their island list. */
  const [groupsPanel, setGroupsPanel] = useState<GroupsPanel | undefined>(hasInvite ? "join" : undefined);
  /** The group screens were opened straight on a panel (create/join), so closing the panel returns to the map. */
  const directPanel = useRef(hasInvite);
  const [reloadKey, setReloadKey] = useState(0);
  /** The data the map shows, shared with Settings so it does not load the map a second time. */
  const [mapInput, setMapInput] = useState<MapInput>();
  /** The topic whose lesson is open (view "lesson"). */
  const [lessonTarget, setLessonTarget] = useState<{ islandId: string; topicId: string }>();
  /** The community dashboard that is open (view "community"). */
  const [communityTarget, setCommunityTarget] = useState<CommunityDashboard>();
  /** Asks the map to fly to an island once it is shown (set after joining a public group). */
  const [focusIsland, setFocusIsland] = useState<{ islandId: string }>();
  /** Map-native Discover mode is on (your islands sink, public islands rise). */
  const [discoverMode, setDiscoverMode] = useState(false);
  const panelTrigger = useRef<HTMLElement>(null);
  const groupsTrigger = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!hasInvite) return;
    directPanel.current = true;
    setView("groups");
    setGroupsPanel("join");
  }, [hasInvite]);

  const discoverModeRef = useRef(false);
  discoverModeRef.current = discoverMode;
  const currentView = useRef(view);
  currentView.current = view;

  const focusGroupInput = (panel: GroupsPanel) => {
    if (panel === "create" || panel === "join") {
      requestAnimationFrame(() => document.getElementById(`group-${panel}-input`)?.focus());
    }
  };

  function navigate(next: View, panel?: GroupsPanel) {
    if (currentView.current === "map" && next !== "map" && document.activeElement instanceof HTMLElement) {
      panelTrigger.current = document.activeElement;
    }
    if (next === "groups") {
      directPanel.current = panel !== undefined;
      setGroupsPanel(panel);
      if (panel) focusGroupInput(panel);
    }
    currentView.current = next;
    setView(next);
    // A page closed again before this frame must not take the focus back.
    if (next === "settings") requestAnimationFrame(() => { if (currentView.current === "settings") document.getElementById("settings-title")?.focus(); });
    if (next === "profile") requestAnimationFrame(() => { if (currentView.current === "profile") document.getElementById("landing-title")?.focus(); });
  }

  /** Discover study groups: on the map when it can animate, else the page (reduced motion, narrow screen, no map yet, or a failure). */
  function startDiscover() {
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Phones: the cards would overlap on the small map, so the page is the better list.
    const narrow = typeof matchMedia === "function" && matchMedia("(max-width: 600px)").matches;
    if (reduced || narrow || !mapInput || mapInput.islands.length === 0) { navigate("discover"); return; }
    if (currentView.current !== "map") closePanel();
    setDiscoverMode(true);
  }

  function exitDiscover(joinedId?: string) {
    setDiscoverMode(false);
    if (joinedId) setFocusIsland({ islandId: joinedId });
  }

  function openLesson(islandId: string, topicId: string) {
    setLessonTarget({ islandId, topicId });
    navigate("lesson");
  }

  function openCommunity(dashboard: CommunityDashboard) {
    setCommunityTarget(dashboard);
    navigate("community");
  }

  function showGroup(groupId: string) {
    setFocusIsland({ islandId: groupId });
    closePanel();
  }

  const closePanel = useCallback(() => {
    // Profiles and groups may have changed outside the map API; load the map again.
    if (currentView.current === "profile" || currentView.current === "groups") setReloadKey(key => key + 1);
    currentView.current = "map";
    setView("map");
    setGroupsPanel(undefined);
    requestAnimationFrame(() => {
      // Reopened before this frame: leave the focus to the page.
      if (currentView.current !== "map") return;
      const trigger = panelTrigger.current;
      const usable = (el: HTMLElement | null | undefined): el is HTMLElement => Boolean(el?.isConnected && el.getClientRects().length);
      const target = [trigger, document.querySelector<HTMLElement>(".shell-cog"), document.querySelector<HTMLElement>(".shell-map-host")].find(usable);
      target?.focus();
    });
  }, []);

  function openGroupsPanel(panel: GroupsPanel) {
    if (document.activeElement instanceof HTMLElement) groupsTrigger.current = document.activeElement;
    setGroupsPanel(panel);
    focusGroupInput(panel);
  }

  function closeGroupsPanel() {
    if (directPanel.current) {
      closePanel();
      return;
    }
    setGroupsPanel(undefined);
    requestAnimationFrame(() => {
      const trigger = groupsTrigger.current;
      if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus();
      groupsTrigger.current = null;
    });
  }

  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (discoverModeRef.current && currentView.current === "map") { event.preventDefault(); exitDiscover(); return; }
      if (profileComplete && currentView.current !== "map") {
        event.preventDefault();
        closePanel();
      }
    }
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [closePanel, profileComplete]);

  if (!profileComplete) {
    return (
      <OnboardingFlow claims={claims} api={api} hasInvite={hasInvite} onSignOut={onSignOut} busy={busy}
        onDone={result => {
          if (result?.clearInvite) {
            // The invitation was used (or dropped) during onboarding: do not open the join screen for it.
            clearInvite();
            directPanel.current = false;
            setGroupsPanel(undefined);
            setView("map");
          }
          setProfileComplete(true);
        }} />
    );
  }

  return (
    <>
      <StrictMode>
        <MapScreen api={api} active={view === "map"} reloadKey={reloadKey} onInput={setMapInput}
          onOpenSettings={() => navigate("settings")}
          onCreateGroup={() => navigate("groups", "create")}
          onJoinGroup={() => navigate("groups", "join")}
          onDiscover={startDiscover}
          discover={discoverMode}
          onExitDiscover={exitDiscover}
          onDiscoverFail={() => { setDiscoverMode(false); navigate("discover"); }}
          onOpenLesson={openLesson}
          onOpenCommunity={openCommunity}
          focusIsland={focusIsland} />
      </StrictMode>

      {view === "settings" && (
        <div className="shell-overlay-host">
          <SettingsView claims={claims} api={api} islands={mapInput?.islands} busy={busy} onClose={closePanel} onGroupDeleted={closePanel} onSignOut={onSignOut}
            onOpen={(target: SettingsTarget) => target === "profile" ? navigate("profile")
              : target === "discover" ? startDiscover()
              : navigate("groups", target === "groups" ? undefined : target)} />
        </div>
      )}

      {view === "discover" && <DiscoverView api={api} onShowGroup={showGroup} onClose={closePanel} />}

      {view === "lesson" && lessonTarget && (
        <LessonView api={api} islandId={lessonTarget.islandId} topicId={lessonTarget.topicId} input={mapInput} onClose={closePanel} />
      )}

      {view === "community" && communityTarget && <CommunityView dashboard={communityTarget} onClose={closePanel} />}

      {view === "profile" && (
        <div className="shell-overlay-host">
          <div className="workspace-overlay">
            <div className="workspace-panel" role="region" aria-label="Your profile">
              <div className="panel-controls">
                <button type="button" onClick={closePanel}>Back to map</button>
              </div>
              <AccountDetails claims={claims} />
              <Profile onLoad={() => undefined} hasInvite={hasInvite} />
            </div>
          </div>
        </div>
      )}

      {view === "groups" && (
        <div className="shell-page" role="region" aria-label="Study groups">
          <div className="shell-page-bar">
            <span className="wordmark"><span className="brand-mark" aria-hidden="true" />Study groups</span>
            <button type="button" onClick={closePanel}>Back to map</button>
          </div>
          <div className="map-layout">
            <Groups subject={subject} inviteToken={inviteToken} clearInvite={clearInvite}
              mapActive={!groupsPanel} panel={groupsPanel}
              openGroups={openGroupsPanel} closeGroups={closeGroupsPanel}
              mapApi={api} onGroupDeleted={closePanel} />
          </div>
        </div>
      )}
    </>
  );
}
