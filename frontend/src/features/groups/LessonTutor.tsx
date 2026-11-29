import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../../api/client";
import { wantsMockMapApi } from "../../map";
import { LessonMath, MathText, RichText, parseBlocks, plainMathLabel, type TextDecorator } from "./LessonMath";
import { normalizeAiMath } from "./aiMath";
import "./studybookGlass.css";
import "./lessonMargin.css";

export type Insight = {
  id: string;
  section: string;
  quote: string;
  mode: "explain" | "derive";
  question: string;
  answer: { heading: string; paragraphs: string[]; corrected_question?: string };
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
    if (!path) {
      // Offline demo (dev builds with ?mock=1 only): show one saved note so the margin can be styled and tested.
      if (import.meta.env.DEV && wantsMockMapApi()) void import("../../map/mockApi").then(module => setNotes(module.mockInsights()));
      return;
    }
    let active = true;
    api<Insight[]>(path)
      .then(result => { if (active) setNotes(previous => [...previous, ...result.filter(note => !previous.some(saved => saved.id === note.id))]); })
      .catch(failure => { if (active) setError((failure as Error).message); });
    return () => { active = false; };
  }, [path]);

  async function ask(section: string, quote: string, mode: Insight["mode"], question: string) {
    const note = await api<Insight>(path, "POST", { section, quote, mode, question });
    if (activePath.current === path) setNotes(previous => [note, ...previous]);
    return note;
  }

  return { notes, error, ask };
}

/**
 * The selected text with each rendered formula replaced by its TeX in \( \): a plain `toString()` would capture both the
 * visible glyphs and the hidden MathML copy ("N N =", "| V | |V|").
 */
export function selectionQuote(range: Range) {
  const fragment = range.cloneContents();
  for (const formula of fragment.querySelectorAll(".katex")) {
    const tex = formula.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    formula.replaceWith(tex ? document.createTextNode(`\\(${tex}\\)`) : "");
  }
  for (const copy of fragment.querySelectorAll(".katex-mathml, .katex-html")) copy.remove();
  return (fragment.textContent ?? "").replace(/\u200b/g, "").trim();
}

type Annotation = { note: Insight; number: number };

function AnnotatedText({ text, annotations, onOpen, decorate }: {
  text: string;
  annotations: Annotation[];
  onOpen: (id: string) => void;
  decorate?: TextDecorator;
}) {
  const spans = annotations.flatMap(annotation => {
    const { quote } = annotation.note;
    const start = quote && !quote.includes("\\(") ? text.indexOf(quote) : -1;
    return start < 0 ? [] : [{ ...annotation, start, end: start + quote.length }];
  }).sort((left, right) => left.start - right.start || right.end - left.end);

  let offset = 0;
  const pieces = [];
  for (const span of spans) {
    if (span.start < offset) continue;
    pieces.push(<MathText key={`text-${offset}`} text={text.slice(offset, span.start)} decorate={decorate} />);
    pieces.push(
      <button type="button" key={span.note.id} className="annotation-highlight" data-tone={span.number % 3}
        onClick={() => onOpen(span.note.id)} aria-label={`Open note ${span.number}: ${plainMathLabel(span.note.quote)}`}>
        {span.note.quote}<sup>{span.number}</sup>
      </button>,
    );
    offset = span.end;
  }
  pieces.push(<MathText key="tail" text={text.slice(offset)} decorate={decorate} />);
  return pieces;
}

export function LessonTutor({ section, body, takeaway = "", equation, notes, ask, decorate, why, extras }: {
  section: string;
  body: string;
  takeaway?: string;
  equation?: string;
  /** Wraps glossary terms in body text. */
  decorate?: TextDecorator;
  /** Shown between the equation and the takeaway. */
  why?: ReactNode;
  /** Shown after the takeaway (callouts). */
  extras?: ReactNode;
  notes: Insight[];
  ask: (section: string, quote: string, mode: Insight["mode"], question: string) => Promise<Insight>;
}) {
  const passage = useRef<HTMLDivElement>(null);
  const questionField = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState<{ quote: string; top: number; left: number }>();
  const [draft, setDraft] = useState<{ quote: string; mode: Insight["mode"] }>();
  const [question, setQuestion] = useState("");
  const [activeNote, setActiveNote] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const annotations = notes.map((note, index) => ({ note, number: notes.length - index }));

  function currentSelection() {
    const current = window.getSelection();
    const container = passage.current;
    if (!container || !current || current.isCollapsed || !current.rangeCount ||
        !container.contains(current.anchorNode) || !container.contains(current.focusNode)) return;
    const quote = selectionQuote(current.getRangeAt(0)).slice(0, 800);
    if (!quote) return;
    // The button sits just below the end of the selection (right-aligned to it), so it never covers selected words.
    const rects = current.getRangeAt(0).getClientRects();
    const end = rects.length ? rects[rects.length - 1] : current.getRangeAt(0).getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    return { quote, top: end.bottom - bounds.top + 6, left: Math.max(0, Math.min(end.right - bounds.left - 90, bounds.width - 100)) };
  }

  function openComposer(quote: string) {
    setSelection(undefined);
    setDraft({ quote, mode: "explain" });
    setQuestion("");
    setError("");
    requestAnimationFrame(() => questionField.current?.focus());
  }

  function openNote(id: string) {
    setActiveNote(id);
    requestAnimationFrame(() => {
      const card = document.getElementById(`lesson-note-${id}`);
      card?.focus({ preventScroll: true });
      card?.scrollIntoView({ block: "nearest", behavior: "instant" });
    });
  }

  async function generate(quote: string, mode: Insight["mode"], prompt: string) {
    setBusy(true);
    setError("");
    setDraft({ quote, mode });
    try {
      const note = await ask(section, quote, mode, prompt);
      setDraft(undefined);
      setQuestion("");
      openNote(note.id);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft) void generate(draft.quote, draft.mode, question.trim());
  }

  function derive() {
    if (!equation) return;
    const prompt = "Derive the displayed equation step by step.";
    setQuestion(prompt);
    void generate(`\\(${equation}\\)`, "derive", prompt);
  }

  const equationQuote = equation ? `\\(${equation}\\)` : undefined;
  const equationNotes = annotations.filter(({ note }) => note.quote === equationQuote);
  const bodyBlocks = parseBlocks(body);
  const inBody = (quote: string) => bodyBlocks.some(block => (block.type === "p" ? [block.text] : block.items).some(text => text.includes(quote)));
  const sectionReferences = annotations.filter(({ note }) => note.quote !== equationQuote &&
    (!note.quote || note.quote.includes("\\(") || (!inBody(note.quote) && !takeaway.includes(note.quote))));

  return (
    <div className="lesson-tutor-row">
      <div ref={passage} className="lesson-passage"
        onPointerUp={event => {
          if (!(event.target instanceof HTMLElement) || !event.target.closest(".selection-ask")) setSelection(currentSelection());
        }}
        onKeyUp={() => setSelection(currentSelection())}
        onContextMenu={event => {
          const selected = currentSelection();
          if (!selected || busy) return;
          event.preventDefault();
          openComposer(selected.quote);
        }}>
        <RichText text={body} inline={value => <AnnotatedText text={value} annotations={annotations} onOpen={openNote} decorate={decorate} />} />
        {equation && (
          <div className={equationNotes.length ? "annotated-equation" : undefined}>
            <LessonMath latex={equation} display />
            <div className="equation-actions">
              <button type="button" className="secondary" disabled={busy} onClick={derive}>Derive this equation</button>
              {equationNotes.map(({ note, number }) => (
                <button type="button" key={note.id} className="annotation-reference" data-tone={number % 3}
                  onClick={() => openNote(note.id)}>Note {number}</button>
              ))}
            </div>
          </div>
        )}
        {why}
        {takeaway && <p className="lesson-takeaway"><AnnotatedText text={takeaway} annotations={annotations} onOpen={openNote} decorate={decorate} /></p>}
        {extras}
        {sectionReferences.length > 0 && (
          <div className="equation-actions" aria-label="Section note references">
            {sectionReferences.map(({ note, number }) => (
              <button type="button" className="annotation-reference" data-tone={number % 3} key={note.id}
                onClick={() => openNote(note.id)}>Note {number}</button>
            ))}
          </div>
        )}
        {selection && !busy && (
          <button type="button" className="selection-ask" style={{ top: selection.top, left: selection.left, transform: "none" }}
            onPointerDown={event => event.preventDefault()} onClick={() => openComposer(selection.quote)}>
            Ask AI
          </button>
        )}
      </div>
      {(draft || notes.length > 0) && (
        <aside className="lesson-margin" aria-label={`AI notes for ${plainMathLabel(section)}`}>
          {draft && (
            <form className="auth-form lesson-ask-form" onSubmit={submit}>
              <h3>{draft.mode === "derive" ? "Equation derivation" : "Ask AI"}</h3>
              <blockquote><MathText text={draft.quote} /></blockquote>
              <label>Specific question (optional)
                <input ref={questionField} value={question} maxLength={400} disabled={busy}
                  onChange={event => setQuestion(event.target.value)} />
              </label>
              <div className="auth-actions">
                <button disabled={busy}>{busy ? "Generating…" : "Generate"}</button>
                <button type="button" disabled={busy} onClick={() => setDraft(undefined)}>Cancel</button>
              </div>
              {busy && (
                <div className="insight-loading">
                  <p role="status">Asking the tutor…</p>
                  <span className="insight-skeleton" aria-hidden="true"><i /><i /><i /></span>
                </div>
              )}
              {error && <p role="alert" className="insight-error"><span aria-hidden="true">! </span>{error}</p>}
            </form>
          )}
          {annotations.map(({ note, number }) => {
            const folded = collapsed[note.id] === true;
            return (
              <article className="lesson-insight" data-tone={number % 3} key={note.id} id={`lesson-note-${note.id}`} tabIndex={-1}
                aria-label={`Note ${number}`} data-active={activeNote === note.id} data-collapsed={folded}>
                <header className="insight-head">
                  <span className="insight-num" aria-hidden="true">{number}</span>
                  <p className="section-label">Note {number}</p>
                  <span className="insight-chip" title="Written by the AI tutor">AI</span>
                  <button type="button" className="insight-toggle" aria-expanded={!folded} aria-controls={`lesson-note-body-${note.id}`}
                    onClick={() => setCollapsed(previous => ({ ...previous, [note.id]: !folded }))}>
                    <span className="insight-chevron" aria-hidden="true" />
                    <span className="insight-sr">{folded ? `Expand note ${number}` : `Collapse note ${number}`}</span>
                  </button>
                </header>
                <p className="insight-ref"><MathText text={section} /></p>
                <h3><MathText text={normalizeAiMath(note.answer.heading)} /></h3>
                <div id={`lesson-note-body-${note.id}`} hidden={folded}>
                  {note.quote && <blockquote><MathText text={note.quote} /></blockquote>}
                  {note.question && <p><strong><MathText text={normalizeAiMath(note.answer.corrected_question || note.question)} /></strong></p>}
                  {note.answer.paragraphs.map((paragraph, index) => <RichText key={index} text={normalizeAiMath(paragraph)} />)}
                </div>
              </article>
            );
          })}
        </aside>
      )}
    </div>
  );
}
