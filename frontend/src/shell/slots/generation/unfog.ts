/* The "a topic just became generated" signal. Fired when the map data flips a topic from fogged/known to
 * generated, whoever started the job (this member, another member, another tab), so a transitions lane can hook
 * its animation in one place. */
import { useEffect, useRef } from "react";
import type { LevelStatus, MapInput } from "../../../map/contract";

export const unfogEventName = "tobiishi:unfog";

export interface UnfogDetail {
  islandId: string;
  topicId: string;
}

declare global {
  interface WindowEventMap { "tobiishi:unfog": CustomEvent<UnfogDetail> }
}

const unlit = (status: LevelStatus | undefined) => status === "fogged" || status === "known";

/**
 * Dispatches `tobiishi:unfog` on `window` (cancelable) for every topic whose status went from fogged/known to
 * generated between two inputs, and calls `onUnfog` for those nobody cancelled (the default highlight). The first
 * input only records the statuses; topics that are new in an input never count as unfogged.
 */
export function useUnfogSignal(input: MapInput, onUnfog: (detail: UnfogDetail) => void): void {
  const previous = useRef<Map<string, LevelStatus> | null>(null);
  const latest = useRef(onUnfog);
  latest.current = onUnfog;

  useEffect(() => {
    const next = new Map<string, LevelStatus>();
    const flipped: UnfogDetail[] = [];
    for (const island of input.islands) {
      for (const topic of island.topics) {
        const key = `${island.id}/${topic.id}`;
        next.set(key, topic.status);
        if (previous.current && unlit(previous.current.get(key)) && (topic.status === "generated" || topic.status === "done")) {
          flipped.push({ islandId: island.id, topicId: topic.id });
        }
      }
    }
    previous.current = next;
    for (const detail of flipped) {
      const proceed = window.dispatchEvent(new CustomEvent<UnfogDetail>(unfogEventName, { detail, cancelable: true }));
      if (proceed) latest.current(detail);
    }
  }, [input]);
}
