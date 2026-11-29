/* Data boundary between the React app and the hex map engine. Semantics: docs/map-contract.md.
 * The engine keeps an identical copy (src/studymap-lab/f-isles/mountTypes.ts); change both together. */

export type LevelStatus = 'fogged' | 'known' | 'generated' | 'done';
// fogged = probably exists, nothing generated; known = material uploaded/outline exists, not generated; generated = content exists; done = completed by the current user

export interface MapTopic { id: string; title: string; kind: 'topic' | 'exercise'; status: LevelStatus;
  progress?: { reading: number; answered: number; total: number; firstTry: number; done: boolean } }

export interface MapIsland { id: string; title: string; topics: MapTopic[] }          // island == study group == course

export interface MapMember { id: string; name: string; avatarUrl?: string; islandId: string; topicId: string | null; completedTopicIds: string[] }

export interface MapInput { islands: MapIsland[]; members: MapMember[]; selectedIslandId?: string; interactive?: boolean; seed?: number }
