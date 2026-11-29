/* Animation hooks between screens. Screens call these at the moment they change; each hook resolves when the
 * animation is done. The defaults are instant, so every flow works without animation.
 * Owners: the transitions lane replaces the defaults (setTransitions); the onboarding, shell and generation code only
 * call them and never implement animation themselves. */
import type { MapHandle, MountOptions } from "../studymap-lab/f-isles/mountTypes";

export interface TransitionHooks {
  /** Onboarding finished: take the hero scene away and reveal the map. `hero` is destroyed by the hook. */
  heroToMap(hero: { destroy(): void } | null): Promise<void>;
  /** The map screen is being covered by the settings page. */
  mapToSettings(handle: MapHandle | null): Promise<void>;
  /** The settings page closed and the map is shown again. */
  settingsToMap(handle: MapHandle | null): Promise<void>;
  /** A topic changed from known to generated (building unfogs, vegetation can grow). */
  unfog(handle: MapHandle | null, islandId: string, topicId: string): Promise<void>;
  /** Extra `mountMap` options for the map that is about to mount (e.g. the rising entrance after `heroToMap`). */
  mapMountOptions(): MountOptions;
  /**
   * The map screen mounted `handle`, or knows no map will show (null: error or empty state). Returns the cleanup
   * the map screen calls when that map goes away.
   */
  mapMounted(handle: MapHandle | null): () => void;
}

const instant = async () => {};

export const transitions: TransitionHooks = {
  heroToMap: async hero => { hero?.destroy(); },
  mapToSettings: instant,
  settingsToMap: instant,
  unfog: instant,
  mapMountOptions: () => ({}),
  mapMounted: () => () => {},
};

/** Replace some or all hooks; hooks not given keep their current implementation. */
export function setTransitions(next: Partial<TransitionHooks>): void {
  Object.assign(transitions, next);
}
