import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import GroupMembers from "./GroupMembers";
import GroupMaterials from "./GroupMaterials";
import GroupConfiguration from "./GroupConfiguration";
import IslandView from "./IslandView";
import GraphPreview from "../knowledge/GraphPreview";
import type { MapApi } from "../../map/api";

type StudyGroup = { id: string; name: string; owner_sub: string };

export default function Groups({ subject, inviteToken, clearInvite, mapActive, panel, openGroups, closeGroups, mapApi, onGroupDeleted }: {
  subject: string;
  inviteToken: string;
  clearInvite: () => void;
  mapActive: boolean;
  panel?: "create" | "join" | "groups";
  openGroups: (panel: "create" | "join" | "groups") => void;
  closeGroups: () => void;
  /** Enables the owner controls (open to everyone, delete) in the group configuration. */
  mapApi?: MapApi;
  /** An owner deleted a group; the shell shows the map again. */
  onGroupDeleted?: (groupId: string) => void;
}) {
  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [groupsLoaded, setGroupsLoaded] = useState(false);
  const [islandGroup, setIslandGroup] = useState("");
  const [materialsGroup, setMaterialsGroup] = useState("");
  const [materialsSection, setMaterialsSection] = useState<"files" | "upload">("files");
  const [knowledgeGroup, setKnowledgeGroup] = useState("");
  const [configurationGroup, setConfigurationGroup] = useState("");
  const [configurationVersion, setConfigurationVersion] = useState(0);
  const [groupName, setGroupName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [joinId, setJoinId] = useState(() => new URLSearchParams(location.search).get("invite") ?? "");
  const [invitation, setInvitation] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const attemptedInvite = useRef("");
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const focusedIsland = groups.find(group => group.id === islandGroup);
  const selectedGroup = focusedIsland?.owner_sub === subject ? focusedIsland.id : undefined;

  async function refresh() {
    setGroups(await api<StudyGroup[]>("/groups"));
    setGroupsLoaded(true);
  }

  useEffect(() => {
    let active = true;
    api<StudyGroup[]>("/groups")
      .then(result => {
        if (!active) return;
        setGroups(result);
        setGroupsLoaded(true);
      })
      .catch(failure => { if (active) setError(failure.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  async function run(event: FormEvent | null, action: () => Promise<void>) {
    event?.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function joinInvite(token = inviteToken, legacyGroupId = joinId.trim()) {
    setConfigurationGroup("");
    setMaterialsGroup("");
    const url = new URL(location.href);
    if (token) {
      const group = await api<StudyGroup>("/invites/accept", "POST", { token }, "id");
      setGroups(previous => previous.some(item => item.id === group.id) ? previous : [...previous, group]);
      setNotice(`Joined ${group.name}.`);
      if (token === inviteToken) {
        clearInvite();
        url.hash = "";
      }
    } else {
      await api(`/groups/${encodeURIComponent(legacyGroupId)}/invites/accept`, "POST");
      await refresh();
      setNotice("Invitation accepted.");
    }
    setJoinId("");
    setInvitation("");
    url.searchParams.delete("invite");
    history.replaceState(null, "", url);
  }

  async function joinEnteredInvitation() {
    const value = invitation.trim();
    if (/^https?:\/\//i.test(value)) {
      const link = new URL(value);
      const token = new URLSearchParams(link.hash.slice(1)).get("invite");
      const groupId = link.searchParams.get("invite");
      if (!token && !groupId) throw new Error("Enter an invitation link or code.");
      await joinInvite(token ?? "", groupId ?? "");
      return;
    }
    await joinInvite(value, "");
  }

  useEffect(() => {
    const pending = inviteToken || joinId;
    if (busy || !pending || attemptedInvite.current === pending) return;
    attemptedInvite.current = pending;
    void run(null, joinInvite);
  }, [busy, inviteToken, joinId]);

  function openMaterials(groupId: string, section: "files" | "upload") {
    setConfigurationGroup("");
    setMaterialsSection(section);
    setMaterialsGroup(groupId);
    openGroups("groups");
  }

  function renderGroupPanel() {
    if (panel === "create") {
      return (
        <section aria-label="Create a study group">
          <form className="auth-form" onSubmit={event => run(event, async () => {
            const group = await api<StudyGroup>("/groups", "POST", { name: groupName.trim() });
            setGroups(previous => [...previous, group]);
            setInviteLink("");
            setGroupName("");
            setNotice("Study group created.");
          })}>
            <h2>Create a study group</h2>
            <label>Group name
              <input id="group-create-input" required value={groupName} maxLength={120} onChange={event => setGroupName(event.target.value)} />
            </label>
            <button disabled={busy || !groupName.trim()}>Create study group</button>
          </form>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
        </section>
      );
    }

    if (panel === "join") {
      return (
        <section aria-label="Join a study group">
          <form className="auth-form" onSubmit={event => run(event, joinEnteredInvitation)}>
            <h2>Join a study group</h2>
            <label>Invitation code or link
              <input id="group-join-input" required value={invitation} onChange={event => setInvitation(event.target.value)}
                autoComplete="off" spellCheck={false} />
            </label>
            <button disabled={busy || !invitation.trim()}>Join study group</button>
          </form>
          {inviteToken && (
            <form className="auth-form" onSubmit={event => run(event, joinInvite)}>
              <h3>Study group invitation</h3>
              <button disabled={busy}>Join study group</button>
            </form>
          )}
          {joinId && <form className="auth-form" onSubmit={event => run(event, joinInvite)}>
            <h3>Accept an invitation</h3>
            <label>Group ID
              <input readOnly value={joinId} />
            </label>
            <button disabled={busy || !joinId.trim()}>Accept invitation</button>
          </form>}
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
        </section>
      );
    }

    const groupWithMaterials = groups.find(group => group.id === materialsGroup);
    if (groupWithMaterials) {
      return (
        <section aria-labelledby="materials-group-title">
          <button type="button" onClick={() => setMaterialsGroup("")}>Back to group details</button>
          <h2 id="materials-group-title">{groupWithMaterials.name}</h2>
          <GroupMaterials key={`${groupWithMaterials.id}-${materialsSection}`}
            groupId={groupWithMaterials.id} section={materialsSection} />
        </section>
      );
    }

    const configuredGroup = groups.find(group => group.id === configurationGroup);
    if (configuredGroup) {
      return (
        <section aria-labelledby="configuration-group-title">
          <button type="button" onClick={() => setConfigurationGroup("")}>Back to group details</button>
          <h2 id="configuration-group-title">{configuredGroup.name}</h2>
          <GroupConfiguration key={configuredGroup.id} groupId={configuredGroup.id}
            canEdit={configuredGroup.owner_sub === subject}
            mapApi={mapApi} onDeleted={id => { setGroups(previous => previous.filter(group => group.id !== id)); setConfigurationGroup(""); onGroupDeleted?.(id); }}
            onSave={name => {
              setGroups(previous => previous.map(
                group => group.id === configuredGroup.id ? { ...group, name } : group,
              ));
              setConfigurationVersion(version => version + 1);
            }} />
        </section>
      );
    }

    return (
      <section aria-labelledby="groups-title">
        <h2 id="groups-title">Group details</h2>
        {islandGroup ? (
          <ul className="group-list">{groups.filter(group => group.id === islandGroup).map(group => (
            <li key={group.id} id={`study-group-${group.id}`} tabIndex={-1}>
              <div className="group-card-heading">
                <h3>{group.name}</h3>
                <span className="status-chip">{group.owner_sub === subject ? "Owner" : "Member"}</span>
              </div>
              <GroupMembers groupId={group.id} subject={subject} />
              <div className="auth-actions">
                <button type="button" onClick={() => {
                  setMaterialsSection("files");
                  setMaterialsGroup(group.id);
                }}>File storage</button>
                {import.meta.env.VITE_PREVIEW === "true" &&
                  <button type="button" onClick={() => setKnowledgeGroup(group.id)}>Course knowledge &amp; graph</button>}
                <button type="button" onClick={() => setConfigurationGroup(group.id)}>
                  {group.owner_sub === subject ? "Configure group" : "Group details"}
                </button>
              </div>
            </li>
          ))}</ul>
        ) : <p>{busy ? "Loading groups…" : "No study groups to display."}</p>}
        {import.meta.env.VITE_PREVIEW === "true" && knowledgeGroup && <GraphPreview groupId={knowledgeGroup} />}
        <div className="group-tools">
          {selectedGroup && (
            <form className="auth-form" onSubmit={event => run(event, async () => {
              setInviteLink("");
              const { token } = await api<{ token: string }>(
                `/groups/${selectedGroup}/invite-links`, "POST", { email: inviteEmail.trim() || null },
              );
              const link = new URL("/", location.origin);
              link.hash = new URLSearchParams({ invite: token }).toString();
              setInviteLink(link.href);
              setInviteEmail("");
              setNotice("Invitation saved. Share the link with the invited user.");
            })}>
              <h3>Invite a user</h3>
              <label>Invitee’s email (optional)
                <input type="email" maxLength={254} value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} />
              </label>
              <p>{inviteEmail.trim() ? "The recipient must verify this email to join." : "Anyone with this link can use it once."} Links expire after seven days.</p>
              <button disabled={busy}>Create invite link</button>
              {inviteLink && <label>Invitation link<input readOnly value={inviteLink} onFocus={event => event.target.select()} /></label>}
            </form>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
      </section>
    );
  }

  return (
    <>
      <section className="map-water" aria-label="Study map" inert={!mapActive}>
        {!groupsLoaded ? (
          <div className="map-message">
            {busy ? <p role="status">Loading study groups…</p> : (
              <>
                <p role="alert">{error || "Could not load study groups."}</p>
                <button type="button" onClick={() => void run(null, refresh)}>Try again</button>
              </>
            )}
          </div>
        ) : groups.length === 0 ? (
          <div className="map-message map-empty">
            <h2>Find your first island</h2>
            <p>Create a study group or join one with an invitation code.</p>
            <div className="auth-actions">
              <button type="button" onClick={() => openGroups("create")}>Create a study group</button>
              <button type="button" onClick={() => openGroups("join")}>Join a study group</button>
            </div>
          </div>
        ) : focusedIsland ? (
          <IslandView key={focusedIsland.id} groupId={focusedIsland.id} name={focusedIsland.name} subject={subject}
            configurationVersion={configurationVersion}
            onBack={() => {
              setIslandGroup("");
              requestAnimationFrame(() => document.getElementById(`island-${focusedIsland.id}`)?.focus());
            }}
            onDetails={() => {
              setMaterialsGroup("");
              setConfigurationGroup("");
              setKnowledgeGroup("");
              setInviteLink("");
              openGroups("groups");
            }}
            onMaterials={() => openMaterials(focusedIsland.id, "files")}
            onUpload={() => openMaterials(focusedIsland.id, "upload")}
            onConfigure={() => {
              setMaterialsGroup("");
              setConfigurationGroup(focusedIsland.id);
              openGroups("groups");
            }} />
        ) : (
          <ul className="map-islands" aria-label="Study group islands">
            {groups.map(group => (
              <li key={group.id}>
                <button id={`island-${group.id}`} type="button" className="map-island"
                  onClick={() => {
                    setIslandGroup(group.id);
                    setKnowledgeGroup("");
                    setInviteLink("");
                    setInviteEmail("");
                    setNotice("");
                    setError("");
                  }}>
                  <span className="island-land" aria-hidden="true"><span /></span>
                  <span>{group.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="workspace-overlay" hidden={!panel}>
        <div className="workspace-panel" role="region" aria-label="Study group workspace">
          <div className="panel-controls">
            <button type="button" onClick={closeGroups}>Back to map</button>
          </div>
          {panel && renderGroupPanel()}
        </div>
      </div>
    </>
  );
}
