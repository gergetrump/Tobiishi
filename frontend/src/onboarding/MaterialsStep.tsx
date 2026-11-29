/* Step 2: PDFs the user already has, held in memory until a group exists (step 3). */
import { useRef, useState } from "react";
import { validateFile } from "../shell/slots/dropzone/useUploads";

export const maxQueued = 100;
const size = (file: File) => file.size >= 1024 * 1024 ? `${(file.size / 1024 / 1024).toFixed(1)} MiB` : `${Math.max(1, Math.round(file.size / 1024))} KiB`;

export function MaterialsStep({ files, onChange, onNext, onBack }: {
  files: File[];
  onChange(next: File[]): void;
  onNext(): void;
  onBack(): void;
}) {
  const [problems, setProblems] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function add(chosen: File[]) {
    const messages: string[] = [];
    const next = [...files];
    for (const file of chosen) {
      const problem = validateFile(file);
      if (problem) messages.push(problem);
      else if (next.some(item => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) continue;
      else if (next.length >= maxQueued) { messages.push(`You can add up to ${maxQueued} files here. Add the rest later from your island.`); break; }
      else next.push(file);
    }
    setProblems(messages);
    onChange(next);
  }

  const total = files.reduce((sum, file) => sum + file.size, 0);

  return (
    <div className="hero-form">
      <p className="hero-card-lead">Add the PDFs you already have: lecture slides, exercise sheets or old exams.</p>
      <div className={over ? "ob-drop over" : "ob-drop"}
        onDragOver={event => { event.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={event => { event.preventDefault(); setOver(false); add([...event.dataTransfer.files]); }}>
        <p>Drop PDF files here, or</p>
        <button type="button" className="hero-btn" onClick={() => input.current?.click()}>Choose PDFs</button>
        <small>PDF files up to 50 MiB each.</small>
        <input ref={input} type="file" multiple accept="application/pdf,.pdf" hidden tabIndex={-1}
          onChange={event => { const chosen = [...(event.target.files ?? [])]; event.target.value = ""; add(chosen); }} />
      </div>
      <div aria-live="polite">
        {problems.slice(0, 3).map(message => <p key={message} className="hero-msg error" role="alert">{message}</p>)}
        {problems.length > 3 && <p className="hero-msg error" role="alert">…and {problems.length - 3} more files were skipped.</p>}
      </div>
      {files.length > 0 && (
        <>
          <p className="ob-count" role="status">{files.length} {files.length === 1 ? "file" : "files"} ready, {size({ size: total } as File)} in total</p>
          <ul className="ob-files" aria-label="Files to upload">
            {files.map((file, index) => (
              <li key={`${file.name}-${file.size}-${file.lastModified}-${index}`}>
                <span className="ob-file-name">{file.name}</span>
                <small>{size(file)}</small>
                <button type="button" className="hero-btn link" aria-label={`Remove ${file.name}`}
                  onClick={() => onChange(files.filter((_, i) => i !== index))}>Remove</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {files.length === 0 && <small>No PDFs yet? Skip this: you can drop PDFs onto your island any time.</small>}
      <div className="hero-actions split">
        <button type="button" className="hero-btn link" onClick={onBack}>Back</button>
        <button type="button" className={files.length ? "hero-btn primary" : "hero-btn"} onClick={onNext}>
          {files.length ? "Continue" : "Skip: I’ll add them later"}
        </button>
      </div>
    </div>
  );
}
