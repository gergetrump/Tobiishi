import { Fragment, useEffect, useRef, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

export function LessonMath({ latex, display = false }: { latex: string; display?: boolean }) {
  const node = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (node.current) katex.render(latex, node.current, { displayMode: display, throwOnError: false, trust: false });
  }, [latex, display]);
  return <span className={display ? "lesson-equation" : undefined} ref={node} />;
}

const mathPattern = /\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$\$([\s\S]+?)\$\$|(?<!\\)\$([^\n$]+?)(?<!\\)\$|\x60\x60\x60(?:latex|tex|math)\s*([\s\S]+?)\x60\x60\x60|(\\begin\{([a-zA-Z*]+)\}[\s\S]+?\\end\{\7\})/g;

function plainOrBareMath(text: string, key: number): ReactNode {
  if (text.includes("\n")) {
    return text.split(/(\n)/).map((line, index) => (
      <Fragment key={`${key}-${index}`}>{line === "\n" ? line : plainOrBareMath(line, index)}</Fragment>
    ));
  }
  const trimmed = text.trim().replace(/^\x60([^\x60]+)\x60$/, "$1");
  if (/^(?:\\[a-zA-Z]+|[a-zA-Z](?:_\{?\w+\}?)?\s*[:=])/.test(trimmed) && /[=\\]/.test(trimmed) &&
      !/(?:^|\s)[a-zA-Z]{4,}(?:\s|[.,:]|$)/.test(trimmed)) {
    try {
      katex.renderToString(trimmed, { throwOnError: true, trust: false });
      return <LessonMath key={key} latex={trimmed} display />;
    } catch {
      return text;
    }
  }
  return text;
}

export function MathText({ text }: { text: string }) {
  const pieces: ReactNode[] = [];
  let offset = 0;
  for (const match of text.matchAll(mathPattern)) {
    const start = match.index;
    if (start > offset) pieces.push(plainOrBareMath(text.slice(offset, start), offset));
    const latex = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? match[6];
    pieces.push(<LessonMath key={start} latex={latex} display={Boolean(match[1] ?? match[3] ?? match[5] ?? match[6])} />);
    offset = start + match[0].length;
  }
  if (offset < text.length) pieces.push(plainOrBareMath(text.slice(offset), offset));
  return pieces;
}
