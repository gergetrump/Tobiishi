import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../../api/client";
import { MathText } from "./LessonMath";

export type Insight = {
  id: string;
  section: string;
  quote: string;
  mode: "explain" | "derive";
  question: string;
  answer: { heading: string; paragraphs: string[] };
};

export function useLessonInsights(groupId: string, topicId?: string) {
  const [notes, setNotes] = useState<Insight[]>([]);
  const [error, setError] = useState("");
  const path = topicId ? `/groups/${groupId}/topics/${topicId}/insights` : "";
  const activePath = useRef(path);
  activePath.current = path;

  useEffect(() => {
    setNotes([]);
    setError("");
    if (!path) return;
    let active = true;
    api<Insight[]>(path)
      .then(result => { if (active) setNotes(previous => [...previous, ...result.filter(note => !previous.some(saved => saved.id === note.id))]); })
      .catch(failure => { if (active) setError((failure as Error).message); });
    return () => { active = false; };
  }, [path]);

  async function ask(section: string, quote: string, mode: Insight["mode"], question: string) {
    const note = await api<Insight>(path, "POST", { section, quote, mode, question });
    if (activePath.current === path) setNotes(previous => [note, ...previous]);
  }

  return { notes, error, ask };
}

export function LessonTutor({ section, notes, ask, children }: {
  section: string;
  notes: Insight[];
  ask: (section: string, quote: string, mode: Insight["mode"], question: string) => Promise<void>;
  children: ReactNode;
}) {
  const passage = useRef<HTMLDivElement>(null);
  const [quote, setQuote] = useState("");
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Insight["mode"]>("explain");
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function selectedText() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed ||
        !passage.current?.contains(selection.anchorNode) || !passage.current.contains(selection.focusNode)) return "";
    return selection.toString().trim().slice(0, 800);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await ask(section, quote, mode, question.trim());
      setQuestion("");
      setOpen(false);
      setQuote("");
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div ref={passage} onPointerUp={() => setQuote(selectedText())} onKeyUp={() => setQuote(selectedText())}
        onContextMenu={event => {
          const selected = selectedText();
          if (!selected) return;
          event.preventDefault();
          setQuote(selected);
          setOpen(true);
        }}>
        {children}
      </div>
      {!open ? (
        <button type="button" className="secondary lesson-ask" onClick={() => setOpen(true)}>
          {quote ? "Ask AI about selection" : "Ask AI"}
        </button>
      ) : (
        <form className="auth-form lesson-ask-form" onSubmit={submit}>
          {quote && <blockquote>{quote}</blockquote>}
          <label>What would help?
            <select value={mode} disabled={busy} onChange={event => setMode(event.target.value as Insight["mode"])}>
              <option value="explain">Explain in depth</option>
              <option value="derive">Show the derivation</option>
            </select>
          </label>
          <label>Specific question (optional)
            <input value={question} maxLength={400} disabled={busy} onChange={event => setQuestion(event.target.value)} />
          </label>
          <div className="auth-actions">
            <button disabled={busy}>{busy ? "Generating…" : "Generate explanation"}</button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </div>
          {busy && <p role="status">Asking the tutor…</p>}
          {error && <p role="alert">{error}</p>}
        </form>
      )}
      {notes.map(note => (
        <aside className="lesson-insight" aria-label="Saved AI explanation" key={note.id}>
          <p className="section-label">Your AI note</p>
          <h3>{note.answer.heading}</h3>
          {note.quote && <blockquote>{note.quote}</blockquote>}
          {note.question && <p><strong>{note.question}</strong></p>}
          {note.answer.paragraphs.map((paragraph, index) => <p key={index}><MathText text={paragraph} /></p>)}
        </aside>
      ))}
    </>
  );
}
