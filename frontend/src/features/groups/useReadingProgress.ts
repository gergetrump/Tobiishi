import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export type ProgressItem = {
  /** Stable key stored in localStorage (the section title, or "questions"). */
  key: string;
  /** DOM id of the element that holds the item. */
  id: string;
};

type Stored = { read: string[]; quiz: boolean };

/** Reports the chapter's reading percent to the server and tells what the server already knows. */
export type ReadingSync = {
  /** Percent the server (or the map) already has for this user and chapter: 100 for a completed chapter, 0 when unknown. */
  known: number;
  /** One request; rejects when it should be retried later (429/503, network). Keep the identity stable per chapter. */
  send(percent: number, options?: { keepalive?: boolean }): Promise<void>;
};

/** Quiet time after the last change before a report is sent, and the minimum gap between two reports of a chapter. */
export const REPORT_DELAY_MS = 4000;
/** After a failed report the next scheduled one waits this long (a flush on close ignores it). */
export const REPORT_BACKOFF_MS = 20000;

/**
 * Debounced, monotonic reporting of one chapter's percent. Pure of React so it can be exercised directly.
 * `push` schedules a report when the percent is above what was last sent or known; `flush` sends at once (use keepalive
 * there, the page may be closing); a failed send is taken back so the next change or flush tries again.
 */
export function createReportScheduler(send: ReadingSync["send"], known: number, clock: { now(): number } = Date) {
  let sent = known;
  let latest = known;
  let lastAt = -Infinity;
  let backoffUntil = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = (keepalive: boolean) => {
    clearTimeout(timer);
    timer = undefined;
    if (latest <= sent) return;
    const value = latest;
    const previous = sent;
    sent = value;
    lastAt = clock.now();
    const failed = () => { if (sent === value) sent = previous; backoffUntil = clock.now() + REPORT_BACKOFF_MS; };
    try { send(value, keepalive ? { keepalive: true } : undefined).catch(failed); } catch { failed(); }
  };
  return {
    push(percent: number) {
      latest = Math.max(latest, percent);
      if (latest <= sent) return;
      clearTimeout(timer);
      const wait = Math.max(REPORT_DELAY_MS, lastAt + REPORT_DELAY_MS - clock.now(), backoffUntil - clock.now());
      timer = setTimeout(() => run(false), wait);
    },
    /** The server learned about a percent through another way (another tab, the map). */
    known(percent: number) { sent = Math.max(sent, percent); latest = Math.max(latest, sent); },
    flush() { run(true); },
    cancel() { clearTimeout(timer); timer = undefined; },
  };
}

const prefix = "tobiishi.reading.v1";

/** localStorage key of the reading state of one topic for one user. */
export const readingStorageKey = (user: string, groupId: string, topicId: string) =>
  `${prefix}:${user}:${groupId}:${topicId}`;

function load(storageKey: string): Stored {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Partial<Stored> | null;
    return {
      read: Array.isArray(value?.read) ? value.read.filter((key): key is string => typeof key === "string") : [],
      quiz: value?.quiz === true,
    };
  } catch {
    return { read: [], quiz: false };
  }
}

function save(storageKey: string, value: Stored) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
  } catch {
    // Private mode or a full quota: the reading state then only lasts for this visit.
  }
}

/**
 * Reading progress of a lesson: which items were read (an item counts once about 60% of it - or of the viewport, for a
 * taller one - has been in view, or it was scrolled past) and which one is current (scroll-spy: the first item at
 * scroll 0, the last at the bottom). Persisted per user, group and topic; no backend.
 *
 * `quizDone` is the state of the questions item: set it with `setQuizDone` (the reader feeds it from the
 * `lesson-quiz-progress` event).
 */
export function useReadingProgress({ scrollerRef, storageKey, items, questionsKey, sync }: {
  scrollerRef: RefObject<HTMLElement | null>;
  /** Undefined until the user is known: nothing is read or written meanwhile. */
  storageKey: string | undefined;
  items: ProgressItem[];
  /** The key of the item whose "done" needs the quiz instead of just reading it. */
  questionsKey?: string;
  /** Reports the percent to the server (debounced) and merges what the server knows. Omit for local-only progress. */
  sync?: ReadingSync;
}) {
  const [loadedKey, setLoadedKey] = useState<string>();
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  const [quizDone, setQuizDoneState] = useState(false);
  const [current, setCurrent] = useState(0);
  const signature = items.map(item => `${item.key}\u0000${item.id}`).join("\u0001");
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Load the stored state when the topic (or user) changes.
  useEffect(() => {
    if (!storageKey) return;
    const stored = load(storageKey);
    setRead(new Set(stored.read));
    setQuizDoneState(stored.quiz);
    setLoadedKey(storageKey);
  }, [storageKey]);

  // Persist after the load, so a fresh mount never overwrites what was stored.
  useEffect(() => {
    if (!storageKey || loadedKey !== storageKey) return;
    save(storageKey, { read: [...read], quiz: quizDone });
  }, [storageKey, loadedKey, read, quizDone]);

  const markRead = useCallback((keys: string[]) => {
    setRead(previous => keys.every(key => previous.has(key)) ? previous : new Set([...previous, ...keys]));
  }, []);

  const setQuizDone = useCallback((done: boolean) => setQuizDoneState(previous => previous || done), []);

  // Read detection.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof IntersectionObserver === "undefined" || !items.length) return;
    const byElement = new Map<Element, string>();
    const observer = new IntersectionObserver(entries => {
      const done: string[] = [];
      for (const entry of entries) {
        const key = byElement.get(entry.target);
        if (!key) continue;
        const root = entry.rootBounds ?? scroller.getBoundingClientRect();
        const box = entry.boundingClientRect;
        const visible = entry.intersectionRect.height;
        const needed = 0.6 * Math.min(box.height, root.height);
        if (box.bottom <= root.top + 1 || (entry.isIntersecting && visible >= needed - 1)) done.push(key);
      }
      if (done.length) markRead(done);
    }, { root: scroller, threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] });
    for (const item of itemsRef.current) {
      const element = document.getElementById(item.id);
      if (!element) continue;
      byElement.set(element, item.key);
      observer.observe(element);
    }
    return () => observer.disconnect();
    // `signature` stands for the item list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollerRef, signature, markRead]);

  // Scroll-spy.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const list = itemsRef.current;
      if (!list.length) { setCurrent(0); return; }
      const bounds = scroller.getBoundingClientRect();
      let index = 0;
      // Scrolled past counts as read, also when the jump (End key, outline click) never put the item in view.
      const past = list.filter(item => {
        const element = document.getElementById(item.id);
        return element && element.getBoundingClientRect().bottom <= bounds.top + 1;
      }).map(item => item.key);
      if (past.length) markRead(past);
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4 && scroller.scrollTop > 0) {
        index = list.length - 1;
      } else {
        const line = bounds.top + bounds.height * 0.3;
        list.forEach((item, position) => {
          const element = document.getElementById(item.id);
          if (element && element.getBoundingClientRect().top <= line) index = position;
        });
      }
      setCurrent(previous => previous === index ? previous : index);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    scroller.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    resize?.observe(scroller);
    for (const child of scroller.children) resize?.observe(child);
    measure();
    return () => {
      scroller.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      resize?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [scrollerRef, signature, markRead]);

  const isDone = (key: string) => key === questionsKey ? quizDone : read.has(key);
  const doneCount = items.filter(item => isDone(item.key)).length;
  const localPercent = items.length ? Math.round((doneCount / items.length) * 100) : 0;
  const known = sync?.known ?? 0;
  const send = sync?.send;
  const ready = loadedKey === storageKey;

  // Report to the server: debounced while reading, flushed when the reader closes, the tab hides or the page goes away.
  const scheduler = useRef<ReturnType<typeof createReportScheduler> | undefined>(undefined);
  const latest = useRef({ localPercent, known });
  latest.current = { localPercent, known };
  useEffect(() => {
    if (!send || !storageKey || !ready) return;
    const reporter = createReportScheduler(send, latest.current.known);
    scheduler.current = reporter;
    reporter.push(latest.current.localPercent);
    const onHide = () => { if (document.visibilityState === "hidden") reporter.flush(); };
    const onPageHide = () => reporter.flush();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
      reporter.flush();
      reporter.cancel();
      if (scheduler.current === reporter) scheduler.current = undefined;
    };
  }, [send, storageKey, ready]);
  useEffect(() => { scheduler.current?.known(known); }, [known, ready]);
  useEffect(() => { scheduler.current?.push(localPercent); }, [localPercent, ready]);

  return {
    /** Whether the item counts as done (read; for the questions item: answered correctly). */
    isDone,
    /** Index of the current item. */
    current,
    /** 0..100: the share of items read here, or what the server already knows when that is higher (other device, cleared
     * storage, completed chapter). Section checkmarks (`isDone`) only come from local data. */
    percent: Math.max(localPercent, known),
    quizDone,
    setQuizDone,
    ready,
  };
}
