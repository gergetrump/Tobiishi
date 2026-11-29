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

/** A new API for one signed-in session. Create it once per session (the shell does) and hand it to every panel, so
 * they share subscriptions, and so a second user in the same tab never sees the first user's identity. */
export function createMapApi(options: { subject?: string } = {}): MapApi {
  if (wantsMockMapApi()) return createMockMapApi();
  const { subject } = options;
  return createRealMapApi(subject ? { getSubject: () => Promise.resolve(subject) } : {});
}
