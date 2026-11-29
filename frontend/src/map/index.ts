/* Entry point for the map data layer: `createMapApi()` returns the backend client, or in dev builds only the offline
 * mock with `?mock=1` or `VITE_MAP_API=mock`. In a production build `import.meta.env.DEV` is `false`, so the mock
 * branch and its dynamic import are removed and the mock module is never emitted. */
import type { MapApi } from "./api";
import { createRealMapApi } from "./realApi";

export * from "./api";
export { createRealMapApi } from "./realApi";
export { isSafeCommunityEntry } from "./community";

/** The offline mock is wanted: a dev build and `?mock=1` (or `VITE_MAP_API=mock`). Always false in production. */
export function wantsMockMapApi(search = typeof location === "undefined" ? "" : location.search): boolean {
  if (!import.meta.env.DEV) return false;
  return new URLSearchParams(search).get("mock") === "1" || import.meta.env.VITE_MAP_API === "mock";
}

/** A `MapApi` that loads the mock module on first use, so the module stays out of production bundles. */
function lazyMockMapApi(): MapApi {
  const mock = import("./mockApi").then(module => module.createMockMapApi());
  return {
    mode: "mock",
    currentUserId: () => mock.then(api => api.currentUserId()),
    loadMap: () => mock.then(api => api.loadMap()),
    subscribe(listener) {
      let unsubscribe: (() => void) | undefined;
      let stopped = false;
      void mock.then(api => { if (!stopped) unsubscribe = api.subscribe(listener); });
      return () => { stopped = true; unsubscribe?.(); };
    },
    listMaterials: (...args) => mock.then(api => api.listMaterials(...args)),
    uploadMaterial: (...args) => mock.then(api => api.uploadMaterial(...args)),
    requestGeneration: (...args) => mock.then(api => api.requestGeneration(...args)),
    getGenerationJob: (...args) => mock.then(api => api.getGenerationJob(...args)),
    getTopicLesson: (...args) => mock.then(api => api.getTopicLesson(...args)),
    markComplete: (...args) => mock.then(api => api.markComplete(...args)),
    setReadingProgress: (...args) => mock.then(api => api.setReadingProgress(...args)),
    getProfile: () => mock.then(api => api.getProfile()),
    putProfile: (...args) => mock.then(api => api.putProfile(...args)),
    listGroups: () => mock.then(api => api.listGroups()),
    createGroup: (...args) => mock.then(api => api.createGroup(...args)),
    listPublicGroups: () => mock.then(api => api.listPublicGroups()),
    joinPublicGroup: (...args) => mock.then(api => api.joinPublicGroup(...args)),
    leaveGroup: (...args) => mock.then(api => api.leaveGroup(...args)),
    deleteGroup: (...args) => mock.then(api => api.deleteGroup(...args)),
    setGroupOpen: (...args) => mock.then(api => api.setGroupOpen(...args)),
    listCommunityDashboards: () => mock.then(api => api.listCommunityDashboards()),
    acceptInvite: (...args) => mock.then(api => api.acceptInvite(...args)),
  };
}

/** A new API for one signed-in session. Create it once per session (the shell does) and hand it to every panel, so
 * they share subscriptions, and so a second user in the same tab never sees the first user's identity. */
export function createMapApi(options: { subject?: string } = {}): MapApi {
  if (import.meta.env.DEV && wantsMockMapApi()) return lazyMockMapApi();
  const { subject } = options;
  return createRealMapApi(subject ? { getSubject: () => Promise.resolve(subject) } : {});
}
