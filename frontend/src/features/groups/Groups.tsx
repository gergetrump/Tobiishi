import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import GroupMembers from "./GroupMembers";

type StudyGroup = { id: string; name: string; owner_sub: string };

export default function Groups({ subject, inviteToken, clearInvite }: {
  subject: string;
  inviteToken: string;
  clearInvite: () => void;
}) {
  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [groupName, setGroupName] = useState("");
  const [inviteGroup, setInviteGroup] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [joinId, setJoinId] = useState(() => new URLSearchParams(location.search).get("invite") ?? "");
  const [inviteLink, setInviteLink] = useState("");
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

  async function run(event: FormEvent, action: () => Promise<void>) {
    event.preventDefault();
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

  return (
    <section aria-labelledby="groups-title">
      <h2 id="groups-title">Study groups</h2>
      {groups.length ? (
        <ul>{groups.map(group => (
          <li key={group.id}>
            <strong>{group.name}</strong> ({group.owner_sub === subject ? "Owner" : "Member"})
            <GroupMembers groupId={group.id} subject={subject} />
          </li>
        ))}</ul>
      ) : <p>{busy ? "Loading groups…" : "No study groups to display."}</p>}
      <form className="auth-form" onSubmit={event => run(event, async () => {
        const group = await api<StudyGroup>("/groups", "POST", { name: groupName.trim() });
        setGroups(previous => [...previous, group]);
        setInviteGroup(group.id);
        setInviteLink("");
        setGroupName("");
        setNotice("Study group created.");
      })}>
        <label>New group name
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
      {inviteToken && (
        <form className="auth-form" onSubmit={event => run(event, async () => {
          const group = await api<StudyGroup>("/invites/accept", "POST", { token: inviteToken }, "id");
          setGroups(previous => previous.some(item => item.id === group.id) ? previous : [...previous, group]);
          clearInvite();
          const url = new URL(location.href);
          url.hash = "";
          history.replaceState(null, "", url);
          setNotice(`Joined ${group.name}.`);
        })}>
          <h3>Study group invitation</h3>
          <button disabled={busy}>Join study group</button>
        </form>
      )}
      {joinId && <form className="auth-form" onSubmit={event => run(event, async () => {
        await api(`/groups/${encodeURIComponent(joinId.trim())}/invites/accept`, "POST");
        await refresh();
        setJoinId("");
        const url = new URL(location.href);
        url.searchParams.delete("invite");
        history.replaceState(null, "", url);
        setNotice("Invitation accepted.");
      })}>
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
