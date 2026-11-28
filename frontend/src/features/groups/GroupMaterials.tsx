import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../../api/client";

const categories = {
  lecture: "Lecture",
  exercise: "Exercises and solutions",
  exam: "Exam",
};

type Kind = keyof typeof categories;
type Material = { id: string; filename: string; kind: Kind; status: string; can_delete: boolean };
type Topic = { id: string; name: string };

export default function GroupMaterials({ groupId }: { groupId: string }) {
  const path = `/groups/${groupId}/materials`;
  const [topics, setTopics] = useState<Topic[]>();
  const [files, setFiles] = useState<Material[]>();
  const [kind, setKind] = useState<Kind>("lecture");
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const uploadKey = useRef("");
  const fileInput = useRef<HTMLInputElement>(null);

  async function refresh() {
    const [configuration, materials] = await Promise.all([
      api<{ topics: Topic[] }>(`/groups/${groupId}/configuration`),
      api<Material[]>(path),
    ]);
    setTopics(configuration.topics);
    setFiles(materials);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void run(refresh); }, [groupId]);

  function upload(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    void run(async () => {
      if (file.size > 3 * 1024 * 1024) throw new Error("Choose a PDF of 3 MiB or less.");
      uploadKey.current ||= crypto.randomUUID();
      await api(path, "POST", file, "access", {
        "Content-Type": "application/pdf",
        "Idempotency-Key": uploadKey.current,
        "X-Material-Type": kind,
        "X-Filename": encodeURIComponent(file.name),
      });
      setFile(undefined);
      uploadKey.current = "";
      if (fileInput.current) fileInput.current.value = "";
      await refresh();
      setNotice("File uploaded.");
    });
  }

  return (
    <section aria-labelledby="materials-title">
      <h3 id="materials-title">Course topics</h3>
      {topics?.length ? <ol>{topics.map(topic => <li key={topic.id}>{topic.name}</li>)}</ol>
        : topics && <p>No topics configured yet.</p>}
      <h3>Upload a file</h3>
      <form className="auth-form" onSubmit={upload}>
        <label>Material type
          <select value={kind} disabled={busy} onChange={event => {
            setKind(event.target.value as Kind);
            uploadKey.current = "";
          }}>
            {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>PDF (up to 3 MiB)
          <input type="file" ref={fileInput} accept="application/pdf,.pdf" required disabled={busy}
            onChange={event => { setFile(event.target.files?.[0]); uploadKey.current = ""; }} />
        </label>
        <button disabled={busy || !file}>Upload file</button>
      </form>
      <h3>File explorer</h3>
      <button type="button" disabled={busy} onClick={() => void run(refresh)}>Refresh files</button>
      {files?.length ? (
        <ul>
          {files.map(item => (
            <li key={item.id}>
              <strong>{item.filename}</strong> · {categories[item.kind]} · {item.status}
              <div className="auth-actions">
                <button type="button" disabled={busy} onClick={() => void run(async () => {
                  const result = await api<{ download_url: string }>(`${path}/${item.id}`);
                  location.assign(result.download_url);
                })}>Download</button>
                {item.can_delete && <button type="button" disabled={busy} onClick={() => {
                  if (!window.confirm(`Delete ${item.filename} from this study group?`)) return;
                  void run(async () => {
                    await api(`${path}/${item.id}`, "DELETE");
                    setFiles(previous => previous?.filter(file => file.id !== item.id));
                    setNotice("File deleted.");
                  });
                }}>Delete</button>}
              </div>
            </li>
          ))}
        </ul>
      ) : files && <p>No files yet.</p>}
      {busy && <p role="status">Working…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
