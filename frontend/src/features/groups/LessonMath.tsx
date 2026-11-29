import { useEffect, useRef } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

export function LessonMath({ latex, display = false }: { latex: string; display?: boolean }) {
  const node = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (node.current) katex.render(latex, node.current, { displayMode: display, throwOnError: false, trust: false });
  }, [latex, display]);
  return <span className={display ? "lesson-equation" : undefined} ref={node} />;
}

export function MathText({ text }: { text: string }) {
  const parts = text.split(/\\\(([\s\S]*?)\\\)/);
  return parts.map((part, index) => index % 2 ? <LessonMath key={index} latex={part} /> : part);
}
