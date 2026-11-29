import { useEffect, useRef, useState } from "react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type PDFDocumentLoadingTask, type RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { api } from "../../api/client";

GlobalWorkerOptions.workerSrc = workerUrl;

export default function LessonSource({ groupId, materialId, page, onPage, onClose }: {
  groupId: string;
  materialId: string;
  page: number;
  onPage: (page: number) => void;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let task: PDFDocumentLoadingTask | undefined;
    setPdf(undefined);
    setError("");
    setLoading(true);

    async function load() {
      const file = await api<{ download_url: string }>(`/groups/${groupId}/materials/${materialId}`);
      if (controller.signal.aborted) return;
      const response = await fetch(file.download_url, { signal: controller.signal });
      if (!response.ok) throw new Error("The source file could not be downloaded.");
      const data = await response.arrayBuffer();
      if (controller.signal.aborted) return;
      task = getDocument({ data, isEvalSupported: false, enableXfa: false });
      const document = await task.promise;
      if (!controller.signal.aborted) setPdf(document);
    }

    void load().catch(failure => {
      if (!controller.signal.aborted) {
        setError((failure as Error).message);
        setLoading(false);
      }
    });
    return () => {
      controller.abort();
      void task?.destroy().catch(() => {});
    };
  }, [groupId, materialId, retry]);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    const target = canvas.current;
    let active = true;
    let task: RenderTask | undefined;
    setLoading(true);
    setError("");

    async function draw(document: PDFDocumentProxy) {
      const sourcePage = await document.getPage(page);
      if (!active) return;
      const natural = sourcePage.getViewport({ scale: 1 });
      const viewport = sourcePage.getViewport({ scale: 1000 / natural.width });
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      task = sourcePage.render({ canvas: target, viewport });
      await task.promise;
      if (active) setLoading(false);
    }

    void draw(pdf).catch(failure => {
      if (!active) return;
      setError((failure as Error).message);
      setLoading(false);
    });
    return () => {
      active = false;
      task?.cancel();
    };
  }, [pdf, page]);

  return (
    <aside className="lesson-source-pane" aria-label="Lecture PDF preview">
      <div className="source-pane-header">
        <h2>Lecture notes</h2>
        <button className="secondary" type="button" onClick={onClose}>Close</button>
      </div>
      <div className="source-pane-controls">
        <button className="secondary" type="button" disabled={!pdf || page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <span>Page {page}{pdf && ` of ${pdf.numPages}`}</span>
        <button className="secondary" type="button" disabled={!pdf || page >= pdf.numPages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
      {loading && <p role="status">Loading source page…</p>}
      {error && <>
        <p role="alert">{error}</p>
        <button type="button" onClick={() => setRetry(previous => previous + 1)}>Try again</button>
      </>}
      <canvas ref={canvas} hidden={loading || Boolean(error)} role="img" aria-label={`Lecture notes, page ${page}`} />
    </aside>
  );
}
