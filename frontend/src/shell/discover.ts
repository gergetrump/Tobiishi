/* Data of the map-native Discover mode: public groups (and the user's own groups) as small islands for the engine.
 * Island ids are prefixed so every own island sinks and the public ones rise as new pieces. */
import type { MapInput, PublicGroup } from "../map";

export interface DiscoverGroup {
  id: string;
  name: string;
  description: string | null;
  /** Null when the backend does not tell (an own group that is not public). */
  memberCount: number | null;
  joined: boolean;
  /** Not in the public list: after leaving it disappears from the mode. */
  ownOnly?: boolean;
}

export const discoverIslandId = (groupId: string) => `discover:${groupId}`;

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Public groups plus the user's own groups that are not public, in one list. */
export function discoverGroups(publicGroups: readonly PublicGroup[], own: MapInput | undefined): DiscoverGroup[] {
  const listed = new Set(publicGroups.map(group => group.id));
  const ownOnly = (own?.islands ?? []).filter(island => !listed.has(island.id))
    .map((island): DiscoverGroup => ({ id: island.id, name: island.title, description: null, memberCount: null, joined: true, ownOnly: true }));
  return [...publicGroups.map((group): DiscoverGroup => ({ ...group })), ...ownOnly];
}

/** Small islands (2 to 4 topics from the group id), all topics enterable-looking, no members, no fog. */
export function discoverInput(groups: readonly DiscoverGroup[]): MapInput {
  return {
    islands: groups.map(group => ({
      id: discoverIslandId(group.id),
      title: group.name,
      topics: Array.from({ length: 2 + (hash(group.id) % 3) }, (_, index) => ({
        id: `d${index}`, title: "Study group", kind: "topic" as const, status: "generated" as const,
      })),
    })),
    members: [],
    interactive: false,
  };
}
