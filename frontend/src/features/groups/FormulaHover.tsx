import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { LessonMath, RichText, plainMathLabel, symbolForms, termStep, type GlossaryMarks, type TextDecorator } from "./LessonMath";

type Glossary = Record<string, { text: string }> | undefined;

/** Keys written as a symbol ("P", "\\theta", "w_i") are matched in formulas only; the other keys are words matched in plain text. */
export const isSymbolKey = (key: string) => /[\\_^{}]/.test(key) || [...key.trim()].length === 1;

const usable = (glossary: Glossary) => Object.keys(glossary ?? {}).filter(key => key.trim() && glossary?.[key]?.text);

/** Normalised symbol text -> glossary key, for marking the symbols of rendered formulas (see `markSymbols`). */
export function useGlossaryMarks(glossary: Glossary): GlossaryMarks | undefined {
  return useMemo(() => {
    const marks = new Map<string, string>();
    for (const key of usable(glossary)) for (const form of symbolForms(key)) if (!marks.has(form)) marks.set(form, key);
    return marks.size ? marks : undefined;
  }, [glossary]);
}

const escapePattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Wraps whole-word occurrences (case-insensitive) of the glossary's word keys in plain text with a focusable `.tm` button. */
export function useGlossaryWords(glossary: Glossary): TextDecorator | undefined {
  return useMemo(() => {
    const terms = usable(glossary).filter(key => !isSymbolKey(key)).sort((a, b) => b.length - a.length);
    if (!terms.length) return undefined;
    const lower = new Map(terms.map(term => [term.toLowerCase(), term]));
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${terms.map(escapePattern).join("|")})(?![\\p{L}\\p{N}_])`, "giu");
    return (plain: string, key: string) => {
      const pieces: ReactNode[] = [];
      let offset = 0;
      for (const match of plain.matchAll(pattern)) {
        const term = lower.get(match[0].toLowerCase());
        if (!term) continue;
        if (match.index > offset) pieces.push(plain.slice(offset, match.index));
        pieces.push(
          <button type="button" className="tm tm-word" key={`${key}-${match.index}`} data-g={term}
            style={{ "--hue": `var(--v${termStep(term) + 1})` } as CSSProperties}>{match[0]}</button>,
        );
        offset = match.index + match[0].length;
      }
      if (!pieces.length) return plain;
      if (offset < plain.length) pieces.push(plain.slice(offset));
      return pieces;
    };
  }, [glossary]);
}

type Active = { el: HTMLElement; key: string };
type Placement = { left: number; top: number; ax: number; below: boolean };

/**
 * ONE shared explanation card for every marked symbol or glossary word (`.tm[data-g]`) inside `rootRef`: hover, focus or
 * tap shows it; Escape, blur, scrolling or a tap elsewhere closes it. It is `position: fixed`, so nothing moves.
 * Render it outside the `GlossaryMarkContext` provider so the symbols inside the card are not marked themselves.
 */
export default function FormulaHoverCard({ glossary, rootRef }: { glossary: Glossary; rootRef: RefObject<HTMLElement | null> }) {
  const card = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [placement, setPlacement] = useState<Placement>();
  const [tick, setTick] = useState(0);
  const timer = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const tmOf = (target: EventTarget | null) => target instanceof Element ? target.closest<HTMLElement>(".tm[data-g]") : null;
    const inCard = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(".sb-tip"));
    const show = (el: HTMLElement) => {
      window.clearTimeout(timer.current);
      const key = el.dataset.g;
      if (!key || !glossary?.[key]?.text) return;
      setActive(previous => previous?.el === el ? previous : { el, key });
    };
    const hide = (now: boolean) => {
      window.clearTimeout(timer.current);
      if (now) setActive(null);
      else timer.current = window.setTimeout(() => setActive(null), 140);
    };
    const over = (event: PointerEvent) => {
      const symbol = tmOf(event.target);
      if (symbol && event.pointerType !== "touch") show(symbol);
      else if (inCard(event.target)) window.clearTimeout(timer.current);
    };
    const out = (event: PointerEvent) => {
      const from = tmOf(event.target) ?? (inCard(event.target) ? card.current : null);
      if (!from) return;
      const to = event.relatedTarget;
      if (to instanceof Node && (from.contains(to) || inCard(to) || tmOf(to) === activeRef.current?.el)) return;
      hide(false);
    };
    const focusIn = (event: FocusEvent) => { const symbol = tmOf(event.target); if (symbol) show(symbol); };
    const focusOut = (event: FocusEvent) => {
      if (tmOf(event.target) && !inCard(event.relatedTarget)) hide(false);
    };
    const click = (event: MouseEvent) => {
      const symbol = tmOf(event.target);
      if (symbol) show(symbol);
      else if (!inCard(event.target)) hide(true);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !activeRef.current) return;
      // Handled before the reader sees it (it ignores a prevented Escape): the first Escape only closes the card.
      event.preventDefault();
      hide(true);
    };
    const scroll = () => {
      const current = activeRef.current;
      if (!current) return;
      if (document.activeElement === current.el) setTick(value => value + 1);
      else hide(true);
    };
    root.addEventListener("pointerover", over);
    root.addEventListener("pointerout", out);
    root.addEventListener("focusin", focusIn);
    root.addEventListener("focusout", focusOut);
    root.addEventListener("click", click);
    root.addEventListener("keydown", key);
    root.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", scroll);
    return () => {
      window.clearTimeout(timer.current);
      root.removeEventListener("pointerover", over);
      root.removeEventListener("pointerout", out);
      root.removeEventListener("focusin", focusIn);
      root.removeEventListener("focusout", focusOut);
      root.removeEventListener("click", click);
      root.removeEventListener("keydown", key);
      root.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", scroll);
    };
  }, [glossary, rootRef]);

  // Mark the symbol the card belongs to and tie them together for assistive technology.
  useEffect(() => {
    const el = active?.el;
    if (!el) return;
    el.classList.add("on");
    el.setAttribute("aria-describedby", "sb-formula-card");
    return () => { el.classList.remove("on"); el.removeAttribute("aria-describedby"); };
  }, [active]);

  // Place the card above the symbol (or the whole equation), below it when there is no room above.
  useLayoutEffect(() => {
    const el = active?.el;
    const node = card.current;
    if (!el || !node) { setPlacement(undefined); return; }
    if (!el.isConnected) { setActive(null); return; }
    const box = el.getBoundingClientRect();
    const block = el.closest(".katex-display")?.getBoundingClientRect() ?? box;
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    const gap = 10;
    const margin = 8;
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, box.left + box.width / 2 - width / 2));
    const roomAbove = block.top - gap - margin;
    const roomBelow = window.innerHeight - block.bottom - gap - margin;
    const below = height > roomAbove && roomBelow > roomAbove;
    const top = below ? block.bottom + gap : block.top - height - gap;
    const ax = Math.max(14, Math.min(width - 14, box.left + box.width / 2 - left));
    setPlacement(previous => previous && previous.left === left && previous.top === top && previous.ax === ax && previous.below === below ? previous : { left, top, ax, below });
  }, [active, tick]);

  const entry = active ? glossary?.[active.key] : undefined;
  const symbol = active ? isSymbolKey(active.key) : false;
  const hidden = active?.el.closest('[aria-hidden="true"]') ?? null;
  return (
    <>
      {active && entry && (
        <div ref={card} id="sb-formula-card" role="tooltip" className="sb-tip studybook-surface" data-below={placement?.below ? "" : undefined}
          data-ready={placement ? "" : undefined}
          style={{
            "--hue": `var(--v${termStep(active.key) + 1})`, left: placement?.left ?? 0, top: placement?.top ?? 0, "--ax": `${placement?.ax ?? 20}px`,
          } as CSSProperties}>
          <div className="sb-tip-head">
            <span className="sb-tip-term">{symbol
              ? <LessonMath latex={active.key.trim().replace(/^\\\(([\s\S]*)\\\)$/, "$1")} />
              : active.key}</span>
            <span className="sb-tip-kind">{symbol ? "symbol" : "term"}</span>
          </div>
          <div className="sb-tip-body"><RichText text={entry.text} /></div>
          <span className="sb-tip-arrow" aria-hidden="true" />
        </div>
      )}
      {/* The symbols of a formula sit inside KaTeX's aria-hidden copy, so say what the card shows to screen readers too. */}
      <span className="sb-sr" role="status">{active && entry && hidden ? `${plainMathLabel(active.key)}: ${plainMathLabel(entry.text)}` : ""}</span>
    </>
  );
}
