/* Drop-zone lane: drag PDFs from the desktop onto an island to add them to that course.
 * While a file is dragged the scene dims, the island under the pointer is lifted (`handle.setDragTarget`) and a label
 * "Add to <course>" is anchored to it. On drop the files go through `api.uploadMaterial`; the tray shows progress.
 * The map updates itself from `api.subscribe` once a material is added. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { MapApi } from "../../map";
import type { MapHandle, MapInput } from "../../map/contract";
import UploadList from "./dropzone/UploadList";
import { KINDS, useUploads } from "./dropzone/useUploads";
import type { MaterialKind } from "../../api/groupMaterials";
import "./dropzone/dropzone.css";

export interface DropZoneLayerProps {
  /** The mounted map: `islandAtPoint(clientX, clientY)` and `setDragTarget(islandId | null)`. */
  handle: MapHandle;
  /** The data currently shown on the map. */
  input: MapInput;
  /** Data layer; a successful upload pushes a fresh `MapInput` through `api.subscribe`, the map updates itself. */
  api: MapApi;
}

interface DragState {
  count: number;
  /** Every dragged item has a known type that is not a PDF. */
  noPdf: boolean;
  islandId: string | null;
  /** Label anchor in layer coordinates, from the island projection or the pointer. */
  x: number;
  y: number;
}

const WATCHDOG_MS = 600;
const HOLE_RADIUS = 150;

function hasFiles(event: DragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

export default function DropZoneLayer({ handle, input, api }: DropZoneLayerProps) {
  const root = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [kind, setKind] = useState<MaterialKind>("lecture");
  const [hidden, setHidden] = useState(false);
  const [hint, setHint] = useState("");
  const uploads = useUploads(api);

  // The latest values for the window listeners, which are bound once per handle.
  const islands = useRef(input.islands);
  islands.current = input.islands;
  const kindRef = useRef(kind);
  kindRef.current = kind;
  const addRef = useRef(uploads.add);
  addRef.current = uploads.add;

  const islandById = useMemo(() => new Map(input.islands.map(island => [island.id, island])), [input.islands]);

  useEffect(() => {
    let depth = 0;
    let active = false;
    let target: string | null = null;
    let frame = 0;
    let watchdog = 0;
    let pending: { x: number; y: number; count: number; noPdf: boolean } | null = null;

    // The map is inert while a page covers it: leave the page's own drag and drop alone.
    const covered = () => Boolean(root.current?.closest("[inert]"));

    const end = () => {
      depth = 0;
      active = false;
      pending = null;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(watchdog);
      frame = 0;
      if (target !== null) { handle.setDragTarget(null); target = null; }
      setDrag(null);
    };

    const flush = () => {
      frame = 0;
      if (!pending || !active) return;
      const { x, y, count, noPdf } = pending;
      const found = handle.islandAtPoint(x, y);
      const islandId = found !== null && islands.current.some(island => island.id === found) ? found : null;
      if (islandId !== target) { handle.setDragTarget(islandId); target = islandId; }
      let ax = x, ay = y;
      const projected = islandId ? handle.projectToScreen("island", islandId) : null;
      if (projected?.visible) { ax = projected.x; ay = projected.y; }
      setDrag(previous => previous && previous.islandId === islandId && previous.count === count && previous.noPdf === noPdf
        && Math.abs(previous.x - ax) < 1 && Math.abs(previous.y - ay) < 1 ? previous : { count, noPdf, islandId, x: ax, y: ay });
    };

    const info = (event: DragEvent) => {
      const items = Array.from(event.dataTransfer?.items ?? []).filter(item => item.kind === "file");
      return {
        count: items.length || 1,
        noPdf: items.length > 0 && items.every(item => item.type !== "" && item.type !== "application/pdf"),
      };
    };

    const arm = () => {
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(end, WATCHDOG_MS);
    };

    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event) || covered()) return;
      depth += 1;
      active = true;
      arm();
    };
    const onOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      // Always cancel the default: a file dropped anywhere would otherwise make the browser open it and leave the app.
      event.preventDefault();
      if (covered()) return;
      active = true;
      if (event.dataTransfer) event.dataTransfer.dropEffect = islandOverCheck() ? "copy" : "none";
      pending = { x: event.clientX, y: event.clientY, ...info(event) };
      if (!frame) frame = window.requestAnimationFrame(flush);
      arm();
    };
    // `dropEffect` follows the last resolved target, so the cursor shows "not allowed" over the sea.
    const islandOverCheck = () => target !== null;
    const onLeave = () => {
      if (!active) return;
      depth = Math.max(0, depth - 1);
      // Entering a child fires dragenter before the parent's dragleave, so the counter only reaches zero on leaving the window.
      if (depth === 0) end();
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (covered()) return;
      const files = Array.from(event.dataTransfer?.files ?? []);
      const finalTarget = handle.islandAtPoint(event.clientX, event.clientY);
      const island = finalTarget !== null ? islands.current.find(item => item.id === finalTarget) : undefined;
      end();
      if (!island) {
        setHint("Nothing was added. Drop files onto an island to add them to that course.");
        return;
      }
      if (files.length === 0) return;
      setHidden(false);
      setHint("");
      addRef.current(files, { id: island.id, title: island.title }, kindRef.current);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && active) end(); };
    const onEnd = () => { if (active) end(); };

    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragend", onEnd);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragend", onEnd);
      window.removeEventListener("keydown", onKey);
      end();
    };
  }, [handle]);

  // The hint about a drop on the sea fades by itself.
  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(""), 5000);
    return () => window.clearTimeout(timer);
  }, [hint]);

  const target = drag?.islandId ? islandById.get(drag.islandId) : undefined;
  const layerWidth = root.current?.clientWidth ?? window.innerWidth;
  const labelX = drag ? Math.min(Math.max(drag.x, 12 + 140), Math.max(layerWidth - 12 - 140, 152)) : 0;
  const labelY = drag ? Math.max(drag.y, 120) : 0;
  const hole = drag && target ? `radial-gradient(circle ${HOLE_RADIUS}px at ${drag.x}px ${drag.y}px, transparent 0, transparent 60%, #000 100%)` : undefined;
  const count = drag?.count ?? 0;
  const live = drag
    ? (drag.noPdf ? "Only PDFs can be added." : target ? `Drop to add ${count === 1 ? "the file" : `${count} files`} to ${target.title}.` : "Drop onto an island to add the file to that course.")
    : uploads.announcement || hint;

  const showTray = uploads.items.length > 0 && !hidden;
  const finished = uploads.items.some(item => item.status === "done" || item.status === "failed" || item.status === "rejected");

  return (
    <div ref={root} className="dz-root">
      <div className="dz-sr" role="status" aria-live="polite">{live}</div>

      <div className="dz-scrim" data-on={drag ? "true" : "false"} aria-hidden="true"
        style={hole ? { maskImage: hole, WebkitMaskImage: hole } : undefined} />

      {drag && target && (
        <div className="dz-label" data-bad={drag.noPdf ? "true" : "false"} style={{ left: labelX, top: labelY }} aria-hidden="true">
          <span className="dz-label-title">{drag.noPdf ? "Only PDFs can be added" : <>Add to <b title={target.title}>{target.title}</b></>}</span>
          <span className="dz-label-sub">{count === 1 ? "1 file" : `${count} files`} · {kind}</span>
        </div>
      )}
      {drag && !target && (
        <div className="dz-hint" aria-hidden="true">{drag.noPdf ? "Only PDFs can be added" : "Drop onto an island to add it to that course"}</div>
      )}
      {!drag && hint && <div className="dz-hint dz-hint-after" aria-hidden="true">{hint}</div>}

      {showTray && (
        <section className="dz-tray" data-interactive aria-label="Uploads">
          <header className="dz-tray-head">
            <span className="dz-tray-title">Uploads</span>
            <label className="dz-kind-pick">
              <span>Next drop as</span>
              <select value={kind} onChange={event => setKind(event.target.value as MaterialKind)}>
                {KINDS.map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            {finished && <button type="button" className="dz-btn dz-btn-text" onClick={uploads.clearFinished}>Clear done</button>}
            <button type="button" className="dz-btn dz-btn-x" aria-label="Hide uploads" onClick={() => setHidden(true)}>×</button>
          </header>
          <UploadList items={uploads.items} onRetry={uploads.retry} onDismiss={uploads.dismiss} />
        </section>
      )}
    </div>
  );
}
