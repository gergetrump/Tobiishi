/* Data boundary between the React app and the hex map engine. Semantics: docs/map-contract.md.
 * The types live in one place, next to the engine, so the two sides cannot drift apart. */

export type {
  LevelStatus,
  MapTopic,
  MapIsland,
  MapMember,
  MapInput,
  MapEvent,
  MapHandle,
  MountOptions,
  CommunityShip,
} from "../studymap-lab/f-isles/mountTypes";
