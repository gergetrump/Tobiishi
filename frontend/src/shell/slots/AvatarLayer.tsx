/* Slot owned by the avatars lane: member pins, name tags and hover cards anchored with `handle.projectToScreen`.
 * Placeholder: renders nothing (the engine draws its own pins). */
import type { MapHandle, MapInput } from "../../map/contract";

export interface AvatarLayerProps {
  /** The mounted map: `projectToScreen("member", id, islandId)`, `flyToMember`, events via `useMapEvents`. */
  handle: MapHandle;
  /** The data currently shown on the map (`input.members`). */
  input: MapInput;
}

export default function AvatarLayer(_props: AvatarLayerProps) {
  return null;
}
