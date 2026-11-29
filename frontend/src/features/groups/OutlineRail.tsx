import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { LessonMath, MathText, plainMathLabel } from "./LessonMath";

export type OutlineState = "done" | "current" | "later";

export type OutlineEntry = {
  key: string;
  /** DOM id of the section the entry scrolls to. */
  id: string;
  /** Short label as lesson text (may contain inline math). */
  label: string;
  /** "1", "2", ... for sections; "?" for the questions entry. */
  number: string;
  kind: "section" | "questions";
  state: OutlineState;
  /** Counts as read (a checkmark), whether or not it is also the current one. */
  read: boolean;
};

const stateWord = (entry: { state: OutlineState; read: boolean }) =>
  entry.state === "current" ? (entry.read ? "you are here, read" : "you are here") : entry.read ? "read" : "not read yet";

function Formula({ formula }: { formula: string }) {
  return /\\[([]/.test(formula) ? <MathText text={formula} /> : <LessonMath latex={formula} display />;
}

function Mark({ read }: { read: boolean }) {
  return read
    ? <svg className="sb-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
    : <span className="sb-mark sb-mark-dot" aria-hidden="true" />;
}

/**
 * The lesson outline of the study-book reader: a rail of section numbers (always in the DOM, hidden when the panel is
 * docked) and the outline panel (title, progress, sections, key formulas, footer). Layout state lives in StudyBookShell.
 */
/** Scrolls `container` just enough to show `element`, without touching any other scroller. */
function keepVisible(container: HTMLElement | null, element: Element | null) {
  if (!container || !element) return;
  const box = container.getBoundingClientRect();
  const item = element.getBoundingClientRect();
  if (item.top < box.top + 8) container.scrollTop += item.top - box.top - 8;
  else if (item.bottom > box.bottom - 8) container.scrollTop += item.bottom - box.bottom + 8;
}

export default function OutlineRail({ title, goalMinutes, entries, percent, formulas, formulasId, onGo, footer, panelOpen, overlay, onClose, panelRef }: {
  title: string;
  goalMinutes?: number;
  entries: OutlineEntry[];
  percent: number;
  formulas?: string[];
  /** DOM id of the key-formulas strip in the text, scrolled to by the rail's formulas button. */
  formulasId?: string;
  onGo: (id: string) => void;
  footer?: ReactNode;
  /** The panel is docked or an overlay is open. */
  panelOpen: boolean;
  /** The panel is an overlay (drawer): it is a modal dialog with a close button. */
  overlay: boolean;
  onClose: () => void;
  panelRef: RefObject<HTMLElement | null>;
}) {
  const hasFormulas = Boolean(formulas?.length);
  type Hover = { what: "formulas" } | { what: "entry"; entry: OutlineEntry };
  const [hover, setHover] = useState<{ item: Hover; top: number }>();
  const hideTimer = useRef(0);
  const railButtons = useRef<HTMLButtonElement[]>([]);
  const currentIndex = Math.max(0, entries.findIndex(entry => entry.state === "current"));
  const railCount = entries.length + (hasFormulas ? 1 : 0);
  const [roving, setRoving] = useState<number>();
  const tabStop = Math.min(roving ?? currentIndex + (hasFormulas ? 1 : 0), Math.max(0, railCount - 1));

  const rail = useRef<HTMLElement>(null);
  const currentKey = entries[currentIndex]?.key;
  // The current section stays in view in the rail and in the panel while the page scrolls.
  useEffect(() => {
    if (!currentKey) return;
    keepVisible(rail.current, rail.current?.querySelector('[aria-current="location"]') ?? null);
    keepVisible(panelRef.current?.querySelector<HTMLElement>(".sb-panel-scroll") ?? null, panelRef.current?.querySelector('[aria-current="location"]') ?? null);
  }, [currentKey, panelOpen, panelRef]);

  function showCard(item: Hover, button: HTMLElement) {
    window.clearTimeout(hideTimer.current);
    setHover({ item, top: button.getBoundingClientRect().top });
  }
  function hideCard() {
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setHover(undefined), 80);
  }
  function railKeys(event: KeyboardEvent<HTMLElement>) {
    const buttons = railButtons.current.filter(Boolean);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    let next = -1;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = Math.min(buttons.length - 1, index + 1);
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = Math.max(0, index - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = buttons.length - 1;
    else if (event.key === "Escape" && hover) { setHover(undefined); event.preventDefault(); return; }
    if (next < 0) return;
    event.preventDefault();
    setRoving(next);
    buttons[next].focus();
  }

  const entryLabel = (entry: OutlineEntry) =>
    `${entry.kind === "questions" ? "Questions" : `Section ${entry.number}`}: ${plainMathLabel(entry.label)}, ${stateWord(entry)}`;

  return (
    <>
      <nav className="sb-rail" ref={rail} aria-label="Lesson sections" onKeyDown={railKeys} data-hidden={panelOpen && !overlay ? "" : undefined}>
        {hasFormulas && (
          <button type="button" className="sb-rnum sb-rnum-f" ref={node => { if (node) railButtons.current[0] = node; }}
            tabIndex={tabStop === 0 ? 0 : -1} aria-label="Key formulas"
            onClick={() => formulasId && onGo(formulasId)}
            onMouseEnter={event => showCard({ what: "formulas" }, event.currentTarget)} onMouseLeave={hideCard}
            onFocus={event => { setRoving(0); showCard({ what: "formulas" }, event.currentTarget); }} onBlur={hideCard}>
            <span aria-hidden="true">ƒ</span>
          </button>
        )}
        {entries.map((entry, index) => {
          const position = index + (hasFormulas ? 1 : 0);
          return (
            <button type="button" className="sb-rnum" key={entry.key} data-state={entry.state}
              ref={node => { if (node) railButtons.current[position] = node; }}
              tabIndex={tabStop === position ? 0 : -1} aria-label={entryLabel(entry)}
              aria-current={entry.state === "current" ? "location" : undefined}
              onClick={() => onGo(entry.id)}
              onMouseEnter={event => showCard({ what: "entry", entry }, event.currentTarget)} onMouseLeave={hideCard}
              onFocus={event => { setRoving(position); showCard({ what: "entry", entry }, event.currentTarget); }} onBlur={hideCard}>
              <span className="sb-rnum-bar" aria-hidden="true" />
              <span aria-hidden="true">{entry.number}</span>
            </button>
          );
        })}
      </nav>

      {hover && !panelOpen && (
        <div className="sb-railcard studybook-surface" role="presentation" style={{ top: Math.max(8, Math.min(window.innerHeight - 200, hover.top - 8)) }}
          onMouseEnter={() => window.clearTimeout(hideTimer.current)} onMouseLeave={hideCard}>
          {hover.item.what === "formulas" ? (
            <>
              <h4>Key formulas</h4>
              <div className="sb-formulas">{formulas!.slice(0, 4).map((formula, index) => <div className="sb-rc-f" key={index}><Formula formula={formula} /></div>)}</div>
            </>
          ) : (
            <>
              <h4><MathText text={hover.item.entry.label} /></h4>
              <p className="sb-rc-meta">{hover.item.entry.kind === "questions" ? "Questions" : `Section ${hover.item.entry.number}`} · {stateWord(hover.item.entry)}</p>
            </>
          )}
        </div>
      )}

      <aside id="sb-outline" className="sb-panel" ref={panelRef} aria-label="Lesson outline" data-open={panelOpen ? "" : undefined}
        role={overlay ? "dialog" : undefined} aria-modal={overlay ? true : undefined}
        // `inert` keeps the collapsed panel out of the tab order and the accessibility tree.
        inert={!panelOpen}>
        <div className="sb-panel-scroll">
        <div className="sb-panel-head">
          <p className="sb-title">{title}</p>
          <span className="sb-pct">{percent}%<span className="sb-sr"> read</span></span>
          {overlay && <button type="button" className="sb-close" aria-label="Close outline" onClick={onClose}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
          </button>}
        </div>
        <div className="sb-meter" aria-hidden="true"><i style={{ transform: `scaleX(${percent / 100})` }} /></div>
        {goalMinutes ? <p className="sb-goal">Reading goal ~{goalMinutes} min</p> : null}
        {hasFormulas && (
          <details className="sb-formulas">
            <summary>Key formulas</summary>
            {formulas!.map((formula, index) => <div className="sb-rc-f" key={index}><Formula formula={formula} /></div>)}
          </details>
        )}
        <ol className="sb-list">
          {entries.map(entry => (
            <li key={entry.key}>
              <button type="button" className="sb-item" data-state={entry.state} data-kind={entry.kind}
                aria-label={entryLabel(entry)} aria-current={entry.state === "current" ? "location" : undefined}
                onClick={() => onGo(entry.id)}>
                <span className="sb-item-n" aria-hidden="true">{entry.number}</span>
                <span className="sb-item-t" aria-hidden="true"><MathText text={entry.label} /></span>
                <Mark read={entry.read} />
              </button>
            </li>
          ))}
        </ol>
        {footer && <div className="sb-panel-foot">{footer}</div>}
        </div>
      </aside>
    </>
  );
}
