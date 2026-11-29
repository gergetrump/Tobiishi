import { useEffect, useRef, type RefObject } from "react";
import "./studybook.css";
import IslandPreview from "../../shell/views/IslandPreview";

const narrow = "(max-width: 1100px)";
const nearTop = 80;   // px from the top where the tile is always shown
const step = 6;       // px of movement that counts as a direction change
const lingerMs = 1800; // how long the tile stays after a scroll up, so it can be tapped without covering text at rest

/**
 * Up to 1100px wide the tile hides while the reader scrolls down and shows again on scroll up (then fades away after a short
 * pause) and near the top. `data-away` is the hidden state; CSS never hides it while it has focus.
 */
function useAutoHide(scroller: RefObject<HTMLElement | null> | undefined, tile: RefObject<HTMLButtonElement | null>) {
  useEffect(() => {
    const element = scroller?.current;
    const button = tile.current;
    if (!element || !button || typeof matchMedia === "undefined") return;
    const query = matchMedia(narrow);
    let last = element.scrollTop;
    let timer = 0;
    let held = false;
    const set = (away: boolean) => { if (away) button.setAttribute("data-away", ""); else button.removeAttribute("data-away"); };
    const settle = () => {
      window.clearTimeout(timer);
      if (held || element.scrollTop < nearTop) return;
      timer = window.setTimeout(() => set(true), lingerMs);
    };
    const onScroll = () => {
      if (!query.matches) { set(false); return; }
      const top = element.scrollTop;
      const delta = top - last;
      if (top < nearTop) { window.clearTimeout(timer); set(false); last = top; return; }
      if (delta > step) { window.clearTimeout(timer); set(true); last = top; }
      else if (delta < -step) { set(false); last = top; settle(); }
    };
    const hold = (value: boolean) => () => { held = value; if (value) { window.clearTimeout(timer); set(false); } else settle(); };
    const enter = hold(true), leave = hold(false);
    const onChange = () => { if (!query.matches) { window.clearTimeout(timer); set(false); } else onScroll(); };
    set(query.matches && element.scrollTop >= nearTop);
    element.addEventListener("scroll", onScroll, { passive: true });
    button.addEventListener("pointerenter", enter);
    button.addEventListener("pointerleave", leave);
    button.addEventListener("focus", enter);
    button.addEventListener("blur", leave);
    query.addEventListener("change", onChange);
    return () => {
      window.clearTimeout(timer);
      element.removeEventListener("scroll", onScroll);
      button.removeEventListener("pointerenter", enter);
      button.removeEventListener("pointerleave", leave);
      button.removeEventListener("focus", enter);
      button.removeEventListener("blur", leave);
      query.removeEventListener("change", onChange);
    };
  }, [scroller, tile]);
}

/** Top-left "Back to map" control: a glass tile showing the group's seeded island (static SVG, no WebGL). */
export default function IslandTileButton({ groupId, onBack, label = "Back to map", shortLabel = "Map", scrollerRef }: {
  groupId: string;
  onBack: () => void;
  label?: string;
  /** Shown instead of `label` on narrow screens (<= 800px). */
  shortLabel?: string;
  /** The reading scroll container; with it the tile hides on scroll down up to 1100px. */
  scrollerRef?: RefObject<HTMLElement | null>;
}) {
  const tile = useRef<HTMLButtonElement>(null);
  useAutoHide(scrollerRef, tile);
  return (
    <button type="button" className="sb-tile" ref={tile} aria-label={label} onClick={onBack}>
      <span className="sb-tile-art"><IslandPreview seed={groupId} /></span>
      <span className="sb-tile-label"><span className="sb-tile-arrow" aria-hidden="true">←</span>
        <span className="sb-tile-long" aria-hidden="true">{label}</span><span className="sb-tile-short" aria-hidden="true">{shortLabel}</span>
      </span>
    </button>
  );
}
