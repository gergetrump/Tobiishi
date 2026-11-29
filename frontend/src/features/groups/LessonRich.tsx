import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { LessonCallout } from "./GroupConfiguration";
import { LessonMath, MathText, type TextDecorator } from "./LessonMath";
import "./lessonRich.css";

type Glossary = Record<string, { text: string }> | undefined;

function GlossaryTerm({ term, definition, children }: { term: string; definition: string; children: ReactNode }) {
  const id = useId();
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [shift, setShift] = useState(0);
  const popover = useRef<HTMLSpanElement>(null);
  const open = hover || pinned;

  // Keep the popover inside the viewport on narrow screens.
  useLayoutEffect(() => {
    const node = popover.current;
    if (!open || !node) return;
    node.style.setProperty("--shift", "0px");
    const box = node.getBoundingClientRect();
    const margin = 8;
    const delta = box.left < margin ? margin - box.left : box.right > window.innerWidth - margin ? window.innerWidth - margin - box.right : 0;
    setShift(delta);
  }, [open, definition]);

  return (
    <span className="glossary-wrap" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      onKeyDown={event => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          setPinned(false);
          setHover(false);
        }
      }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPinned(false); }}>
      <button type="button" className="glossary-term" aria-expanded={open} aria-describedby={open ? id : undefined}
        title={undefined} onClick={() => setPinned(value => !value)}>{children}</button>
      {open && (
        <span ref={popover} id={id} role="tooltip" className="glossary-popover" style={{ "--shift": `${shift}px` } as CSSProperties}>
          <strong>{term}</strong> <MathText text={definition} />
        </span>
      )}
    </span>
  );
}

function escapePattern(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Wraps whole-word occurrences of glossary terms in plain text (math is never passed through it). Undefined when there are no terms. */
export function useGlossary(glossary: Glossary): TextDecorator | undefined {
  return useMemo(() => {
    const terms = Object.keys(glossary ?? {}).filter(term => term.trim() && glossary?.[term]?.text).sort((a, b) => b.length - a.length);
    if (!terms.length || !glossary) return undefined;
    const lower = new Map(terms.map(term => [term.toLowerCase(), term]));
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${terms.map(escapePattern).join("|")})(?![\\p{L}\\p{N}_])`, "giu");
    return (plain: string, key: string) => {
      const pieces: ReactNode[] = [];
      let offset = 0;
      for (const match of plain.matchAll(pattern)) {
        const term = lower.get(match[0].toLowerCase());
        if (!term) continue;
        if (match.index > offset) pieces.push(plain.slice(offset, match.index));
        pieces.push(<GlossaryTerm key={`${key}-${match.index}`} term={term} definition={glossary[term].text}>{match[0]}</GlossaryTerm>);
        offset = match.index + match[0].length;
      }
      if (!pieces.length) return plain;
      if (offset < plain.length) pieces.push(plain.slice(offset));
      return pieces;
    };
  }, [glossary]);
}

export function KeyFormulas({ formulas }: { formulas: string[] }) {
  if (!formulas.length) return null;
  return (
    <section className="key-formulas" aria-label="Key formulas">
      <h2>Key formulas</h2>
      <ul>
        {formulas.map((formula, index) => <li key={index}><LessonMath latex={formula} display /></li>)}
      </ul>
    </section>
  );
}

const calloutLabel = { example: "Worked example", trap: "Common trap", deeper: "Go deeper", steps: "Steps" } as const;

function paragraphs(body: string) {
  return body.split(/\n\s*\n/).map(part => part.trim()).filter(Boolean);
}

export function Callout({ callout, decorate }: { callout: LessonCallout; decorate?: TextDecorator }) {
  const label = calloutLabel[callout.kind] ?? "Note";
  const heading = callout.title ? `${label}: ${callout.title}` : label;
  const text = (value: string) => <MathText text={value} decorate={decorate} />;
  if (callout.kind === "deeper") {
    return (
      <details className="lesson-callout callout-deeper">
        <summary>{heading}</summary>
        {paragraphs(callout.body).map((part, index) => <p key={index}>{text(part)}</p>)}
      </details>
    );
  }
  return (
    <aside className={`lesson-callout callout-${callout.kind}`} aria-label={heading}>
      <h3 className="callout-title">{callout.kind === "trap" && <span aria-hidden="true">⚠ </span>}{heading}</h3>
      {callout.kind === "steps" ? (
        <ol>
          {callout.body.split("\n").map(line => line.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "").trim()).filter(Boolean)
            .map((line, index) => <li key={index}>{text(line)}</li>)}
        </ol>
      ) : paragraphs(callout.body).map((part, index) => <p key={index}>{text(part)}</p>)}
    </aside>
  );
}
