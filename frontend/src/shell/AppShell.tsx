/* The signed-in app: onboarding until the profile is complete, then the map with pages (settings, profile, study
 * groups) opened over it. Escape or "Back to map" closes a page and returns focus to what opened it. */
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import AccountDetails from "../AccountDetails";
import type { SignedInSession } from "../auth/AuthFlow";
import Groups from "../features/groups/Groups";
import { createMapApi, type MapInput } from "../map";
import Profile from "../Profile";
import MapScreen from "./MapScreen";
import OnboardingFlow from "./slots/OnboardingFlow";
import SettingsView, { type SettingsTarget } from "./views/SettingsView";
import "./theme.css";
import "./shell.css";

type View = "map" | "settings" | "profile" | "groups";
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
  const panelTrigger = useRef<HTMLElement>(null);
  const groupsTrigger = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!hasInvite) return;
    directPanel.current = true;
    setView("groups");
    setGroupsPanel("join");
  }, [hasInvite]);

  const focusGroupInput = (panel: GroupsPanel) => {
    if (panel === "create" || panel === "join") {
      requestAnimationFrame(() => document.getElementById(`group-${panel}-input`)?.focus());
    }
  };

  function navigate(next: View, panel?: GroupsPanel) {
    if (view === "map" && next !== "map" && document.activeElement instanceof HTMLElement) {
      panelTrigger.current = document.activeElement;
    }
    if (next === "groups") {
      directPanel.current = panel !== undefined;
      setGroupsPanel(panel);
      if (panel) focusGroupInput(panel);
    }
    setView(next);
    if (next === "settings") requestAnimationFrame(() => document.getElementById("settings-title")?.focus());
    if (next === "profile") requestAnimationFrame(() => document.getElementById("landing-title")?.focus());
  }

  const currentView = useRef(view);
  currentView.current = view;

  const closePanel = useCallback(() => {
    // Profiles and groups may have changed outside the map API; load the map again.
    if (currentView.current === "profile" || currentView.current === "groups") setReloadKey(key => key + 1);
    setView("map");
    setGroupsPanel(undefined);
    requestAnimationFrame(() => {
      const trigger = panelTrigger.current;
      if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus();
      else document.querySelector<HTMLElement>(".shell-map-host")?.focus();
      panelTrigger.current = null;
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
      if (profileComplete && view !== "map") {
        event.preventDefault();
        closePanel();
      }
    }
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [closePanel, profileComplete, view]);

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
          onJoinGroup={() => navigate("groups", "join")} />
      </StrictMode>

      {view === "settings" && (
        <div className="shell-overlay-host">
          <SettingsView claims={claims} api={api} islands={mapInput?.islands} busy={busy} onClose={closePanel} onSignOut={onSignOut}
            onOpen={(target: SettingsTarget) => target === "profile" ? navigate("profile")
              : navigate("groups", target === "groups" ? undefined : target)} />
        </div>
      )}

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
              openGroups={openGroupsPanel} closeGroups={closeGroupsPanel} />
          </div>
        </div>
      )}
    </>
  );
}
