import { Fragment, useEffect, useRef, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

export function LessonMath({ latex, display = false }: { latex: string; display?: boolean }) {
  const node = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = node.current;
    if (!element) return;
    katex.render(latex, element, { displayMode: display, throwOnError: false, trust: false });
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
  return text.replace(/\\[()[\]]|\$\$?/g, "").replace(/\s+/g, " ").trim();
}

const mathPattern = /\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$\$([\s\S]+?)\$\$|(?<!\\)\$([^\n$]+?)(?<!\\)\$|\x60\x60\x60(?:latex|tex|math)\s*([\s\S]+?)\x60\x60\x60|(\\begin\{([a-zA-Z*]+)\}[\s\S]+?\\end\{\7\})/g;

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
    const latex = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? match[6];
    pieces.push(<LessonMath key={start} latex={latex} display={Boolean(match[1] ?? match[3] ?? match[5] ?? match[6])} />);
    offset = start + match[0].length;
  }
  if (offset < text.length) pieces.push(plainOrBareMath(text.slice(offset), offset, decorate));
  return pieces;
}
