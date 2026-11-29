import "./studybook.css";
import { useEffect, useRef, useState, type RefObject } from "react";

/** Scroll progress 0..1 of a scroll container (not the window). Updates on scroll (one rAF per frame), resize
 * and content height changes. `target` is the element or a selector such as ".level-view". */
export function useScrollProgress(target: RefObject<HTMLElement | null> | string, onProgress: (p: number) => void) {
  const cb = useRef(onProgress);
  cb.current = onProgress;
  useEffect(() => {
    const scroller = typeof target === "string" ? document.querySelector<HTMLElement>(target) : target.current;
    if (!scroller) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const range = scroller.scrollHeight - scroller.clientHeight;
      cb.current(range > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / range)) : 0);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    scroller.addEventListener("scroll", schedule, { passive: true });
    const ro = new ResizeObserver(schedule);
    ro.observe(scroller);
    for (const child of scroller.children) ro.observe(child); // content growing changes the scroll range
    const mo = new MutationObserver(schedule); // added or removed sections
    mo.observe(scroller, { childList: true, subtree: true });
    measure();
    return () => {
      scroller.removeEventListener("scroll", schedule);
      ro.disconnect();
      mo.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [target]);
}

/** Thin reading-progress line fixed at the top of the reader. Pass the reader's scroll container. */
export default function ScrollProgressBar({ scrollerRef }: { scrollerRef: RefObject<HTMLElement | null> | string }) {
  const bar = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState(0);
  useScrollProgress(scrollerRef, p => {
    bar.current?.style.setProperty("--p", String(p));
    setPercent(prev => { const next = Math.round(p * 100); return prev === next ? prev : next; });
  });
  return (
    <div ref={bar} className="sb-progress" role="progressbar" aria-label="Reading progress"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <i />
    </div>
  );
}
