/* Pure data helpers for the avatar layer: per-pin progress derived from `MapInput`, and screen-space clustering. */
import type { MapInput, MapMember, MapTopic } from "../../../map/contract";

/** The engine draws at most this many pins (ui/Pins.ts CAPACITY). */
export const MAX_PINS = 256;

export interface PinModel {
  /** Identity: island + member id (the same person on two islands is two pins). */
  key: string;
  member: MapMember;
  /** Buildings of the island. */
  total: number;
  /** Completed buildings, in island order; unknown ids are dropped. */
  done: MapTopic[];
  /** Whole percent of the island's buildings completed. */
  percent: number;
  /** Chapters that can be read (generated, or done by the viewer). */
  available: number;
  /** Average over the available chapters of (100 if the member completed it, else their reading percent); null without any. */
  readingPercent: number | null;
  /** Chapters the member started and has not completed, most read first (percent 1..99). */
  partial: { topic: MapTopic; percent: number }[];
  /** The building the member stands on, or null for the arrival area / an unknown id. */
  last: MapTopic | null;
  islandTitle: string;
}

export const pinKey = (islandId: string, memberId: string) => `${islandId}\n${memberId}`;

export function buildPins(input: MapInput): PinModel[] {
  const islands = new Map(input.islands.map(island => [island.id, island]));
  const seen = new Set<string>();
  const pins: PinModel[] = [];
  for (const member of input.members) {
    const island = islands.get(member.islandId);
    const key = pinKey(member.islandId, member.id);
    if (!island || seen.has(key)) continue;
    seen.add(key);
    const completed = new Set(member.completedTopicIds);
    const done = island.topics.filter(topic => completed.has(topic.id));
    const total = island.topics.length;
    const readable = island.topics.filter(topic => topic.status === "generated" || topic.status === "done");
    const chapter = (topic: MapTopic) => completed.has(topic.id) ? 100 : member.reading?.[topic.id] ?? 0;
    const partial = readable.filter(topic => !completed.has(topic.id) && chapter(topic) > 0)
      .map(topic => ({ topic, percent: chapter(topic) })).sort((a, b) => b.percent - a.percent);
    pins.push({
      available: readable.length,
      readingPercent: readable.length ? Math.round(readable.reduce((sum, topic) => sum + chapter(topic), 0) / readable.length) : null,
      partial,
      key,
      member,
      total,
      done,
      percent: total === 0 ? 0 : Math.round((done.length / total) * 100),
      last: member.topicId === null ? null : island.topics.find(topic => topic.id === member.topicId) ?? null,
      islandTitle: island.title,
    });
    if (pins.length >= MAX_PINS) break;
  }
  return pins;
}

export interface Placed { key: string; x: number; y: number }

/** Greedy clusters: the first pin of a cluster is its leader; later pins within `radius` px of it join. Input order wins. */
export function cluster(items: readonly Placed[], radius: number): string[][] {
  const groups: { leader: Placed; keys: string[] }[] = [];
  for (const item of items) {
    const home = groups.find(g => Math.hypot(g.leader.x - item.x, g.leader.y - item.y) < radius);
    if (home) home.keys.push(item.key);
    else groups.push({ leader: item, keys: [item.key] });
  }
  return groups.map(g => g.keys);
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = Array.from(words[0])[0] ?? "?";
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] ?? "" : "";
  return (first + last).toUpperCase();
}

/** A stable colour per member id for the initials fallback (and nothing else). */
export function hueOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 360;
}
