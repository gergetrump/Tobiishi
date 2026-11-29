/* Slot owned by the drop-zone lane: drag a PDF onto an island to upload it (`handle.islandAtPoint`,
 * `handle.setDragTarget`, `api.uploadMaterial`). Placeholder: renders nothing. */
import type { MapApi } from "../../map";
import type { MapHandle, MapInput } from "../../map/contract";

export interface DropZoneLayerProps {
  /** The mounted map: `islandAtPoint(clientX, clientY)` and `setDragTarget(islandId | null)`. */
  handle: MapHandle;
  /** The data currently shown on the map. */
  input: MapInput;
  /** Data layer; a successful upload pushes a fresh `MapInput` through `api.subscribe`, the map updates itself. */
  api: MapApi;
}

export default function DropZoneLayer(_props: DropZoneLayerProps) {
  return null;
}
