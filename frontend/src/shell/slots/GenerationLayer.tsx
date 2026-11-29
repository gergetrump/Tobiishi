/* Slot owned by the generation lane: offer "Generate" on a `known` topic, show job progress, unfog on success.
 * Placeholder: listens for `topicSelect` and renders nothing. */
import type { MapApi } from "../../map";
import type { MapHandle, MapInput } from "../../map/contract";
import { useMapEvents } from "../useMapEvents";

export interface GenerationLayerProps {
  /** The mounted map; subscribe to `topicSelect` with `useMapEvents(handle, cb, ["topicSelect"])`. */
  handle: MapHandle;
  /** The data currently shown on the map. */
  input: MapInput;
  /** Data layer: `requestGeneration`, `getGenerationJob` (the real backend rejects with `NotImplementedInBackend`). */
  api: MapApi;
}

export default function GenerationLayer({ handle }: GenerationLayerProps) {
  useMapEvents(handle, () => {
    // The generation lane handles `event.islandId`, `event.topicId` and `event.status` here.
  }, ["topicSelect"]);
  return null;
}
