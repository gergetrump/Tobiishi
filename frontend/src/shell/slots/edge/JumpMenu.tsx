/* "Jump to" menu: one trigger button and a panel (popover on desktop, bottom sheet on narrow screens) to frame a course,
 * a topic or a friend. Pattern: combobox search field + listbox with grouped options; focus stays in the field. */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { MapHandle, MapInput } from "../../../map/contract";
import { buildSections, STATUS_LABEL, type JumpRow } from "./jumpItems";

export interface JumpMenuProps {
  handle: MapHandle;
  input: MapInput;
  /** Cognito subject of the signed-in user, when known. */
  userId?: string;
  /** Opens the "Discover study groups" page; the menu closes first. Hidden when not given. */
  onDiscover?(): void;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toLocaleUpperCase();
}

function Glyph({ status }: { status: NonNullable<JumpRow["status"]> }) {
  return <span className={`edge-glyph edge-glyph-${status}`} aria-hidden="true">{status === "done" ? "✓" : status === "fogged" ? "☁" : status === "generated" ? "●" : "○"}</span>;
}

export default function JumpMenu({ handle, input, userId, onDiscover }: JumpMenuProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const discover = useRef<HTMLButtonElement>(null);
  const uid = useId();

  const sections = useMemo(() => buildSections(input, userId, query), [input, userId, query]);
  const rows = useMemo(() => sections.flatMap(s => s.rows), [sections]);
  const optionId = (i: number) => `${uid}-o${i}`;

  const show = () => { setQuery(""); setActive(0); setOpen(true); };
  const hide = () => { setOpen(false); trigger.current?.focus(); };

  useEffect(() => { if (open) field.current?.focus(); }, [open]);
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    if (open) list.current?.querySelector(`#${CSS.escape(optionId(active))}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]); // eslint-disable-line react-hooks/exhaustive-deps

  // "J" opens the menu, unless the user types somewhere or a page covers the map.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key.toLowerCase() !== "j" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (!trigger.current || trigger.current.closest("[inert]")) return;
      e.preventDefault();
      show();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (row: JumpRow) => {
    const t = row.target;
    if (t.kind === "island") handle.flyToIsland(t.islandId);
    else if (t.kind === "topic") handle.flyToTopic(t.islandId, t.topicId);
    else handle.flyToMember(t.memberId, t.islandId);
    hide();
  };

  const onFieldKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(a + 1, rows.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === "Home" && e.ctrlKey) { e.preventDefault(); setActive(0); }
    else if (e.key === "End" && e.ctrlKey) { e.preventDefault(); setActive(rows.length - 1); }
    else if (e.key === "Enter") { e.preventDefault(); if (rows[active]) go(rows[active]); }
  };

  // Escape closes (and must not reach the shell's own handler); Tab cycles between the field and the close button.
  const onPanelKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hide(); }
    else if (e.key === "Tab") {
      e.preventDefault();
      const order: HTMLElement[] = [];
      for (const el of [field.current, close.current, discover.current]) if (el) order.push(el);
      const at = order.indexOf(document.activeElement as HTMLElement);
      order[(at + (e.shiftKey ? order.length - 1 : 1)) % order.length]?.focus();
    }
  };

  let flat = -1;
  return (
    <>
      <button ref={trigger} type="button" className="edge-jump-btn" aria-haspopup="dialog" aria-expanded={open}
        aria-label="Jump to" title="Jump to (J)" onClick={() => (open ? hide() : show())}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M15.8 8.2l-2.1 5.5-5.5 2.1 2.1-5.5z" />
        </svg>
      </button>
      {open && (
        <>
          <div className="edge-scrim" data-interactive onClick={hide} />
          <div className="edge-panel" data-interactive role="dialog" aria-label="Jump to" onKeyDown={onPanelKey}>
            <div className="edge-panel-head">
              <input ref={field} className="edge-search" type="text" role="combobox" aria-expanded="true" aria-controls={`${uid}-list`}
                aria-activedescendant={rows.length ? optionId(active) : undefined} aria-autocomplete="list" aria-label="Search courses, topics and friends"
                placeholder="Search courses, topics, friends" autoComplete="off" spellCheck={false} value={query}
                onChange={e => setQuery(e.target.value)} onKeyDown={onFieldKey} />
              <button ref={close} type="button" className="edge-close" aria-label="Close" onClick={hide}>×</button>
            </div>
            <div className="edge-list" id={`${uid}-list`} role="listbox" aria-label="Places" ref={list}>
              {sections.map(s => (
                <div key={s.key} role="group" aria-labelledby={`${uid}-g-${s.key}`} className="edge-group">
                  <div className="edge-group-title" id={`${uid}-g-${s.key}`}>{s.title}</div>
                  {s.rows.map(row => {
                    const i = ++flat;
                    const label = row.status ? `${row.label}, ${row.percent ? `${row.percent}% read` : STATUS_LABEL[row.status]}` : row.hint ? `${row.label}, ${row.hint}` : row.label;
                    return (
                      <div key={row.key} id={optionId(i)} role="option" aria-selected={i === active} aria-label={label}
                        className={`edge-opt edge-depth-${row.depth}${row.status ? ` edge-st-${row.status}` : ""}${i === active ? " is-active" : ""}`}
                        onClick={() => go(row)} onMouseMove={() => i !== active && setActive(i)}>
                        {row.member && (
                          <span className="edge-avatar" aria-hidden="true">
                            {row.member.avatarUrl ? <img src={row.member.avatarUrl} alt="" /> : initials(row.member.name)}
                          </span>
                        )}
                        {row.status && <Glyph status={row.status} />}
                        <span className="edge-opt-text">
                          <span className="edge-opt-label">{row.label}</span>
                          {row.hint && <span className="edge-opt-hint">{row.hint}</span>}
                        </span>
                        {row.status === "fogged" && <span className="edge-opt-note">not generated yet</span>}
                        {row.status === "done" && row.depth === 1 && <span className="edge-opt-note">Done</span>}
                        {row.percent !== undefined && <span className="edge-opt-note">{row.percent}%</span>}
                      </div>
                    );
                  })}
                </div>
              ))}
              {rows.length === 0 && (
                <p className="edge-empty" role="status">
                  {query.trim() ? "Nothing matches." : "No courses yet."}
                </p>
              )}
            </div>
            {onDiscover && (
              <div className="edge-foot">
                <button ref={discover} type="button" className="edge-discover"
                  onClick={() => { setOpen(false); onDiscover(); }}>Discover study groups</button>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
