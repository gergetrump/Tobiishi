/* Uploads the PDFs queued during onboarding once the group exists: two at a time, a retry per file, and a failure never
 * blocks anything. The queue is plain code, not React state, so it keeps running if the card is closed meanwhile. */
import type { MapApi } from "../map";

export type QueuedStatus = "queued" | "uploading" | "done" | "failed";
export interface QueuedUpload { id: string; file: File; status: QueuedStatus; percent?: number; label?: string; error?: string }

export interface UploadQueue {
  items(): QueuedUpload[];
  retry(id: string): void;
}

export function startUploadQueue(api: MapApi, groupId: string, files: File[], onChange: () => void, concurrency = 2): UploadQueue {
  const list: QueuedUpload[] = files.map(file => ({ id: crypto.randomUUID(), file, status: "queued" }));
  let running = 0;

  const patch = (item: QueuedUpload, change: Partial<QueuedUpload>) => { Object.assign(item, change); onChange(); };

  async function run(item: QueuedUpload) {
    running++;
    patch(item, { status: "uploading", percent: 0, error: undefined, label: "Preparing upload…" });
    try {
      // The id is reused on retry, so the backend can recognise the same file.
      await api.uploadMaterial(groupId, item.file, progress => patch(item, { label: progress.label, percent: progress.percent }), { requestId: item.id });
      patch(item, { status: "done", percent: 100, label: "Uploaded" });
    } catch (failure) {
      patch(item, { status: "failed", error: (failure as Error)?.message || "The upload failed. Try again." });
    } finally {
      running--;
      pump();
    }
  }

  function pump() {
    while (running < concurrency) {
      const next = list.find(item => item.status === "queued");
      if (!next) return;
      void run(next);
    }
  }

  // After the caller has the queue in hand: the first progress callbacks may read it.
  queueMicrotask(pump);
  return {
    items: () => list.map(item => ({ ...item })),
    retry(id) {
      const item = list.find(entry => entry.id === id);
      if (item?.status !== "failed") return;
      patch(item, { status: "queued", error: undefined });
      pump();
    },
  };
}
