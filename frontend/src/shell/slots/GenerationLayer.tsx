/* Slot owned by the generation lane: offer "Generate" on a `known` topic, track jobs, unfog on success, open lessons.
 * Flow and data requirements: docs/generation-flow.md. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { MapApi } from "../../map";
import type { MapHandle, MapInput } from "../../map/contract";
import { useMapEvents } from "../useMapEvents";
import GenerationCard from "./generation/GenerationCard";
import JobChips from "./generation/JobChips";
import { openLesson } from "./generation/openLesson";
import { unfogEventName, useUnfogSignal, type UnfogDetail } from "./generation/unfog";
import { isActive, jobKey, useGenerationJobs, type TrackedJob } from "./generation/useGenerationJobs";
import { useTopicAnchor } from "./generation/useTopicAnchor";
import "./generation/generation.css";

export interface GenerationLayerProps {
  /** The mounted map; subscribe to `topicSelect` with `useMapEvents(handle, cb, ["topicSelect"])`. */
  handle: MapHandle;
  /** The data currently shown on the map. */
  input: MapInput;
  /** Data layer: `requestGeneration`, `getGenerationJob` (the real backend rejects with `NotImplementedInBackend`). */
  api: MapApi;
}

type Target = { islandId: string; topicId: string };

/** Finished chips go away on their own after this long; failed ones stay until dismissed or retried. */
const readyChipMs = 8000;
const highlightMs = 1600;

export default function GenerationLayer({ handle, input, api }: GenerationLayerProps) {
  const { jobs, start, settle, dismiss } = useGenerationJobs(api);
  const [open, setOpen] = useState<Target | null>(null);
  const [highlights, setHighlights] = useState<Array<UnfogDetail & { id: number }>>([]);
  const nextHighlight = useRef(1);

  const island = open ? input.islands.find(item => item.id === open.islandId) : undefined;
  const topic = open ? island?.topics.find(item => item.id === open.topicId) : undefined;

  const close = useCallback(() => setOpen(null), []);

  /** Opens the lesson, or the card's "ready" view when no lesson page exists for the topic yet. */
  const showLesson = useCallback((target: Target) => {
    if (!openLesson(target.islandId, target.topicId)) setOpen(target);
  }, []);

  useMapEvents(handle, event => {
    if (event.type === "topicSelect") {
      // The engine's own card covers generated topics (its button emits `topicOpen`); this card is for `known` ones.
      if (event.status === "known") setOpen({ islandId: event.islandId, topicId: event.topicId });
      else setOpen(null);
    } else if (event.type === "topicOpen") {
      showLesson({ islandId: event.islandId, topicId: event.topicId });
    } else if (event.type === "islandSelect") {
      setOpen(current => current && current.islandId !== event.islandId ? null : current);
    }
  }, ["topicSelect", "topicOpen", "islandSelect"]);

  // The topic disappeared (removed from the course, island left): close its card.
  useEffect(() => {
    if (open && !topic) setOpen(null);
  }, [open, topic]);

  // Escape closes the card (without stopping the event, so the shell's own Escape handling still runs).
  useEffect(() => {
    if (!open) return;
    // While a page covers the map the shell makes it inert: Escape then belongs to that page.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector(".shell-map[inert]")) setOpen(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // The map data is the truth: once a topic shows as generated (new data arrived before the last poll), its job is done.
  useEffect(() => {
    for (const job of Object.values(jobs)) {
      if (!isActive(job) || job.phase === "requesting") continue;
      const status = input.islands.find(item => item.id === job.islandId)?.topics.find(item => item.id === job.topicId)?.status;
      if (status === "generated" || status === "done") settle(job.key);
    }
  }, [jobs, input, settle]);

  // "Not available" is an answer for the card only; it never becomes a chip that outlives the card.
  useEffect(() => {
    for (const job of Object.values(jobs)) {
      if (job.phase === "unavailable" && (!open || jobKey(open.islandId, open.topicId) !== job.key)) dismiss(job.key);
    }
  }, [jobs, open, dismiss]);

  // Ready chips go away after a while; the topic itself now shows as generated on the map.
  useEffect(() => {
    const ready = Object.values(jobs).filter(job => job.phase === "succeeded");
    if (!ready.length) return;
    const timers = ready.map(job => window.setTimeout(() => dismiss(job.key), Math.max(0, job.changedAt + readyChipMs - Date.now())));
    return () => timers.forEach(id => window.clearTimeout(id));
  }, [jobs, dismiss]);

  // The topic just unfogged: its card steps aside so the building pop and the regrowth stay visible. The job's
  // "Ready" chip remains (it reopens the card); keyboard focus that was inside the card moves to that chip.
  useEffect(() => {
    const onUnfog = (event: CustomEvent<UnfogDetail>) => {
      const { islandId, topicId } = event.detail ?? {};
      const inCard = Boolean(document.activeElement?.closest(".gen-card"));
      setOpen(current => current && current.islandId === islandId && current.topicId === topicId ? null : current);
      if (inCard && typeof islandId === "string" && typeof topicId === "string") {
        requestAnimationFrame(() => {
          if (document.activeElement && document.activeElement !== document.body) return;
          document.querySelector<HTMLButtonElement>(`.gen-chip[data-job="${CSS.escape(jobKey(islandId, topicId))}"] .gen-chip-main`)?.focus();
        });
      }
    };
    window.addEventListener(unfogEventName, onUnfog);
    return () => window.removeEventListener(unfogEventName, onUnfog);
  }, []);

  useUnfogSignal(input, detail => {
    const id = nextHighlight.current++;
    setHighlights(current => [...current, { ...detail, id }]);
    window.setTimeout(() => setHighlights(current => current.filter(item => item.id !== id)), highlightMs);
  });

  const generate = () => {
    if (open && topic) void start(open.islandId, open.topicId, topic.title);
  };

  const showJob = (job: TrackedJob) => {
    handle.flyToTopic(job.islandId, job.topicId);
    setOpen({ islandId: job.islandId, topicId: job.topicId });
  };

  const chipJobs = Object.values(jobs).filter(job => job.phase !== "unavailable");
  const openJob = open ? jobs[jobKey(open.islandId, open.topicId)] : undefined;

  return (
    <>
      {highlights.map(item => <UnfogHighlight key={item.id} handle={handle} target={item} />)}
      {open && island && topic && (
        <GenerationCard
          key={jobKey(open.islandId, open.topicId)}
          handle={handle}
          islandId={island.id}
          islandTitle={island.title}
          topic={topic}
          job={openJob}
          onGenerate={generate}
          onOpenLesson={() => showLesson(open)}
          onClose={close}
        />
      )}
      <JobChips
        jobs={chipJobs}
        input={input}
        onShow={showJob}
        onDismiss={job => { if (!isActive(job)) dismiss(job.key); }}
      />
    </>
  );
}

/** Default unfog visual: a soft ring that widens once around the building (a static glow with reduced motion). */
function UnfogHighlight({ handle, target }: { handle: MapHandle; target: Target }) {
  const ring = useRef<HTMLSpanElement>(null);
  useTopicAnchor(handle, target, ring, "center");
  // The anchor carries the position; the ring inside animates its own scale (a scale on the anchor would scale the offset).
  return <span ref={ring} className="gen-unfog-anchor" aria-hidden="true"><span className="gen-unfog" /></span>;
}
