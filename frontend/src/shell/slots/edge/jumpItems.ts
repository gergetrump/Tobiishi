/* Pure data for the jump-to menu: turns the map input into sections of rows and applies the filter. */
import type { LevelStatus, MapInput, MapMember } from "../../../map/contract";
import { chapterPercent } from "../../../map/mapping";

export type JumpTarget =
  | { kind: "island"; islandId: string }
  | { kind: "topic"; islandId: string; topicId: string }
  | { kind: "member"; memberId: string; islandId: string };

export interface JumpRow {
  key: string;
  label: string;
  /** Secondary line (course of a friend, or the course of "my position"). */
  hint?: string;
  target: JumpTarget;
  /** Topic rows: how far along the topic is; island rows: undefined. */
  status?: LevelStatus;
  /** Topic rows of a chapter the user has started and not completed: reading percent 1..99. */
  percent?: number;
  /** Topic rows are indented under their course. */
  depth: 0 | 1;
  member?: MapMember;
}

export interface JumpSection { key: string; title: string; rows: JumpRow[] }

/** The user's most recent completed topic (last entry of `completedTopicIds`), else the topic they stand on, else their first island. */
export function myPosition(input: MapInput, userId: string | undefined): JumpRow | undefined {
  const mine = userId ? input.members.filter(m => m.id === userId) : [];
  const island = (id: string) => input.islands.find(i => i.id === id);
  const topicTitle = (islandId: string, topicId: string) => island(islandId)?.topics.find(t => t.id === topicId)?.title;
  for (const m of mine) {
    const last = m.completedTopicIds[m.completedTopicIds.length - 1];
    const title = last && topicTitle(m.islandId, last);
    if (last && title) {
      return { key: "pos", label: title, hint: island(m.islandId)?.title, depth: 0, status: "done", target: { kind: "topic", islandId: m.islandId, topicId: last } };
    }
  }
  for (const m of mine) {
    const title = m.topicId && topicTitle(m.islandId, m.topicId);
    if (m.topicId && title) {
      return { key: "pos", label: title, hint: island(m.islandId)?.title, depth: 0, target: { kind: "topic", islandId: m.islandId, topicId: m.topicId } };
    }
  }
  const first = mine.map(m => island(m.islandId)).find(Boolean) ?? input.islands[0];
  return first ? { key: "pos", label: first.title, depth: 0, target: { kind: "island", islandId: first.id } } : undefined;
}

const has = (text: string, query: string) => text.toLocaleLowerCase().includes(query);

export function buildSections(input: MapInput, userId: string | undefined, rawQuery: string): JumpSection[] {
  const query = rawQuery.trim().toLocaleLowerCase();
  const sections: JumpSection[] = [];

  const pos = myPosition(input, userId);
  if (pos && (!query || has(pos.label, query) || has(pos.hint ?? "", query) || has("my position", query))) {
    sections.push({ key: "pos", title: "My position", rows: [pos] });
  }

  const courses: JumpRow[] = [];
  for (const island of input.islands) {
    const own = has(island.title, query);
    const topics = island.topics.filter(t => !query || own || has(t.title, query));
    if (query && !own && topics.length === 0) continue;
    courses.push({ key: `i:${island.id}`, label: island.title, depth: 0, target: { kind: "island", islandId: island.id } });
    const me = userId ? input.members.find(m => m.islandId === island.id && m.id === userId) : undefined;
    for (const t of topics) {
      const percent = t.status === "generated" ? chapterPercent(t, me) : 0;
      courses.push({ key: `t:${island.id}:${t.id}`, label: t.title, depth: 1, status: t.status, ...(percent > 0 ? { percent } : {}),
        target: { kind: "topic", islandId: island.id, topicId: t.id } });
    }
  }
  if (courses.length) sections.push({ key: "courses", title: "My courses", rows: courses });

  const friends: JumpRow[] = [];
  const islandTitle = (id: string) => input.islands.find(i => i.id === id)?.title ?? "";
  for (const m of input.members) {
    if (m.id === userId) continue;
    if (query && !has(m.name, query) && !has(islandTitle(m.islandId), query)) continue;
    friends.push({ key: `m:${m.islandId}:${m.id}`, label: m.name, hint: islandTitle(m.islandId), depth: 0, member: m,
      target: { kind: "member", memberId: m.id, islandId: m.islandId } });
  }
  if (friends.length) sections.push({ key: "friends", title: "Friends", rows: friends });
  return sections;
}

export const STATUS_LABEL: Record<LevelStatus, string> = {
  fogged: "not generated yet",
  known: "ready",
  generated: "generated",
  done: "done",
};
