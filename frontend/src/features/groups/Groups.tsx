import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import GroupMembers from "./GroupMembers";
import GroupMaterials from "./GroupMaterials";
import GroupConfiguration from "./GroupConfiguration";
import GraphPreview from "../knowledge/GraphPreview";

type StudyGroup = { id: string; name: string; owner_sub: string };

export default function Groups({ subject, inviteToken, clearInvite }: {
  subject: string;
  inviteToken: string;
  clearInvite: () => void;
}) {
  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [materialsGroup, setMaterialsGroup] = useState("");
  const [knowledgeGroup, setKnowledgeGroup] = useState("");
  const [configurationGroup, setConfigurationGroup] = useState("");
  const [groupName, setGroupName] = useState("");
  const [inviteGroup, setInviteGroup] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [joinId, setJoinId] = useState(() => new URLSearchParams(location.search).get("invite") ?? "");
  const [inviteLink, setInviteLink] = useState("");
  const [joinedGroupId, setJoinedGroupId] = useState("");
  const attemptedInvite = useRef("");
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const owned = groups.filter(group => group.owner_sub === subject);
  const selectedGroup = owned.some(group => group.id === inviteGroup) ? inviteGroup : owned[0]?.id ?? "";

  async function refresh() {
    setGroups(await api<StudyGroup[]>("/groups"));
  }

  useEffect(() => {
    let active = true;
    api<StudyGroup[]>("/groups")
      .then(result => { if (active) setGroups(result); })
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

  async function joinInvite() {
    setConfigurationGroup("");
    setMaterialsGroup("");
    const url = new URL(location.href);
    if (inviteToken) {
      const group = await api<StudyGroup>("/invites/accept", "POST", { token: inviteToken }, "id");
      setGroups(previous => previous.some(item => item.id === group.id) ? previous : [...previous, group]);
      setJoinedGroupId(group.id);
      setNotice(`Joined ${group.name}.`);
      clearInvite();
      url.hash = "";
    } else {
      const groupId = joinId.trim();
      await api(`/groups/${encodeURIComponent(groupId)}/invites/accept`, "POST");
      await refresh();
      setJoinedGroupId(groupId);
      setJoinId("");
      url.searchParams.delete("invite");
      setNotice("Invitation accepted.");
    }
    history.replaceState(null, "", url);
  }

  useEffect(() => {
    const pending = inviteToken || joinId;
    if (busy || !pending || attemptedInvite.current === pending) return;
    attemptedInvite.current = pending;
    void run(null, joinInvite);
  }, [busy, inviteToken, joinId]);

  useEffect(() => {
    if (!joinedGroupId) return;
    const group = document.getElementById(`study-group-${joinedGroupId}`);
    group?.focus();
    const members = group?.querySelector("details");
    if (members) members.open = true;
  }, [joinedGroupId]);

  const groupWithMaterials = groups.find(group => group.id === materialsGroup);
  if (groupWithMaterials) {
    return (
      <section aria-labelledby="materials-group-title">
        <button type="button" onClick={() => setMaterialsGroup("")}>Back to study groups</button>
        <h2 id="materials-group-title">{groupWithMaterials.name}</h2>
        <GroupMaterials key={groupWithMaterials.id} groupId={groupWithMaterials.id} />
      </section>
    );
  }

  const configuredGroup = groups.find(group => group.id === configurationGroup);
  if (configuredGroup) {
    return (
      <section aria-labelledby="configuration-group-title">
        <button type="button" onClick={() => setConfigurationGroup("")}>Back to study groups</button>
        <h2 id="configuration-group-title">{configuredGroup.name}</h2>
        <GroupConfiguration key={configuredGroup.id} groupId={configuredGroup.id}
          canEdit={configuredGroup.owner_sub === subject}
          onSave={name => setGroups(previous => previous.map(
            group => group.id === configuredGroup.id ? { ...group, name } : group,
          ))} />
      </section>
    );
  }

  return (
    <section aria-labelledby="groups-title">
      <h2 id="groups-title">Study groups</h2>
      {groups.length ? (
        <ul className="group-list">{groups.map(group => (
          <li key={group.id} id={`study-group-${group.id}`} tabIndex={-1}>
            <div className="group-card-heading">
              <h3>{group.name}</h3>
              <span className="status-chip">{group.owner_sub === subject ? "Owner" : "Member"}</span>
            </div>
            <GroupMembers groupId={group.id} subject={subject} />
            <div className="auth-actions">
              <button type="button" onClick={() => setMaterialsGroup(group.id)}>Materials</button>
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
        <form className="auth-form" onSubmit={event => run(event, async () => {
          const group = await api<StudyGroup>("/groups", "POST", { name: groupName.trim() });
          setGroups(previous => [...previous, group]);
          setInviteGroup(group.id);
          setInviteLink("");
          setGroupName("");
          setNotice("Study group created.");
        })}>
          <h3>Create a study group</h3>
          <label>Group name
            <input required value={groupName} maxLength={120} onChange={event => setGroupName(event.target.value)} />
          </label>
          <button disabled={busy || !groupName.trim()}>Create study group</button>
        </form>
        {owned.length > 0 && (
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
            <label>Your study group
              <select value={selectedGroup} onChange={event => {
                setInviteGroup(event.target.value);
                setInviteLink("");
              }}>
                {owned.map(group => <option value={group.id} key={group.id}>{group.name}</option>)}
              </select>
            </label>
            <label>Invitee’s email (optional)
              <input type="email" maxLength={254} value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} />
            </label>
            <p>{inviteEmail.trim() ? "The recipient must verify this email to join." : "Anyone with this link can use it once."} Links expire after seven days.</p>
            <button disabled={busy}>Create invite link</button>
            {inviteLink && <label>Invitation link<input readOnly value={inviteLink} onFocus={event => event.target.select()} /></label>}
          </form>
        )}
      </div>
      {inviteToken && (
        <form className="auth-form" onSubmit={event => run(event, joinInvite)}>
          <h3>Study group invitation</h3>
          <button disabled={busy}>Join study group</button>
        </form>
      )}
      {joinId && <form className="auth-form" onSubmit={event => run(event, joinInvite)}>
        <h3>Accept an invitation</h3>
        <label>Group ID
          <input required value={joinId} onChange={event => setJoinId(event.target.value)} />
        </label>
        <button disabled={busy || !joinId.trim()}>Accept invitation</button>
      </form>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
