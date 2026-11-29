import { useState } from "react";
import { api } from "../../api/client";
import placeholder from "../../assets/default-avatar.png";

export type Member = {
  id: string;
  display_name: string | null;
  picture: string | null;
  is_owner: boolean;
  last_topic_id?: string | null;
};
export type MemberPage = { members: Member[]; next_cursor: string | null };

export default function GroupMembers({ groupId, subject }: { groupId: string; subject: string }) {
  const [page, setPage] = useState<MemberPage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(after?: string) {
    setBusy(true);
    setError("");
    try {
      const query = after ? `?after=${encodeURIComponent(after)}` : "";
      const next = await api<MemberPage>(`/groups/${groupId}/members${query}`);
      setPage(previous => after && previous
        ? { ...next, members: [...previous.members, ...next.members] }
        : next);
    } catch (failure) {
      if (!after) setPage(undefined);
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details onToggle={event => {
      if (event.currentTarget.open && !busy) void load();
    }}>
      <summary>Members</summary>
      {busy && <p role="status">Loading members…</p>}
      {error && <p role="alert">{error}</p>}
      {page && (
        <>
          <ul className="group-members">
            {page.members.map(member => (
              <li key={member.id}>
                <img src={member.picture?.startsWith("data:image/jpeg;base64,") ? member.picture : placeholder}
                  alt="" width={40} height={40} />
                {member.display_name?.trim() || "Study group member"}
                {member.id === subject ? " (you)" : ""}
                {member.is_owner ? " · Owner" : ""}
              </li>
            ))}
          </ul>
          {page.next_cursor && (
            <button type="button" disabled={busy} onClick={() => void load(page.next_cursor!)}>Show more</button>
          )}
        </>
      )}
      <button type="button" disabled={busy} onClick={() => void load()}>Refresh members</button>
    </details>
  );
}
