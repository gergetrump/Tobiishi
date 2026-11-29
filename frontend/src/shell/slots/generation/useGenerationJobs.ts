/* Client-side tracking of generation jobs: start (or attach to) a job, poll it with backoff until it ends.
 * Jobs live as long as the map screen, independent of the card, so closing the card never stops one. */
import { useCallback, useEffect, useRef, useState } from "react";
import { isNotImplementedInBackend, type GenerationJob, type MapApi } from "../../../map";

export type JobPhase = "requesting" | "queued" | "running" | "succeeded" | "failed" | "unavailable";

export interface TrackedJob {
  /** `${islandId}/${topicId}`: at most one tracked job per topic. */
  key: string;
  islandId: string;
  topicId: string;
  /** Title when the job started, so the chip still has a name if the topic disappears. */
  title: string;
  phase: JobPhase;
  jobId?: string;
  progress?: number;
  error?: string;
  /** When the phase last changed (ms), for auto-dismissing finished chips. */
  changedAt: number;
}

/** Polling backoff: quick at first (a job may finish in seconds), then calmer. */
const firstDelayMs = 700;
const maxDelayMs = 5000;
const backoff = 1.5;
/** Consecutive polling errors before the job is shown as failed. */
const maxPollErrors = 4;

/** A job that still runs (or is being requested): the topic's button stays disabled and the chip stays. */
export const isActive = (job: TrackedJob | undefined) =>
  job !== undefined && (job.phase === "requesting" || job.phase === "queued" || job.phase === "running");

export const jobKey =(islandId: string, topicId: string) => `${islandId}/${topicId}`;

function message(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function phaseOf(job: GenerationJob): JobPhase {
  return job.status;
}

export function useGenerationJobs(api: MapApi) {
  const [jobs, setJobs] = useState<Record<string, TrackedJob>>({});
  /** The jobs as of the last render, for synchronous checks in callbacks (double clicks, two quick starts). */
  const latest = useRef(jobs);
  latest.current = jobs;
  const timers = useRef(new Map<string, number>());
  const alive = useRef(true);
  /** Bumped per start, so a stale poll loop of an earlier attempt stops itself. */
  const attempts = useRef(new Map<string, number>());

  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    return () => {
      alive.current = false;
      pending.forEach(id => window.clearTimeout(id));
      pending.clear();
    };
  }, [api]);

  const patch = useCallback((key: string, next: Partial<TrackedJob>) => {
    if (!alive.current) return;
    setJobs(current => {
      const job = current[key];
      if (!job) return current;
      const changedAt = next.phase && next.phase !== job.phase ? Date.now() : job.changedAt;
      return { ...current, [key]: { ...job, ...next, changedAt } };
    });
  }, []);

  const poll = useCallback((key: string, jobId: string, attempt: number, delay: number, errors: number) => {
    const id = window.setTimeout(async () => {
      timers.current.delete(key);
      if (!alive.current || attempts.current.get(key) !== attempt) return;
      try {
        const job = await api.getGenerationJob(jobId);
        if (!alive.current || attempts.current.get(key) !== attempt) return;
        const phase = phaseOf(job);
        patch(key, { phase, progress: job.progress, error: job.error });
        if (phase === "queued" || phase === "running") poll(key, jobId, attempt, Math.min(maxDelayMs, delay * backoff), 0);
      } catch (error) {
        if (!alive.current || attempts.current.get(key) !== attempt) return;
        if (isNotImplementedInBackend(error)) { patch(key, { phase: "unavailable" }); return; }
        if (errors + 1 >= maxPollErrors) {
          patch(key, { phase: "failed", error: `Lost track of the job: ${message(error, "no answer from the server")}.` });
          return;
        }
        poll(key, jobId, attempt, Math.min(maxDelayMs, delay * 2), errors + 1);
      }
    }, delay);
    timers.current.set(key, id);
  }, [api, patch]);

  /** Starts generation of a topic, or attaches to the job already running for it. No-op while one is tracked. */
  const start = useCallback(async (islandId: string, topicId: string, title: string) => {
    const key = jobKey(islandId, topicId);
    if (isActive(latest.current[key])) return;
    const attempt = (attempts.current.get(key) ?? 0) + 1;
    attempts.current.set(key, attempt);
    const fresh: TrackedJob = { key, islandId, topicId, title, phase: "requesting", changedAt: Date.now() };
    latest.current = { ...latest.current, [key]: fresh };
    setJobs(current => ({ ...current, [key]: fresh }));
    try {
      const job = await api.requestGeneration(islandId, topicId);
      if (!alive.current || attempts.current.get(key) !== attempt) return;
      const phase = phaseOf(job);
      patch(key, { phase, jobId: job.id, progress: job.progress, error: job.error });
      if (phase === "queued" || phase === "running") poll(key, job.id, attempt, firstDelayMs, 0);
    } catch (error) {
      if (!alive.current || attempts.current.get(key) !== attempt) return;
      if (isNotImplementedInBackend(error)) patch(key, { phase: "unavailable" });
      else patch(key, { phase: "failed", error: message(error, "The server did not accept the request.") });
    }
  }, [api, patch, poll]);

  /** The map already shows the topic as generated: the job is done, whatever the last poll said. Stops polling. */
  const settle = useCallback((key: string) => {
    if (!isActive(latest.current[key])) return;
    attempts.current.set(key, (attempts.current.get(key) ?? 0) + 1);
    const timer = timers.current.get(key);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(key);
    patch(key, { phase: "succeeded", progress: 1 });
  }, [patch]);

  /** Forgets a finished job (its chip disappears). Running jobs are never dropped. */
  const dismiss = useCallback((key: string) => {
    setJobs(current => {
      const job = current[key];
      if (!job || isActive(job)) return current;
      const { [key]: _removed, ...rest } = current;
      return rest;
    });
  }, []);

  return { jobs, start, settle, dismiss };
}
