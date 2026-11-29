import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import { fileError, uploadGroupMaterial, type MaterialKind, type UploadProgress } from "../../api/groupMaterials";

const categories = {
  lecture: "Lecture",
  exercise: "Exercises and solutions",
  exam: "Exam",
};

type Kind = MaterialKind;
type Material = { id: string; filename: string; kind: Kind; status: string; can_delete: boolean };
type Topic = { id: string; name: string };

export default function GroupMaterials({ groupId, section }: { groupId: string; section: "files" | "upload" }) {
  const path = `/groups/${groupId}/materials`;
  const [topics, setTopics] = useState<Topic[]>();
  const [files, setFiles] = useState<Material[]>();
  const [kind, setKind] = useState<Kind>("lecture");
  const [file, setFile] = useState<File>();
  const [progress, setProgress] = useState<UploadProgress>();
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

  useEffect(() => {
    if (section === "files") void run(refresh);
  }, [groupId, section]);

  function upload(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    void run(async () => {
      const problem = fileError(file);
      if (problem) throw new Error(problem);
      uploadKey.current ||= crypto.randomUUID();
      try {
        await uploadGroupMaterial(groupId, file, kind, uploadKey.current, setProgress);
        setFile(undefined);
        uploadKey.current = "";
        if (fileInput.current) fileInput.current.value = "";
        setNotice("File uploaded.");
      } finally {
        setProgress(undefined);
      }
    });
  }

  return (
    <section className="materials-workspace" aria-labelledby="materials-title">
      {section === "upload" ? (
        <>
          <h3 id="materials-title">Upload a file</h3>
          <form className="auth-form" onSubmit={upload}>
            <label>Material type
              <select value={kind} disabled={busy} onChange={event => {
                setKind(event.target.value as Kind);
                uploadKey.current = "";
              }}>
                {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>PDF (up to 50 MiB)
              <input type="file" ref={fileInput} accept="application/pdf,.pdf" required disabled={busy}
                onChange={event => {
                  const selected = event.target.files?.[0];
                  const problem = selected ? fileError(selected) : "";
                  setError(problem);
                  setNotice("");
                  setFile(problem ? undefined : selected);
                  uploadKey.current = "";
                }} />
            </label>
            <button disabled={busy || !file}>{progress ? "Upload in progress" : "Upload file"}</button>
            {progress && (
              <div role="status">
                <div>{progress.label}{progress.percent !== undefined ? ` ${progress.percent}%` : ""}</div>
                {progress.percent !== undefined && <progress aria-label="Upload progress" max={100} value={progress.percent} />}
              </div>
            )}
          </form>
        </>
      ) : (
        <>
          <h3 id="materials-title">File storage</h3>
          <button type="button" disabled={busy} onClick={() => void run(refresh)}>Refresh files</button>
          {files?.length ? (
            <ul className="file-list">
              {files.map(item => (
                <li key={item.id}>
                  <div className="file-heading">
                    <strong>{item.filename}</strong>
                    <span className="status-chip">{categories[item.kind]}</span>
                    <span className="status-chip">{item.status}</span>
                  </div>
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
          <h3>Course topics</h3>
          {topics?.length ? <ol className="topic-list">{topics.map(topic => <li key={topic.id}>{topic.name}</li>)}</ol>
            : topics && <p>No topics configured yet.</p>}
        </>
      )}
      {busy && !progress && <p role="status">Working…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
