/* Reusable "Add files" control: a file button (PDF, up to 50 MiB) with the material type, the course's current materials
 * and the status of this session's uploads. Works anywhere an `api` and the island list are at hand, e.g. in settings:
 *
 *   import MaterialPicker from "../slots/MaterialPicker";
 *   <MaterialPicker api={api} islands={input.islands} />            // lets the user choose the course
 *   <MaterialPicker api={api} islands={input.islands} islandId={id} />  // fixed course
 *
 * The map updates itself through `api.subscribe` after an upload, like for drops on an island. */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { MapApi, MapIsland, MaterialKind, MaterialSummary } from "../../map";
import UploadList from "./dropzone/UploadList";
import { KINDS, useUploads } from "./dropzone/useUploads";
import "./dropzone/dropzone.css";

export interface MaterialPickerProps {
  api: MapApi;
  islands: MapIsland[];
  /** Fixes the course; without it the user picks one (the first island at the start). */
  islandId?: string;
}

export default function MaterialPicker({ api, islands, islandId }: MaterialPickerProps) {
  const ids = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState(islandId ?? islands[0]?.id ?? "");
  const [kind, setKind] = useState<MaterialKind>("lecture");
  const [materials, setMaterials] = useState<MaterialSummary[] | null>(null);
  const [loadError, setLoadError] = useState("");

  const currentId = islandId ?? (islands.some(island => island.id === chosen) ? chosen : islands[0]?.id ?? "");
  const island = islands.find(item => item.id === currentId);

  const load = useCallback((id: string) => {
    if (!id) { setMaterials([]); return () => {}; }
    let live = true;
    setLoadError("");
    api.listMaterials(id)
      .then(list => { if (live) setMaterials(list); })
      .catch((failure: unknown) => { if (live) { setMaterials([]); setLoadError(failure instanceof Error ? failure.message : "Could not load the materials."); } });
    return () => { live = false; };
  }, [api]);

  const [reload, setReload] = useState(0);
  useEffect(() => { setMaterials(null); return load(currentId); }, [currentId, load, reload]);

  const uploads = useUploads(api, item => { if (item.islandId === currentId) setReload(n => n + 1); });

  const onFiles = (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (fileInput.current) fileInput.current.value = "";
    if (island && files.length) uploads.add(files, { id: island.id, title: island.title }, kind);
  };

  if (islands.length === 0) return <div className="dz-picker"><p className="dz-picker-note">Create or join a study group to add files.</p></div>;

  return (
    <div className="dz-picker">
      <div className="dz-picker-bar">
        {islandId === undefined && islands.length > 1 && (
          <label htmlFor={`${ids}-course`}>
            <span>Course</span>
            <select id={`${ids}-course`} value={currentId} onChange={event => setChosen(event.target.value)}>
              {islands.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
        )}
        <label htmlFor={`${ids}-kind`}>
          <span>Type</span>
          <select id={`${ids}-kind`} value={kind} onChange={event => setKind(event.target.value as MaterialKind)}>
            {KINDS.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <input ref={fileInput} id={`${ids}-files`} type="file" multiple accept="application/pdf,.pdf" hidden
          onChange={event => onFiles(event.target.files)} />
        <button type="button" className="dz-btn dz-pick-btn" disabled={!island} onClick={() => fileInput.current?.click()}>
          Add files{island ? ` to ${island.title}` : ""}
        </button>
      </div>
      <p className="dz-picker-note">PDF files up to 50 MiB. You can also drop files onto an island on the map.</p>

      <div role="status" aria-live="polite" className="dz-sr">{uploads.announcement}</div>
      {uploads.items.length > 0 && (
        <>
          <UploadList items={uploads.items} onRetry={uploads.retry} onDismiss={uploads.dismiss} showCourse={islandId === undefined} />
          <button type="button" className="dz-btn dz-btn-text" onClick={uploads.clearFinished}>Clear finished</button>
        </>
      )}

      <h4 className="dz-picker-note">Materials{island ? ` in ${island.title}` : ""}</h4>
      {loadError && <p className="dz-picker-note" role="alert">{loadError}</p>}
      {materials === null ? <p className="dz-picker-note">Loading…</p>
        : materials.length === 0 ? <p className="dz-picker-note">No materials yet.</p>
        : (
          <ul className="dz-rows">
            {materials.map(material => (
              <li key={material.id} className="dz-row">
                <div className="dz-row-main">
                  <span className="dz-row-name" title={material.filename}>{material.filename}</span>
                  <span className="dz-row-meta"><span className="dz-kind">{material.kind}</span><span className="dz-mat-status">{material.status}</span></span>
                </div>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
