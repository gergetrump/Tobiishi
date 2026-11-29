import { Fragment, useEffect, useRef, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

export function LessonMath({ latex, display = false }: { latex: string; display?: boolean }) {
  const node = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = node.current;
    if (!element) return;
    try {
      katex.render(latex, element, { displayMode: display, throwOnError: true, trust: false });
    } catch {
      // One bad fragment must not break its paragraph: show the TeX source quietly instead of KaTeX's red error block.
      const code = document.createElement("code");
      code.className = "math-fallback";
      code.textContent = latex;
      element.replaceChildren(code);
      return;
    }
    const scroller = element.querySelector<HTMLElement>(".katex-display");
    if (!scroller || typeof ResizeObserver === "undefined") return;
    // A display equation wider than its column scrolls sideways (see CSS); make that reachable with the keyboard too.
    const measure = () => {
      if (scroller.scrollWidth > scroller.clientWidth + 1) {
        scroller.tabIndex = 0;
        scroller.setAttribute("role", "group");
        scroller.setAttribute("aria-label", "Equation (scrollable)");
      } else {
        scroller.removeAttribute("tabindex");
        scroller.removeAttribute("role");
        scroller.removeAttribute("aria-label");
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [latex, display]);
  return <span className={display ? "lesson-equation" : undefined} ref={node} />;
}

/** The text a screen reader should announce for a piece of lesson text: math delimiters are dropped, the TeX source stays. */
export function plainMathLabel(text: string) {
  return text.replace(/\\[()[\]]|\x60/g, "").replace(/\s+/g, " ").trim();
}

// Math is only \( ... \) and \[ ... \] (plus fenced latex blocks and bare \begin environments); a "$" is ordinary text.
// A backtick span is inline code and is never math-processed.
const mathPattern = /\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\x60\x60\x60(?:latex|tex|math)\s*([\s\S]+?)\x60\x60\x60|\x60([^\x60\n]+)\x60|(\\begin\{([a-zA-Z*]+)\}[\s\S]+?\\end\{\6\})/g;

/** Turns a stretch of plain (non-math) text into nodes, e.g. to wrap glossary terms. */
export type TextDecorator = (plain: string, key: string) => ReactNode;

function plainOrBareMath(text: string, key: number, decorate?: TextDecorator): ReactNode {
  if (text.includes("\n")) {
    return text.split(/(\n)/).map((line, index) => (
      <Fragment key={`${key}-${index}`}>{line === "\n" ? line : plainOrBareMath(line, index, decorate)}</Fragment>
    ));
  }
  const trimmed = text.trim().replace(/^\x60([^\x60]+)\x60$/, "$1");
  if (/^(?:\\[a-zA-Z]+|[a-zA-Z](?:_\{?\w+\}?)?\s*[:=])/.test(trimmed) && /[=\\]/.test(trimmed) &&
      !/(?:^|\s)[a-zA-Z]{4,}(?:\s|[.,:]|$)/.test(trimmed)) {
    try {
      katex.renderToString(trimmed, { throwOnError: true, trust: false });
      return <LessonMath key={key} latex={trimmed} display />;
    } catch {
      return decorate ? decorate(text, String(key)) : text;
    }
  }
  return decorate ? decorate(text, String(key)) : text;
}

export function MathText({ text, decorate }: { text: string; decorate?: TextDecorator }) {
  const pieces: ReactNode[] = [];
  let offset = 0;
  for (const match of text.matchAll(mathPattern)) {
    const start = match.index;
    if (start > offset) pieces.push(plainOrBareMath(text.slice(offset, start), offset, decorate));
    if (match[4] !== undefined) pieces.push(<code key={start} className="lesson-code">{match[4]}</code>);
    else {
      const latex = match[1] ?? match[2] ?? match[3] ?? match[5];
      pieces.push(<LessonMath key={start} latex={latex} display={Boolean(match[1] ?? match[3] ?? match[5])} />);
    }
    offset = start + match[0].length;
  }
  if (offset < text.length) pieces.push(plainOrBareMath(text.slice(offset), offset, decorate));
  return pieces;
}

export type TextBlock = { type: "p"; text: string } | { type: "ul" | "ol"; items: string[] };

const bulletLine = /^\s*(?:[-•]\s+)(.*)$/;
const numberedLine = /^\s*\d+[.)]\s+(.*)$/;

/** Splits plain lesson text into paragraphs and lists. Blank lines and list markers inside a \[ ... \] block or a code fence do not count. */
export function parseBlocks(text: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  let paragraph: string[] = [];
  let list: { type: "ul" | "ol"; items: string[] } | undefined;
  let depth = 0;
  let fenced = false;
  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: "p", text: paragraph.join("\n") });
    paragraph = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = undefined;
  };
  for (const line of text.split(/\r?\n/)) {
    const protectedLine = depth > 0 || fenced;
    const bullet = protectedLine ? null : bulletLine.exec(line);
    const numbered = protectedLine || bullet ? null : numberedLine.exec(line);
    if (!protectedLine && !line.trim()) {
      flushParagraph();
      flushList();
    } else if (bullet || numbered) {
      const type = bullet ? "ul" : "ol";
      flushParagraph();
      if (list && list.type !== type) flushList();
      list ??= { type, items: [] };
      list.items.push((bullet ?? numbered)![1]);
    } else if (list && !protectedLine && /^\s+\S/.test(line)) {
      list.items[list.items.length - 1] += `\n${line.trim()}`;
    } else {
      flushList();
      paragraph.push(line);
    }
    depth = Math.max(0, depth + (line.match(/\\\[/g)?.length ?? 0) - (line.match(/\\\]/g)?.length ?? 0));
    if ((line.match(/\x60\x60\x60/g)?.length ?? 0) % 2 === 1) fenced = !fenced;
  }
  flushParagraph();
  flushList();
  return blocks;
}

/**
 * Lesson text as real paragraphs and lists, with inline math and code in each. `phrasing` renders only span-level
 * elements (for places inside a paragraph, button or legend, e.g. glossary popovers and quiz prompts).
 */
export function RichText({ text, decorate, phrasing = false, inline }: {
  text: string;
  decorate?: TextDecorator;
  phrasing?: boolean;
  /** Renders the inline content of one block; defaults to math and code. */
  inline?: (text: string) => ReactNode;
}) {
  const render = inline ?? ((value: string) => <MathText text={value} decorate={decorate} />);
  return (
    <>
      {parseBlocks(text).map((block, index) => {
        if (block.type === "p") return phrasing
          ? <span className="rt-block" key={index}>{render(block.text)}</span>
          : <p key={index}>{render(block.text)}</p>;
        const items = block.items.map((item, itemIndex) => phrasing
          ? <span role="listitem" className="rt-item" key={itemIndex}>{render(item)}</span>
          : <li key={itemIndex}>{render(item)}</li>);
        if (phrasing) return <span role="list" className={`rt-list rt-${block.type}`} key={index}>{items}</span>;
        return block.type === "ul" ? <ul key={index}>{items}</ul> : <ol key={index}>{items}</ol>;
      })}
    </>
  );
}
