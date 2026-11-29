/* Upload queue shared by the drop zone tray and MaterialPicker: validation, limited concurrency, progress, retry. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { MapApi, MaterialKind } from "../../../map";
import { fileError } from "../../../api/groupMaterials";

export const MAX_CONCURRENT = 2;
export const KINDS: MaterialKind[] = ["lecture", "exercise", "exam"];

export type UploadStatus = "queued" | "uploading" | "done" | "failed" | "rejected";

export interface UploadItem {
  id: string;
  requestId: string;
  file: File;
  name: string;
  islandId: string;
  islandTitle: string;
  kind: MaterialKind;
  status: UploadStatus;
  label: string;
  percent?: number;
  /** Failure or rejection message. */
  error?: string;
}

/** Why a file cannot be uploaded (the backend takes PDFs up to 50 MiB), or "" when it can. */
export function validateFile(file: File): string {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!isPdf) return `${file.name} is not a PDF. Only PDF files can be added.`;
  const problem = fileError(file);
  if (!problem) return "";
  return file.size ? problem : `${file.name} is empty. Choose a nonempty PDF.`;
}

export interface UploadsApi {
  items: UploadItem[];
  /** Messages for an aria-live region: the latest finished or rejected upload. */
  announcement: string;
  add(files: File[], island: { id: string; title: string }, kind: MaterialKind): void;
  retry(id: string): void;
  dismiss(id: string): void;
  /** Removes every finished, failed and rejected item. */
  clearFinished(): void;
  busy: boolean;
}

export function useUploads(api: MapApi, onDone?: (item: UploadItem) => void): UploadsApi {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const started = useRef(new Set<string>());
  const alive = useRef(true);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const counter = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const patch = useCallback((id: string, change: Partial<UploadItem>) => {
    if (!alive.current) return;
    setItems(list => list.map(item => item.id === id ? { ...item, ...change } : item));
  }, []);

  const add = useCallback((files: File[], island: { id: string; title: string }, kind: MaterialKind) => {
    const created: UploadItem[] = files.map(file => {
      const error = validateFile(file);
      counter.current += 1;
      return {
        id: `up-${Date.now().toString(36)}-${counter.current}`,
        requestId: crypto.randomUUID(),
        file, name: file.name, islandId: island.id, islandTitle: island.title, kind,
        status: error ? "rejected" : "queued",
        label: error ? "Not added" : "Waiting…",
        error: error || undefined,
      };
    });
    if (created.length === 0) return;
    const rejected = created.filter(item => item.status === "rejected");
    if (rejected.length) setAnnouncement(`${rejected.length} file${rejected.length === 1 ? "" : "s"} not added: ${rejected[0].error}`);
    setItems(list => [...list, ...created]);
  }, []);

  // Start queued items while fewer than MAX_CONCURRENT run.
  useEffect(() => {
    let running = items.filter(item => item.status === "uploading").length;
    for (const item of items) {
      if (running >= MAX_CONCURRENT) break;
      if (item.status !== "queued" || started.current.has(item.id)) continue;
      started.current.add(item.id);
      running += 1;
      patch(item.id, { status: "uploading", label: "Preparing upload…", percent: undefined });
      api.uploadMaterial(item.islandId, item.file, progress => patch(item.id, { label: progress.label, percent: progress.percent }),
        { kind: item.kind, requestId: item.requestId })
        .then(() => {
          started.current.delete(item.id);
          patch(item.id, { status: "done", label: "Added", percent: 100, error: undefined });
          if (alive.current) setAnnouncement(`${item.name} added to ${item.islandTitle}.`);
          doneRef.current?.(item);
        })
        .catch((failure: unknown) => {
          started.current.delete(item.id);
          const message = failure instanceof Error && failure.message ? failure.message : "The upload failed.";
          patch(item.id, { status: "failed", label: "Failed", percent: undefined, error: message });
          if (alive.current) setAnnouncement(`${item.name} could not be added to ${item.islandTitle}. ${message}`);
        });
    }
  }, [items, api, patch]);

  const retry = useCallback((id: string) => {
    setItems(list => list.map(item => item.id === id && item.status === "failed"
      ? { ...item, status: "queued", label: "Waiting…", error: undefined } : item));
  }, []);
  const dismiss = useCallback((id: string) => {
    setItems(list => list.filter(item => item.id !== id || item.status === "uploading"));
  }, []);
  const clearFinished = useCallback(() => {
    setItems(list => list.filter(item => item.status === "queued" || item.status === "uploading"));
  }, []);

  return { items, announcement, add, retry, dismiss, clearFinished, busy: items.some(item => item.status === "queued" || item.status === "uploading") };
}
