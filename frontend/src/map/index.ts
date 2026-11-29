/* Entry point for the map data layer: `createMapApi()` returns the offline mock with `?mock=1` or
 * `VITE_MAP_API=mock`, otherwise the backend client. */
import type { MapApi } from "./api";
import { createMockMapApi } from "./mockApi";
import { createRealMapApi } from "./realApi";

export * from "./api";
export { createMockMapApi } from "./mockApi";
export { createRealMapApi } from "./realApi";

export function wantsMockMapApi(search = typeof location === "undefined" ? "" : location.search): boolean {
  return new URLSearchParams(search).get("mock") === "1" || import.meta.env?.VITE_MAP_API === "mock";
}

let shared: MapApi | undefined;

/** One shared instance per page, so the map and the panels see the same subscriptions. */
export function createMapApi(): MapApi {
  shared ??= wantsMockMapApi() ? createMockMapApi() : createRealMapApi();
  return shared;
}
