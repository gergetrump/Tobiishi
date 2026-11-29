import { useEffect, useRef, useState } from "react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type PDFDocumentLoadingTask, type RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { api } from "../../api/client";

GlobalWorkerOptions.workerSrc = workerUrl;

function SourcePage({ pdf, page }: { pdf: PDFDocumentProxy; page: number }) {
  const frame = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!frame.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "150px" });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !canvas.current) return;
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
  }, [pdf, page, visible]);

  return (
    <figure ref={frame} className="lesson-pdf-page">
      <figcaption>Page {page}</figcaption>
      {error && <p role="alert">{error}</p>}
      {!error && <canvas ref={canvas} className={loading ? "pending" : undefined} role="img"
        aria-label={`Lecture notes, page ${page}`} />}
    </figure>
  );
}

export default function LessonSource({ groupId, materialId, pages, onClose }: {
  groupId: string;
  materialId: string;
  pages: number[];
  onClose: () => void;
}) {
  const pane = useRef<HTMLElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const validPages = pdf ? pages.filter(page => page >= 1 && page <= pdf.numPages) : [];

  useEffect(() => {
    const controller = new AbortController();
    let task: PDFDocumentLoadingTask | undefined;
    setPdf(undefined);
    setError("");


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

      }
    });
    return () => {
      controller.abort();
      void task?.destroy().catch(() => {});
    };
  }, [groupId, materialId, retry]);

  useEffect(() => {
    if (pane.current) pane.current.scrollTop = 0;
  }, [pages]);

  return (
    <aside ref={pane} className="lesson-source-pane" aria-label="Lecture PDF preview">
      <div className="source-pane-header">
        <h2>Lecture notes</h2>
        <button className="secondary" type="button" onClick={onClose}>Close</button>
      </div>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <button type="button" onClick={() => setRetry(previous => previous + 1)}>Try again</button>
        </>
      ) : !pdf ? <p role="status">Loading cited pages…</p>
        : validPages.length ? validPages.map(page => <SourcePage key={page} pdf={pdf} page={page} />)
          : <p role="alert">The cited pages are outside this PDF.</p>}
    </aside>
  );
}
