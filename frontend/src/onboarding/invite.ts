/* Invitation links and codes, with the same rules as the study-group screens (features/groups/Groups.tsx). */
import { api as request } from "../api/client";
import type { MapApi, StudyGroup } from "../map";

export interface PendingInvite {
  /** What to put in the join field: a code, or a link when only a group id is known. */
  value: string;
}

/** The invitation the user arrived with (`#invite=<token>`, or the older `?invite=<id>` link), if any. */
export function pendingInvite(): PendingInvite | null {
  const token = new URLSearchParams(location.hash.slice(1)).get("invite");
  if (token) return { value: token };
  const id = new URLSearchParams(location.search).get("invite");
  return id ? { value: `${location.origin}/?invite=${encodeURIComponent(id)}` } : null;
}

/** Remove the invitation from the address bar once it has been used or dropped. */
export function clearInviteFromUrl() {
  const url = new URL(location.href);
  url.hash = "";
  url.searchParams.delete("invite");
  history.replaceState(null, "", url);
}

/** Accept a pasted link or code. Throws with the message to show. */
export async function joinWithInvitation(api: MapApi, input: string): Promise<StudyGroup> {
  const value = input.trim();
  if (!value) throw new Error("Enter an invitation link or code.");
  if (/^https?:\/\//i.test(value)) {
    let link: URL;
    try { link = new URL(value); } catch { throw new Error("Enter an invitation link or code."); }
    const token = new URLSearchParams(link.hash.slice(1)).get("invite");
    const groupId = link.searchParams.get("invite");
    if (!token && !groupId) throw new Error("Enter an invitation link or code.");
    if (token) return api.acceptInvite(token);
    // Older links carry the group id; the mock has no such route and takes any value.
    if (api.mode === "mock") return api.acceptInvite(groupId!);
    await request(`/groups/${encodeURIComponent(groupId!)}/invites/accept`, "POST");
    const group = (await api.listGroups()).find(item => item.id === groupId);
    if (!group) throw new Error("This invitation could not be used. Ask for a new link.");
    return group;
  }
  return api.acceptInvite(value);
}
