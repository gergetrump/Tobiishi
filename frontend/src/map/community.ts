/* Community-published standalone dashboards: the manifest, and the checks applied before anything is shown or loaded.
 * The manifest is a static same-origin file; any failure means "no community ships", never an error for the person. */

export interface CommunityDashboard {
  id: string;
  title: string;
  description: string;
  /** Name of the course (island) whose ship this is; compared case-insensitively and trimmed. */
  course: string;
  author: string;
  status: string;
  /** Path of the dashboard page, always under `/community/` (see `isSafeCommunityEntry`). */
  entry: string;
  version: string;
  /** Inline page shown instead of `entry` by the offline mock only; the real client never sets it. */
  srcDoc?: string;
}

export const COMMUNITY_MANIFEST_PATH = "/community/manifest.json";

/** An entry is usable only as a same-origin path under `/community/`: no scheme, no protocol-relative start, no `..`, no backslash or control character. */
export function isSafeCommunityEntry(entry: unknown): entry is string {
  if (typeof entry !== "string" || !entry.startsWith("/community/") || entry.length > 300) return false;
  if (entry.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(entry)) return false;
  let decoded = entry;
  try { decoded = decodeURIComponent(entry); } catch { return false; }
  return !entry.includes("..") && !decoded.includes("..") && !decoded.includes("\\") && !/^[a-z][a-z0-9+.-]*:/i.test(entry);
}

const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

/** The dashboards of a manifest document that are well formed, with a safe entry and unique ids. Everything else is dropped. */
export function parseCommunityManifest(doc: unknown): CommunityDashboard[] {
  const list = (doc as { dashboards?: unknown } | null)?.dashboards;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: CommunityDashboard[] = [];
  for (const raw of list.slice(0, 50)) {
    const item = raw as Record<string, unknown> | null;
    if (!item || typeof item !== "object") continue;
    const id = text(item.id, 80), title = text(item.title, 120), course = text(item.course, 200);
    if (!id || !title || !course || seen.has(id) || !isSafeCommunityEntry(item.entry)) continue;
    seen.add(id);
    out.push({
      id, title, course, entry: item.entry,
      description: text(item.description, 600),
      author: text(item.author, 80) || "Community upload",
      status: text(item.status, 40) || "unreviewed",
      version: text(item.version, 40),
    });
  }
  return out;
}

/** Fetches the manifest; resolves to an empty list on any failure or after `timeoutMs`. */
export async function fetchCommunityManifest(timeoutMs = 4000): Promise<CommunityDashboard[]> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const response = await fetch(COMMUNITY_MANIFEST_PATH, { signal: abort.signal, credentials: "omit", headers: { Accept: "application/json" } });
    if (!response.ok || !/json/i.test(response.headers.get("content-type") ?? "")) return [];
    return parseCommunityManifest(await response.json());
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
