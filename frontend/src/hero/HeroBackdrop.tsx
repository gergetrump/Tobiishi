/* The hex hero as the backdrop of the signed-out and onboarding screens. `HeroProvider` sits at the App level so the
 * scene survives from the sign-in cards through onboarding without remounting; screens read it with `useHero()`.
 * When WebGL or the scene fails, a plain sea-coloured fallback with the same handle shape keeps every form usable. */
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from "react";
import { mountHero, type HeroHandle, type HeroTarget } from "./mountHero";
import "./heroCard.css";

export type FormRect = { x: number; y: number; width: number; height: number };

export interface HeroContextValue {
  /** The live scene (or the fallback when it could not start); null until mounted or while inactive. */
  handle: HeroHandle | null;
  /** The scene could not start, so `handle` is the fallback and the screens show their own chooser. */
  failed: boolean;
  /** The backdrop is mounted (or mounting). */
  active: boolean;
  /** Which hex the scene has grown into, null while both hexes are shown. */
  grown: HeroTarget | null;
  setGrown(target: HeroTarget | null): void;
  /** Start mounting the scene (idempotent). */
  activate(): void;
  /** Unmount and destroy the scene. */
  release(): void;
}

const HeroContext = createContext<HeroContextValue | null>(null);

export function useHero(): HeroContextValue {
  const value = useContext(HeroContext);
  if (!value) throw new Error("useHero needs a HeroProvider");
  return value;
}

const viewport = (): FormRect => ({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight });

/** Stand-in handle when the scene cannot run: no animation, the form area is a centred column. */
function fallbackHandle(): HeroHandle {
  const listeners = new Set<(e: { type: "ready" }) => void>();
  setTimeout(() => listeners.forEach(cb => cb({ type: "ready" })), 0);
  return {
    on: cb => { listeners.add(cb as never); return () => { listeners.delete(cb as never); }; },
    growInto: async () => {},
    shrinkBack: async () => {},
    sinkAway: async () => {},
    formArea: () => {
      const { width: W, height: H } = viewport();
      const width = Math.min(440, W - 32);
      const height = Math.min(640, H - 32);
      return { x: Math.round((W - width) / 2), y: Math.round((H - height) / 2), width, height };
    },
    destroy: () => listeners.clear(),
  };
}

export function HeroProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState(false);
  const [handle, setHandle] = useState<HeroHandle | null>(null);
  const [failed, setFailed] = useState(false);
  const [grown, setGrown] = useState<HeroTarget | null>(null);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active || !host.current) return;
    const abort = new AbortController();
    let mounted: HeroHandle | null = null;
    mountHero(host.current, { signal: abort.signal })
      .then(h => {
        if (abort.signal.aborted) { h.destroy(); return; }
        mounted = h;
        setFailed(false);
        setHandle(h);
      })
      .catch(error => {
        if (abort.signal.aborted || (error as Error)?.name === "AbortError") return;
        console.warn("[hero] could not start, using the plain background", error);
        mounted = fallbackHandle();
        setFailed(true);
        setHandle(mounted);
      });
    return () => {
      abort.abort();
      mounted?.destroy();
      setHandle(null);
      setGrown(null);
    };
  }, [active]);

  const activate = useCallback(() => setActive(true), []);
  const release = useCallback(() => setActive(false), []);
  const value = useMemo<HeroContextValue>(
    () => ({ handle, failed, active, grown, setGrown, activate, release }),
    [handle, failed, active, grown, activate, release],
  );

  return (
    <HeroContext.Provider value={value}>
      {active && <div ref={host} className="hero-backdrop" data-grown={grown ?? undefined} />}
      {children}
    </HeroContext.Provider>
  );
}

/** The form area of the scene, re-read on resize. Falls back to the whole viewport until the scene is there. */
export function useFormArea(): FormRect {
  const { handle } = useHero();
  const read = useCallback((): FormRect => {
    const area = handle?.formArea() ?? viewport();
    // On a very short screen (large zoom, landscape phone) the scene's area is too small for a form: use the screen.
    if (area.height < 340) return { x: 16, y: 16, width: Math.max(0, window.innerWidth - 32), height: Math.max(0, window.innerHeight - 32) };
    return area;
  }, [handle]);
  const [rect, setRect] = useState(read);
  useEffect(() => {
    setRect(read());
    const update = () => setRect(read());
    window.addEventListener("resize", update);
    const observer = new ResizeObserver(update);
    observer.observe(document.documentElement);
    return () => { window.removeEventListener("resize", update); observer.disconnect(); };
  }, [read]);
  return rect;
}
