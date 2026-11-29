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

const maxUploadSize = 50 * 1024 * 1024;
type SignedUpload = { url: string; fields: Record<string, string> };
type UploadProgress = { label: string; percent?: number };

function fileError(file: File): string {
  if (file.size > maxUploadSize) {
    return `${file.name} is ${(file.size / 1024 / 1024).toFixed(1)} MiB. The upload limit is 50 MiB.`;
  }
  return file.size ? "" : "Choose a nonempty PDF.";
}

function uploadToS3(ticket: SignedUpload, file: File, progress: (state: UploadProgress) => void) {
  return new Promise<void>((resolve, reject) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(ticket.fields)) form.append(key, value);
    form.append("file", file);

    const request = new XMLHttpRequest();
    request.open("POST", ticket.url);
    request.timeout = 15 * 60 * 1000;
    request.upload.onprogress = event => {
      const percent = event.lengthComputable ? Math.min(100, Math.floor(event.loaded / event.total * 100)) : undefined;
      progress({ label: "Uploading to S3…", percent });
    };
    request.upload.onload = () => progress({ label: "Waiting for S3 to confirm the upload…" });
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        resolve();
      } else if (request.status === 413 || request.responseText.includes("<Code>EntityTooLarge</Code>")) {
        reject(new Error("S3 rejected the file size. Choose a PDF of 50 MiB or less."));
      } else {
        reject(new Error(`S3 couldn’t accept the upload (HTTP ${request.status}). Try again.`));
      }
    };
    request.onerror = () => reject(new Error("The upload connection failed. Try again."));
    request.ontimeout = () => reject(new Error("The upload timed out. Try again on a faster connection."));
    request.send(form);
  });
}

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
        setProgress({ label: "Preparing upload…" });
        const { id, upload } = await api<{ id: string; upload: SignedUpload | null }>(`${path}/uploads`, "POST", {
          request_id: uploadKey.current, filename: file.name, kind, size_bytes: file.size,
        });
        if (upload) {
          setProgress({ label: "Uploading to S3…", percent: 0 });
          await uploadToS3(upload, file, setProgress);
        }
        setProgress({ label: "Verifying file and adding it to the explorer…" });
        await api(`${path}/uploads/${id}/complete`, "POST");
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
