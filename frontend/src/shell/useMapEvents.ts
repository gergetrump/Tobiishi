import { useEffect, useRef } from "react";
import type { MapEvent, MapHandle } from "../map/contract";

/**
 * Event bus of the map screen: subscribes `callback` to every event of the mounted map (`islandSelect`, `topicOpen`,
 * `topicSelect`, `memberHover`, `memberSelect`, `ready`) and unsubscribes on unmount or when the map is remounted.
 * The latest `callback` is always used, so it may be an inline function. Pass `types` to receive only some events.
 */
export function useMapEvents<T extends MapEvent["type"] = MapEvent["type"]>(
  handle: MapHandle | null | undefined,
  callback: (event: Extract<MapEvent, { type: T }>) => void,
  types?: readonly T[],
): void {
  const latest = useRef(callback);
  latest.current = callback;
  const filter = types?.join(",");

  useEffect(() => {
    if (!handle) return;
    const wanted = filter ? new Set(filter.split(",")) : null;
    return handle.on(event => {
      if (!wanted || wanted.has(event.type)) latest.current(event as Extract<MapEvent, { type: T }>);
    });
  }, [handle, filter]);
}
