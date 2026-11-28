import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import PublishedGraph, { type GraphData } from "./PublishedGraph";

type Course = { id: string; name: string };
type Material = { id: string; filename: string; status: string; next_page: number; total_pages: number };
type Batch = { id: string; status: string; revision: number; proposal: {
  items: { id: string; title: string; content: string; citations: { source_id: string; quote?: string }[] }[];
  notices: string[];
} };
type SearchItem = { id: string; title: string; content?: string };
type Item = SearchItem & { citations: { source_id: string; page: number; filename: string; quote?: string }[] };

export default function GraphPreview({ groupId }: { groupId: string }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseId, setCourseId] = useState("");
  const [courseName, setCourseName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [origin, setOrigin] = useState<"official" | "supplementary">("official");
  const [materials, setMaterials] = useState<Material[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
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
    setBatches(await Promise.all(batchList.batches.map(row => api<Batch>(`${courseBase}/batches/${row.id}`))));
  }

  useEffect(() => {
    if (!courseId) return;
    let active = true;
    setGraph(null);
    setSelected(null);
    setResults([]);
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

  function selectItem(id: string) {
    void run(async () => {
      setSelected(await api<Item>(`${courseBase}/knowledge/${id}`));
    });
  }

  return <section aria-label="Course knowledge preview">
    <h3>Course knowledge</h3>
    <p>Use a small synthetic lecture PDF in this temporary preview.</p>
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
        {material.total_pages ? ` (${material.next_page}/${material.total_pages} pages)` : ""}</li>)}</ul>
      <h4>Review batches</h4>
      {batches.length === 0 && <p>No batches yet.</p>}
      {batches.map(batch => <article key={batch.id}>
        <p>Batch {batch.id}: {batch.status}</p>
        <ul>{batch.proposal?.items?.map(item => <li key={item.id}>
          <strong>{item.title}</strong><p>{item.content}</p>
          <small>{item.citations.length} source citation(s)</small>
        </li>)}</ul>
        {batch.status === "review" && <button type="button" disabled={busy}
          onClick={() => run(async () => {
            await api(`${courseBase}/batches/${batch.id}/publish`, "POST", { revision: batch.revision });
            await refresh();
            setNotice("Batch published.");
          })}>Publish reviewed batch</button>}
      </article>)}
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
