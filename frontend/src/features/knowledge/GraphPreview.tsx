import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import PublishedGraph, { type GraphData } from "./PublishedGraph";

type Course = { id: string; name: string };
type Material = { id: string; filename: string; status: string; attempts: number; error?: string; next_page: number; total_pages: number };
type Citation = { source_id: string; quote?: string; region?: number[] };
type ProposalItem = { id: string; action: string; title: string; content: string; citations: Citation[] };
type Proposal = { items: ProposalItem[]; links: { source_id: string; target_id: string }[]; notices: string[] };
type Batch = { id: string; status: string; revision: number; base_graph_revision: number; proposal: Proposal };
type Source = { id: string; material_id: string; filename: string; page: number; text: string; notices: string[] };
type SearchItem = { id: string; title: string; content?: string };
type Item = SearchItem & { citations: (Citation & { page: number; filename: string })[] };

export default function GraphPreview({ groupId }: { groupId: string }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseId, setCourseId] = useState("");
  const [courseName, setCourseName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [origin, setOrigin] = useState<"official" | "supplementary">("official");
  const [materials, setMaterials] = useState<Material[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Proposal>>({});
  const [sources, setSources] = useState<Record<string, Source>>({});
  const [downloadUrls, setDownloadUrls] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchItem[]>([]);
  const [selected, setSelected] = useState<Item | null>(null);
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const base = `/groups/${groupId}/courses`;
  const courseBase = `${base}/${courseId}`;

  useEffect(() => {
    let active = true;
    setCourses([]);
    setCourseId("");
    api<Course[]>(base).then(value => {
      if (active) {
        setCourses(value);
        setCourseId(value[0]?.id ?? "");
      }
    }).catch(failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [base]);

  async function refresh() {
    if (!courseId) return;
    const [materialList, batchList, publishedGraph] = await Promise.all([
      api<{ materials: Material[] }>(`${courseBase}/materials`),
      api<{ batches: { id: string }[] }>(`${courseBase}/batches`),
      api<GraphData>(`${courseBase}/knowledge/graph`),
    ]);
    setMaterials(materialList.materials);
    setGraph(publishedGraph);
    const currentBatches = await Promise.all(batchList.batches.map(row => api<Batch>(`${courseBase}/batches/${row.id}`)));
    setBatches(currentBatches);
    setDrafts(Object.fromEntries(currentBatches.map(batch => [batch.id, batch.proposal])));
  }

  useEffect(() => {
    if (!courseId) return;
    let active = true;
    setGraph(null);
    setSelected(null);
    setResults([]);
    setSources({});
    setDownloadUrls({});
    refresh().catch(failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [courseId]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try { await action(); } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  async function createCourse(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      const course = await api<Course>(base, "POST", { name: courseName.trim() });
      setCourses(previous => [...previous, course]);
      setCourseId(course.id);
      setCourseName("");
      setNotice("Course created.");
    });
  }

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    await run(async () => {
      const bytes = await file.arrayBuffer();
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const sha256 = btoa(String.fromCharCode(...hash));
      const ticket = await api<{ id: string; upload_url: string; headers: Record<string, string> }>(
        `${courseBase}/materials/uploads`, "POST",
        { filename: file.name, document_type: "lecture", origin, byte_size: file.size, sha256 },
        "access", { "Idempotency-Key": crypto.randomUUID() },
      );
      const response = await fetch(ticket.upload_url, { method: "PUT", headers: ticket.headers, body: file });
      if (!response.ok) throw new Error(`PDF transfer failed (${response.status}).`);
      await api(`${courseBase}/materials/${ticket.id}/complete`, "POST");
      setFile(null);
      await refresh();
      setNotice("PDF queued. Refresh to follow processing.");
    });
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      const found = await api<{ items: SearchItem[] }>(`${courseBase}/knowledge/search?q=${encodeURIComponent(query)}`);
      setResults(found.items);
      setSelected(null);
    });
  }

  function changeItem(batchId: string, itemId: string, changes: Partial<ProposalItem>) {
    setDrafts(previous => ({ ...previous, [batchId]: {
      ...previous[batchId],
      items: previous[batchId].items.map(item => item.id === itemId ? { ...item, ...changes } : item),
      links: changes.action === "reject"
        ? previous[batchId].links.filter(link => link.source_id !== itemId && link.target_id !== itemId)
        : previous[batchId].links,
    } }));
  }

  function showSource(id: string) {
    if (sources[id]) return;
    void run(async () => {
      const source = await api<Source>(`${courseBase}/sources/${id}`);
      setSources(previous => ({ ...previous, [id]: source }));
    });
  }

  function showOriginal(materialId: string) {
    void run(async () => {
      const material = await api<{ download_url: string }>(`${courseBase}/materials/${materialId}`);
      setDownloadUrls(previous => ({ ...previous, [materialId]: material.download_url }));
    });
  }

  function selectItem(id: string) {
    void run(async () => {
      setSelected(await api<Item>(`${courseBase}/knowledge/${id}`));
    });
  }

  function downloadBatch(batch: Batch) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(batch, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `knowledge-batch-${batch.id}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return <section aria-label="Course knowledge preview">
    <h3>Course knowledge</h3>
    <p>Review generated items and their source pages before publishing. This preview is temporary.</p>
    {courses.length ? <label>Course
      <select value={courseId} onChange={event => setCourseId(event.target.value)}>
        {courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
      </select>
    </label> : <form onSubmit={createCourse}>
      <label>Course name <input required value={courseName} onChange={event => setCourseName(event.target.value)} /></label>
      <button disabled={busy || !courseName.trim()}>Create course</button>
    </form>}
    {courseId && <>
      <form onSubmit={upload}>
        <label>Lecture PDF <input type="file" accept="application/pdf,.pdf" required onChange={event => setFile(event.target.files?.[0] ?? null)} /></label>
        <label>Source origin <select value={origin} onChange={event => setOrigin(event.target.value as typeof origin)}>
          <option value="official">Official</option><option value="supplementary">Supplementary</option>
        </select></label>
        <button disabled={busy || !file}>Upload and process</button>
      </form>
      <button type="button" disabled={busy} onClick={() => run(refresh)}>Refresh processing and review</button>
      <ul>{materials.map(material => <li key={material.id}>{material.filename}: {material.status}
        {material.total_pages ? ` (${Math.min(material.next_page - 1, material.total_pages)}/${material.total_pages} pages processed)` : ""}
        {material.attempts > 0 && material.status !== "succeeded" ? ` · attempt ${material.attempts}` : ""}
        {material.error && <p role="alert">{material.error}</p>}
        {material.status === "failed" && <button type="button" disabled={busy} onClick={() => run(async () => {
          await api(`${courseBase}/materials/${material.id}/retry`, "POST");
          await refresh();
          setNotice("Processing retry queued from the last completed page.");
        })}>Retry processing</button>}</li>)}</ul>
      <h4>Review batches</h4>
      {batches.length === 0 && <p>No batches yet.</p>}
      {batches.map(batch => {
        const draft = drafts[batch.id] ?? batch.proposal;
        const changed = JSON.stringify(draft) !== JSON.stringify(batch.proposal);
        const coveredPages = draft.notices.filter(message => /^Page \d+: (substantive|administrative|unreadable)\.$/.test(message)).length;
        return <article key={batch.id}>
          <p>Batch {batch.id}: {batch.status}</p>
          <p>{coveredPages} page classifications recorded. Review uncertain pages and every proposed item before publishing.</p>
          <button type="button" onClick={() => downloadBatch(batch)}>Download batch JSON</button>
          <details><summary>Show full batch JSON</summary><pre>{JSON.stringify(batch, null, 2)}</pre></details>
          <details><summary>Page classifications and processing notices ({draft.notices.length})</summary>
            <ul>{draft.notices.map((message, index) => <li key={index}>{message}</li>)}</ul>
          </details>
          <ul>{draft.items.map(item => <li key={item.id}>
            {batch.status === "review" ? <>
              <label>Item title <input value={item.title} disabled={item.action === "reject"}
                onChange={event => changeItem(batch.id, item.id, { title: event.target.value })} /></label>
              <label>Item content <textarea value={item.content} disabled={item.action === "reject"} rows={5}
                onChange={event => changeItem(batch.id, item.id, { content: event.target.value })} /></label>
              <label><input type="checkbox" checked={item.action === "reject"}
                onChange={event => changeItem(batch.id, item.id, { action: event.target.checked ? "reject" : batch.proposal.items.find(original => original.id === item.id)?.action ?? "create" })} /> Reject this item</label>
            </> : <><strong>{item.title}</strong><p>{item.content}</p></>}
            <ul>{item.citations.map((citation, index) => <li key={`${citation.source_id}-${index}`}>
              {citation.quote && <q>{citation.quote}</q>}
              {citation.region && <span>Image region: {citation.region.join(", ")}</span>}
              <button type="button" disabled={busy} onClick={() => showSource(citation.source_id)}>Show source page</button>
              {sources[citation.source_id] && <div>
                <strong>{sources[citation.source_id].filename}, page {sources[citation.source_id].page}</strong>
                <details><summary>Extracted page text</summary><p>{sources[citation.source_id].text}</p></details>
                {downloadUrls[sources[citation.source_id].material_id]
                  ? <a href={`${downloadUrls[sources[citation.source_id].material_id]}#page=${sources[citation.source_id].page}`} target="_blank" rel="noreferrer">Open original PDF at page {sources[citation.source_id].page}</a>
                  : <button type="button" disabled={busy} onClick={() => showOriginal(sources[citation.source_id].material_id)}>Get original PDF link</button>}
                {sources[citation.source_id].notices.map((message, noticeIndex) => <p key={noticeIndex}>{message}</p>)}
              </div>}
            </li>)}</ul>
          </li>)}</ul>
          {batch.status === "review" && <>
            {changed && <button type="button" disabled={busy} onClick={() => run(async () => {
              await api(`${courseBase}/batches/${batch.id}`, "PUT", {
                revision: batch.revision, base_graph_revision: graph?.revision ?? batch.base_graph_revision, proposal: draft,
              });
              await refresh();
              setNotice("Review changes saved. Wait for revalidation before publishing.");
            })}>Save review changes</button>}
            <button type="button" disabled={busy || changed} onClick={() => run(async () => {
              await api(`${courseBase}/batches/${batch.id}/publish`, "POST", { revision: batch.revision });
              await refresh();
              setNotice("Batch published.");
            })}>Publish reviewed batch</button>
          </>}
        </article>;
      })}
      <section aria-label="Published knowledge graph">
        <h4>Published graph</h4>
        <PublishedGraph graph={graph} selectedId={selected?.id} onSelect={selectItem} />
        {selected && <article><h5>{selected.title}</h5><p>{selected.content}</p>
          <ul>{selected.citations.map((citation, index) => <li key={`${citation.source_id}-${index}`}>
            {citation.filename}, page {citation.page}{citation.quote ? `: ${citation.quote}` : ""}
          </li>)}</ul>
        </article>}
      </section>
      <form onSubmit={search}>
        <label>Search published knowledge <input required value={query} onChange={event => setQuery(event.target.value)} /></label>
        <button disabled={busy || !query.trim()}>Search</button>
      </form>
      <ul>{results.map(item => <li key={item.id}><button type="button" onClick={() => selectItem(item.id)}>{item.title}</button></li>)}</ul>
    </>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
