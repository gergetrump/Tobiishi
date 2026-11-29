/* One row of small status chips, one per tracked job, so a job stays visible after its card is closed. */
import type { MapInput } from "../../../map/contract";
import { isActive, type TrackedJob } from "./useGenerationJobs";

export interface JobChipsProps {
  jobs: TrackedJob[];
  input: MapInput;
  onShow(job: TrackedJob): void;
  onDismiss(job: TrackedJob): void;
}

function label(job: TrackedJob, exists: boolean): string {
  if (!exists) return "Topic removed";
  switch (job.phase) {
    case "requesting":
    case "queued": return "Waiting";
    case "running": return typeof job.progress === "number" ? `${Math.round(job.progress * 100)} %` : "Generating";
    case "succeeded": return "Ready";
    case "failed": return "Failed";
    case "unavailable": return "Not available";
  }
}

export default function JobChips({ jobs, input, onShow, onDismiss }: JobChipsProps) {
  if (!jobs.length) return null;
  return (
    <ul className="gen-chips" aria-label="Generation jobs" aria-live="polite">
      {jobs.map(job => {
        const topic = input.islands.find(island => island.id === job.islandId)?.topics.find(item => item.id === job.topicId);
        const title = topic?.title ?? job.title;
        const state = label(job, Boolean(topic));
        return (
          <li key={job.key} className="gen-chip" data-phase={job.phase} data-job={job.key}>
            <button type="button" className="gen-chip-main" onClick={() => onShow(job)} disabled={!topic}
              title={`${title}: ${state}`} aria-label={`${title}: ${state}. Show on the map`}>
              <span className="gen-dot" aria-hidden="true" />
              <span className="gen-chip-title">{title}</span>
              <span className="gen-chip-state">{state}</span>
            </button>
            {!isActive(job) && (
              <button type="button" className="gen-chip-x" aria-label={`Dismiss ${title}`} title="Dismiss" onClick={() => onDismiss(job)}>×</button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
