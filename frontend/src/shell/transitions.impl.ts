/* The screen transitions (see transitions.ts for the seam). Importing this module installs them.
 *
 * - heroToMap: the landing islands sink, a sea-coloured hexagon wipe covers the screen, the hero is destroyed and the
 *   next map mount uses the rising entrance; the cover goes as soon as that map has mounted (or the map screen shows
 *   an error or empty state instead). The two renderers never run at the same time.
 * - mapToSettings / settingsToMap: the islands dip under the page and come back (`MapHandle.dip`).
 * - unfog: the building pops, the land around it grows back in (`MapHandle.celebrateTopic`); also run for every
 *   `tobiishi:unfog` window event ({ detail: { islandId, topicId } }) while a map is mounted.
 * Reduced motion: the engine skips its motion and the cover fades. */
import type { MapHandle } from "../studymap-lab/f-isles/mountTypes";
import { showCover, type Cover } from "./transitionCover";
import { setTransitions, transitions } from "./transitions";

export const UNFOG_EVENT = "tobiishi:unfog";

/** Longest the cover waits for a map before it gets out of the way (a cold WebGL2 start can take this long). */
const COVER_TIMEOUT_MS = 60_000;

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The next map mount rises from the sea (set by heroToMap, used up by mapMounted). */
let riseNext = false;
let cover: Cover | null = null;
let coverTimer = 0;

function dropCover() {
  window.clearTimeout(coverTimer);
  const c = cover;
  cover = null;
  return c ? c.hide() : Promise.resolve();
}

setTransitions({
  async heroToMap(hero) {
    if (!hero) return;
    const reduced = reducedMotion();
    const leaving = hero as { destroy(): void; sinkAway?(): Promise<void> };
    try {
      await leaving.sinkAway?.();
    } catch {
      // the scene may already be gone; destroy below is safe either way
    }
    void dropCover();
    const next = showCover(reduced);
    cover = next;
    await next.shown;
    hero.destroy();
    riseNext = true;
    if (cover !== next) return;
    next.waiting("Raising your islands…");
    coverTimer = window.setTimeout(() => { if (cover === next) void dropCover(); }, COVER_TIMEOUT_MS);
  },

  async mapToSettings(handle) {
    await handle?.dip?.(true);
  },

  async settingsToMap(handle) {
    await handle?.dip?.(false);
  },

  async unfog(handle, islandId, topicId) {
    await handle?.celebrateTopic?.(islandId, topicId);
  },

  mapMountOptions() {
    return riseNext ? { entrance: "rise" } : {};
  },

  mapMounted(handle: MapHandle | null) {
    riseNext = false;
    void dropCover();
    if (!handle) return () => {};
    const onUnfog = (e: Event) => {
      const detail = (e as CustomEvent<{ islandId?: unknown; topicId?: unknown }>).detail;
      if (typeof detail?.islandId !== "string" || typeof detail.topicId !== "string") return;
      void transitions.unfog(handle, detail.islandId, detail.topicId);
    };
    window.addEventListener(UNFOG_EVENT, onUnfog);
    return () => window.removeEventListener(UNFOG_EVENT, onUnfog);
  },
});
