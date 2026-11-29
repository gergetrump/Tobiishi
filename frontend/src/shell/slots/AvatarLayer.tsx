/* Slot owned by the avatars lane: round profile pictures on the map pins. Hover shows the completed buildings, a
 * click bounces the avatar and opens a tag card. Positions come from `handle.projectToScreen`, polled once per frame
 * (the engine has no frame callback) and written straight to the DOM; React state only changes when the clusters,
 * the selection or the hover change. Pins closer than `CLUSTER_PX` collapse into one face with a "+N" badge that
 * opens a list on hover or tap. */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { MapApi } from "../../map";
import type { MapHandle, MapInput } from "../../map/contract";
import { useMapEvents } from "../useMapEvents";
import { BadgePopover, Face, TagCard } from "./avatars/Parts";
import { buildPins, cluster, pinKey, type PinModel } from "./avatars/model";
import "./avatars/avatars.css";

export interface AvatarLayerProps {
  /** The mounted map: `projectToScreen("member", id, islandId)`, `flyToMember`, events via `useMapEvents`. */
  handle: MapHandle;
  /** The data currently shown on the map (`input.members`). */
  input: MapInput;
  /** The session's API, used to find the signed-in user (the "You" marker). */
  api: MapApi;
}

const CLUSTER_PX = 34;
const LEAVE_MS = 140;
const EDGE = 8;
/** Camera zoom (0 close .. 1 whole map) above which pins fade out; the engine hides its own badges at 0.9. */
const FAR_ZOOM = 0.9;

function useCurrentUserId(api: MapApi): string | null {
  const [me, setMe] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.currentUserId().then(id => { if (live) setMe(id); }, () => { /* no "You" marker without it */ });
    return () => { live = false; };
  }, [api]);
  return me;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return reduced;
}

export default function AvatarLayer({ handle, input, api }: AvatarLayerProps) {
  const pins = useMemo(() => buildPins(input), [input]);
  const byKey = useMemo(() => new Map(pins.map(pin => [pin.key, pin])), [pins]);
  const me = useCurrentUserId(api);
  const reduced = usePrefersReducedMotion();

  const [groups, setGroups] = useState<string[][]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [pinnedFan, setPinnedFan] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [engineHover, setEngineHover] = useState<string | null>(null);
  const [bounce, setBounce] = useState<{ key: string; n: number }>({ key: "", n: 0 });

  const layer = useRef<HTMLDivElement>(null);
  const anchors = useRef(new Map<string, HTMLElement>());
  const buttons = useRef(new Map<string, HTMLElement>());
  const groupsRef = useRef<string[][]>([]);
  const leave = useRef(0);
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const hasPins = pins.length > 0;

  // Selection: drop it when the member disappears.
  useEffect(() => {
    if (selected && !byKey.has(selected)) setSelected(null);
  }, [byKey, selected]);

  // Position loop: only while there are pins and the tab is visible.
  useEffect(() => {
    if (!hasPins) { groupsRef.current = []; setGroups([]); return; }
    let frame = 0;
    let signature = "";
    const tick = () => {
      frame = requestAnimationFrame(tick);
      // A page (Settings, profile, groups) covers the map and makes it inert: skip the projection and layout reads.
      if (layer.current?.closest("[inert]")) return;
      // Zoomed out far, a wall of faces helps nobody (the engine hides its own badges at the same level).
      const far = handle.getZoom() > FAR_ZOOM ? "1" : "";
      const root = layer.current;
      if (root && root.dataset.far !== far) root.dataset.far = far;
      const placed: { key: string; x: number; y: number }[] = [];
      for (const pin of pinsRef.current) {
        const at = handle.projectToScreen("member", pin.member.id, pin.member.islandId);
        if (at && at.visible) placed.push({ key: pin.key, x: at.x, y: at.y });
      }
      const next = cluster(placed, CLUSTER_PX);
      const sig = next.map(g => g.join("\u0000")).join("\u0001");
      if (sig !== signature) { signature = sig; groupsRef.current = next; setGroups(next); }
      const pos = new Map(placed.map(p => [p.key, p]));
      const width = layer.current?.clientWidth ?? window.innerWidth;
      for (const g of groupsRef.current) {
        const el = anchors.current.get(g[0]);
        const at = pos.get(g[0]);
        if (!el || !at) continue;
        const t = `translate3d(${Math.round(at.x * 2) / 2}px,${Math.round(at.y * 2) / 2}px,0)`;
        if (el.style.transform !== t) {
          el.style.transform = t;
          el.style.zIndex = String(Math.round(at.y));
        }
        const float = el.querySelector<HTMLElement>("[data-av-float]");
        if (float) {
          const w = float.offsetWidth, h = float.offsetHeight;
          const below = at.y - 64 - h < EDGE;
          const shift = Math.max(EDGE - (at.x - w / 2), Math.min(0, width - EDGE - (at.x + w / 2)));
          float.style.setProperty("--shift", `${Math.round(shift)}px`);
          const side = below ? "below" : "above";
          if (float.dataset.flip !== side) float.dataset.flip = side;
        }
      }
    };
    const start = () => { if (!frame) frame = requestAnimationFrame(tick); };
    const stop = () => { cancelAnimationFrame(frame); frame = 0; };
    const visibility = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", visibility);
    visibility();
    return () => { document.removeEventListener("visibilitychange", visibility); stop(); };
  }, [handle, hasPins]);

  const keyFor = useCallback((memberId: string, islandId?: string) => {
    if (islandId !== undefined) return pinKey(islandId, memberId);
    return pinsRef.current.find(pin => pin.member.id === memberId)?.key ?? null;
  }, []);

  const select = useCallback((key: string | null) => {
    setSelected(key);
    setPinnedFan(null);
    if (key) setBounce(prev => ({ key, n: prev.key === key ? prev.n + 1 : 1 }));
  }, []);

  useMapEvents(handle, event => {
    if (event.type === "memberSelect") {
      const key = keyFor(event.memberId, event.islandId);
      if (key && byKey.has(key)) select(key);
    } else if (event.type === "memberHover") {
      setEngineHover(event.memberId === null ? null : keyFor(event.memberId, event.islandId));
    }
  }, ["memberSelect", "memberHover"] as const);

  // Escape and clicks elsewhere close the tag (and a tapped cluster list).
  const anyOpen = selected !== null || pinnedFan !== null;
  useEffect(() => {
    if (!anyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || layer.current?.closest("[inert]")) return;
      const key = selected ?? pinnedFan;
      setSelected(null);
      setPinnedFan(null);
      if (key) buttons.current.get(groupsRef.current.find(g => g.includes(key))?.[0] ?? key)?.focus({ preventScroll: true });
    };
    const onDown = (e: PointerEvent) => {
      if (layer.current?.closest("[inert]")) return;
      if ((e.target as Element | null)?.closest?.("[data-av-item]")) return;
      setSelected(null);
      setPinnedFan(null);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown, true); };
  }, [anyOpen, selected, pinnedFan]);

  useEffect(() => () => window.clearTimeout(leave.current), []);
  const enter = (key: string) => { window.clearTimeout(leave.current); setHot(key); };
  const out = () => { window.clearTimeout(leave.current); leave.current = window.setTimeout(() => setHot(null), LEAVE_MS); };

  const goTo = (pin: PinModel) => {
    setSelected(null);
    if (pin.last) handle.flyToTopic(pin.member.islandId, pin.last.id);
    else handle.flyToMember(pin.member.id, pin.member.islandId);
  };

  const isYou = (pin: PinModel) => me !== null && pin.member.id === me;
  const aria = (pin: PinModel) =>
    `${pin.member.name}${isYou(pin) ? " (you)" : ""}, ${pin.done.length} of ${pin.total} buildings completed`;
  const bounceClass = (key: string) => (bounce.key === key && bounce.n > 0 ? ` av-bounce-${bounce.n % 2 ? "a" : "b"}` : "");
  const remember = (key: string) => (el: HTMLElement | null) => { if (el) buttons.current.set(key, el); else buttons.current.delete(key); };

  const pinButton = (pin: PinModel, extra?: ReactNode) => (
    <button
      type="button"
      className={`av-btn${isYou(pin) ? " av-you-ring" : ""}`}
      ref={remember(pin.key)}
      aria-label={aria(pin)}
      aria-haspopup="dialog"
      aria-expanded={selected === pin.key}
      onClick={() => select(selected === pin.key ? null : pin.key)}
      onFocus={() => setFocused(pin.key)}
      onBlur={() => setFocused(null)}
    >
      <span className={`av-face${bounceClass(pin.key)}`}><Face pin={pin} size={40} /></span>
      <span className="av-tail" aria-hidden="true" />
      {extra}
    </button>
  );

  return (
    <div ref={layer} className={`av-layer${reduced ? " av-reduced" : ""}`}>
      {groups.map(group => {
        const leader = byKey.get(group[0]);
        if (!leader) return null;
        const members = group.map(key => byKey.get(key)).filter((p): p is PinModel => Boolean(p));
        const open = selected !== null && group.includes(selected);
        const shown = open ? byKey.get(selected) ?? leader : leader;
        const many = members.length > 1;
        const hovered = [hot, focused, engineHover].some(k => k !== null && group.includes(k));
        const fan = many && !open && (hovered || (pinnedFan !== null && group.includes(pinnedFan)));
        return (
          <div
            key={many ? `${group[0]}+` : group[0]}
            className={`av-anchor${open || fan ? " av-open" : ""}`}
            data-av-item
            ref={el => { if (el) anchors.current.set(group[0], el); else anchors.current.delete(group[0]); }}
            onPointerEnter={() => enter(group[0])}
            onPointerLeave={out}
          >
            {many ? (
              <button
                type="button"
                className="av-btn av-cluster"
                ref={remember(group[0])}
                aria-label={`${members.length} people here: ${members.map(p => p.member.name).join(", ")}`}
                aria-expanded={fan || open}
                onClick={() => (open ? select(null) : setPinnedFan(pinnedFan === group[0] ? null : group[0]))}
                onFocus={() => setFocused(group[0])}
                onBlur={() => setFocused(null)}
              >
                <span className={`av-face${bounceClass(shown.key)}`}><Face pin={shown} size={40} /></span>
                <span className="av-tail" aria-hidden="true" />
                <span className="av-plus" aria-hidden="true">+{members.length - 1}</span>
              </button>
            ) : pinButton(leader, isYou(leader) ? <span className="av-you" aria-hidden="true">You</span> : null)}
            {open && <TagCard pin={shown} you={isYou(shown)} onClose={() => select(null)} onGo={() => goTo(shown)} />}
            {!open && hovered && !many && <BadgePopover pin={leader} />}
            {fan && (
              <div className="av-fan" data-av-float data-interactive role="group" aria-label="People on this spot">
                {members.map(pin => (
                  <button
                    key={pin.key}
                    type="button"
                    className={`av-row${isYou(pin) ? " av-you-ring" : ""}`}
                    aria-label={aria(pin)}
                    onClick={() => select(pin.key)}
                  >
                    <Face pin={pin} size={28} />
                    <span className="av-row-name">{pin.member.name}{isYou(pin) ? " (you)" : ""}</span>
                    <span className="av-row-n">{pin.done.length}/{pin.total}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
