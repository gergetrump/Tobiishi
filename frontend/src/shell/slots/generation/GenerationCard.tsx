/* Card anchored above a topic: offer generation of a `known` topic, show the job, open the lesson when ready. */
import { useRef } from "react";
import type { MapHandle, MapTopic } from "../../../map/contract";
import type { TrackedJob } from "./useGenerationJobs";
import { useTopicAnchor } from "./useTopicAnchor";

export interface GenerationCardProps {
  handle: MapHandle;
  islandId: string;
  islandTitle: string;
  topic: MapTopic;
  job: TrackedJob | undefined;
  /** False when the server cannot generate yet (the real backend): the card then only explains, with no button. */
  canGenerate: boolean;
  onGenerate(): void;
  onOpenLesson(): void;
  onClose(): void;
}

type View =
  | { kind: "offer" }
  | { kind: "requesting" }
  | { kind: "queued" }
  | { kind: "running"; progress?: number }
  | { kind: "ready" }
  | { kind: "failed"; error: string }
  | { kind: "unavailable" };

function viewOf(topic: MapTopic, job: TrackedJob | undefined): View {
  // The map data is the truth for "generated", whoever generated it.
  if (topic.status === "generated" || topic.status === "done") return { kind: "ready" };
  switch (job?.phase) {
    case "requesting": return { kind: "requesting" };
    case "queued": return { kind: "queued" };
    case "running": return { kind: "running", progress: job.progress };
    // Succeeded but the map has not caught up yet: still "finishing" until the new data arrives.
    case "succeeded": return { kind: "running", progress: 1 };
    case "failed": return { kind: "failed", error: job.error || "Something went wrong while generating." };
    case "unavailable": return { kind: "unavailable" };
    default: return { kind: "offer" };
  }
}

export default function GenerationCard({ handle, islandId, islandTitle, topic, job, canGenerate, onGenerate, onOpenLesson, onClose }: GenerationCardProps) {
  const card = useRef<HTMLElement>(null);
  useTopicAnchor(handle, { islandId, topicId: topic.id }, card, "above");
  const view = viewOf(topic, job);
  const busy = view.kind === "requesting" || view.kind === "queued" || view.kind === "running";
  const percent = view.kind === "running" && typeof view.progress === "number" ? Math.round(view.progress * 100) : null;

  let status: string;
  switch (view.kind) {
    case "offer": status = canGenerate ? "Material is ready, this section has not been generated yet." : "Material is ready. This section can be generated once the server supports it."; break;
    case "requesting": status = "Starting generation…"; break;
    case "queued": status = "Waiting for a free generator…"; break;
    case "running": status = percent === null ? "Generating this section…" : percent >= 100 ? "Finishing up…" : `Generating this section… ${percent} %`; break;
    case "ready": status = "This section is ready."; break;
    case "failed": status = `Generation failed. ${view.error}`; break;
    case "unavailable": status = "Generation isn't available on the server yet."; break;
  }

  return (
    <section ref={card} className="gen-card" aria-label={`${topic.title}: generation`} data-interactive data-view={view.kind}>
      <button type="button" className="gen-close" aria-label="Close" title="Close" onClick={onClose}>×</button>
      <p className="gen-meta">{islandTitle} · {topic.kind === "exercise" ? "Exercise" : "Topic"}</p>
      <h2 className="gen-title">{topic.title}</h2>
      <p className="gen-status" role="status" aria-live="polite">{status}</p>
      {busy && (
        <div className="gen-track" role="progressbar" aria-label="Generation progress"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
          <i style={percent === null ? undefined : { width: `${Math.max(4, percent)}%` }} data-indeterminate={percent === null || undefined} />
        </div>
      )}
      {view.kind === "unavailable" && (
        <p className="gen-note">Your uploaded material is kept. This section can be generated once the server supports it.</p>
      )}
      {((view.kind === "offer" && canGenerate) || busy) && (
        <>
          <button type="button" className="gen-primary" onClick={onGenerate} disabled={busy}>
            {busy ? "Generating…" : "Generate this section"}
          </button>
          <p className="gen-note">
            {busy ? "You can close this card and keep exploring; progress stays at the top of the map."
              : "Anyone in the group can start it. Everyone sees the result."}
          </p>
        </>
      )}
      {view.kind === "failed" && canGenerate && (
        <button type="button" className="gen-primary" onClick={onGenerate}>Try again</button>
      )}
      {view.kind === "ready" && (
        <button type="button" className="gen-primary" onClick={onOpenLesson}>Open lesson</button>
      )}
    </section>
  );
}
