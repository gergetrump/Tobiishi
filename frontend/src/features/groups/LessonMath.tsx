import { createContext, Fragment, useContext, useEffect, useRef, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

// ---- Glossary symbols: rendered KaTeX symbols that have a glossary entry get `.tm[data-g]` (see FormulaHover). ----

/** Normalised symbol text -> glossary key. Built by FormulaHover; undefined or empty when the lesson has no glossary. */
export type GlossaryMarks = ReadonlyMap<string, string>;
export const GlossaryMarkContext = createContext<GlossaryMarks | undefined>(undefined);

const greek: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ϵε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ",
  iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ",
  phi: "ϕφ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
  Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω", ell: "ℓ", nabla: "∇", partial: "∂",
};

/** The forms in which a rendered symbol can appear for a glossary key (or text of a symbol in the DOM): "\\theta" -> ["θ"]. */
export function symbolForms(raw: string): string[] {
  let text = raw.trim().replace(/^\\\(([\s\S]*)\\\)$/, "$1").replace(/^\$([\s\S]*)\$$/, "$1");
  text = text.replace(/\\(?:mathbf|mathrm|mathit|mathcal|mathbb|boldsymbol|text|operatorname)\s*\{([^{}]*)\}/g, "$1");
  const accent = /^\\(hat|tilde|bar)\s*\{?\s*([^{}\s]+)\s*\}?$/.exec(text);
  if (accent) {
    return symbolForms(accent[2]).map(base => `${accent[1]}:${base}`);
  }
  let forms = [""];
  for (const piece of text.split(/(\\[a-zA-Z]+)/)) {
    if (!piece) continue;
    const command = /^\\([a-zA-Z]+)$/.exec(piece);
    const options = command ? (greek[command[1]] ? [...greek[command[1]]] : [command[1]]) : [piece.replace(/[{}_\s]/g, "")];
    forms = forms.flatMap(form => options.map(option => form + option));
  }
  return forms.filter(Boolean);
}

/** A stable colour step (0..11) for a term; related symbols (x, x_i) share the step of their base letter. */
export function termStep(key: string) {
  const base = (symbolForms(key)[0] ?? key).replace(/^[a-z]+:/, "").slice(0, 1);
  let hash = 0;
  for (const char of base) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return hash % 12;
}

const zeroWidth = /[\u200b\u2060-\u2064]/g;
const textOf = (node: Element) => (node.textContent ?? "").replace(zeroWidth, "").replace(/\s+/g, "");

/** Marks the symbols of rendered KaTeX that match a glossary key. Only `.katex-html` is touched (never the MathML copy). */
export function markSymbols(root: HTMLElement, marks: GlossaryMarks) {
  if (!marks.size) return;
  const seen = new Set<string>();
  const mark = (node: Element, key: string) => {
    if (!(node instanceof HTMLElement) || node.classList.contains("tm")) return;
    node.classList.add("tm");
    node.dataset.g = key;
    node.style.setProperty("--hue", `var(--v${termStep(key) + 1})`);
    // One tab stop per symbol per equation, so a long derivation is not a wall of tab stops; the others are hover/tap only.
    node.setAttribute("role", "button");
    node.setAttribute("aria-label", `Explain ${plainMathLabel(key)}`);
    node.tabIndex = seen.has(key) ? -1 : 0;
    seen.add(key);
  };
  for (const html of root.querySelectorAll(".katex-html")) {
    for (const accent of html.querySelectorAll(".mord.accent")) {
      const body = accent.querySelector(".accent-body");
      const base = [...accent.querySelectorAll(".mord")].find(node => !node.closest(".accent-body") && !node.firstElementChild);
      if (!body || !base) continue;
      const mark1 = textOf(body);
      const kind = /[\^ˆ̂]/.test(mark1) ? "hat" : /[~˜̃]/.test(mark1) ? "tilde" : /[¯‾ˉ]/.test(mark1) ? "bar" : "";
      const key = kind && marks.get(`${kind}:${textOf(base)}`);
      if (key) mark(accent, key);
    }
    for (const script of html.querySelectorAll(".msupsub")) {
      const outer = script.parentElement;
      const base = outer?.firstElementChild;
      if (!outer || !base || base === script || outer.classList.contains("tm")) continue;
      const baseText = textOf(base);
      const key = baseText.length <= 3 ? marks.get(baseText + textOf(script)) : undefined;
      if (key) mark(outer, key);
    }
    for (const leaf of html.querySelectorAll(".mord, .mop")) {
      if (leaf.firstElementChild || leaf.closest(".tm") || leaf.closest(".msupsub")) continue;
      const text = textOf(leaf);
      const key = text && text.length <= 3 ? marks.get(text) : undefined;
      if (key) mark(leaf, key);
    }
  }
}

export function LessonMath({ latex, display = false }: { latex: string; display?: boolean }) {
  const node = useRef<HTMLSpanElement>(null);
  const marks = useContext(GlossaryMarkContext);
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
    if (marks) markSymbols(element, marks);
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
  }, [latex, display, marks]);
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
