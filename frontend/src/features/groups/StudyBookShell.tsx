import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import OutlineRail, { type OutlineEntry } from "./OutlineRail";
import "./studybookLayout.css";

type Layout = "wide" | "mid" | "narrow";
const railPreference = "tobiishi.studybook.rail";

const layoutFor = (width: number): Layout => width >= 1100 ? "wide" : width > 800 ? "mid" : "narrow";

function readPreference(): "open" | "rail" {
  try {
    return localStorage.getItem(railPreference) === "rail" ? "rail" : "open";
  } catch {
    return "open";
  }
}

const focusable = 'a[href], button:not([disabled]), input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

/**
 * Layout of the study-book reader: the outline rail on the left (docked panel from 1100px, a rail of numbers that opens
 * as an overlay panel from 801px, a drawer behind a floating button up to 800px) and the reading column beside it.
 * `[` toggles the panel; Escape closes the overlay. Render it inside the reader's scroll container.
 */
export default function StudyBookShell({ title, goalMinutes, entries, percent, formulas, formulasId, onGo, footer, children }: {
  title: string;
  goalMinutes?: number;
  entries: OutlineEntry[];
  percent: number;
  formulas?: string[];
  formulasId?: string;
  /** Scrolls to the element with this id. */
  onGo: (id: string) => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const [layout, setLayout] = useState<Layout>(() => layoutFor(window.innerWidth));
  const [preference, setPreference] = useState(readPreference);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const docked = layout === "wide" && preference === "open";
  const overlay = layout !== "wide" && overlayOpen;
  const panelOpen = docked || overlay;

  useEffect(() => {
    const onResize = () => setLayout(layoutFor(window.innerWidth));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const close = useCallback(() => {
    setOverlayOpen(false);
    const back = opener.current;
    opener.current = null;
    // Return focus to what opened the drawer, unless the user has already moved on.
    requestAnimationFrame(() => { if (back?.isConnected && (!document.activeElement || document.activeElement === document.body || panel.current?.contains(document.activeElement))) back.focus(); });
  }, []);

  const toggle = useCallback((from?: HTMLElement | null) => {
    if (overlay) { close(); return; }
    if (layout === "wide") {
      const next = preference === "open" ? "rail" : "open";
      setPreference(next);
      try { localStorage.setItem(railPreference, next); } catch { /* the choice then lasts for this visit */ }
      return;
    }
    opener.current = from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setOverlayOpen(true);
  }, [overlay, layout, preference, close]);

  // `[` toggles the outline, except while typing.
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "[" || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea, select, [contenteditable]")) return;
      event.preventDefault();
      toggleRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // A drawer that outlives a resize to the wide layout would have nothing to close.
  useEffect(() => { if (layout === "wide") setOverlayOpen(false); }, [layout]);

  // Move focus into the overlay when it opens.
  useEffect(() => {
    if (!overlay) return;
    const target = panel.current?.querySelector<HTMLElement>('.sb-item[aria-current="location"]') ?? panel.current?.querySelector<HTMLElement>(focusable);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }, [overlay]);

  function panelKeys(event: KeyboardEvent<HTMLElement>) {
    if (!overlay) return;
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    const items = [...(panel.current?.querySelectorAll<HTMLElement>(focusable) ?? [])].filter(item => item.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  const go = (id: string) => {
    if (overlay) { setOverlayOpen(false); opener.current = null; }
    onGo(id);
  };

  return (
    <div className="sb-shell" data-layout={layout} data-docked={docked ? "" : undefined} data-overlay={overlay ? "" : undefined} onKeyDown={panelKeys}>
      <OutlineRail title={title} goalMinutes={goalMinutes} entries={entries} percent={percent} formulas={formulas} formulasId={formulasId}
        onGo={go} footer={footer} panelOpen={panelOpen} overlay={overlay} onClose={close} panelRef={panel} />
      {layout !== "narrow" && (
        <button type="button" className="sb-edge" aria-expanded={panelOpen} aria-controls="sb-outline"
          aria-label={`${panelOpen ? "Collapse" : "Expand"} the lesson outline ([)`} title="Outline ([)"
          onClick={event => toggle(event.currentTarget)}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
        </button>
      )}
      {layout === "narrow" && (
        <button type="button" className="sb-fab" aria-haspopup="dialog" aria-expanded={false} aria-controls="sb-outline"
          onClick={event => toggle(event.currentTarget)}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h7" /></svg>
          <span>Outline</span><span className="sb-fab-pct">{percent}%</span>
        </button>
      )}
      {overlay && <div className="sb-scrim" aria-hidden="true" onClick={close} />}
      <div className="sb-main">{children}</div>
    </div>
  );
}
