import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export type ProgressItem = {
  /** Stable key stored in localStorage (the section title, or "questions"). */
  key: string;
  /** DOM id of the element that holds the item. */
  id: string;
};

type Stored = { read: string[]; quiz: boolean };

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
export function useReadingProgress({ scrollerRef, storageKey, items, questionsKey }: {
  scrollerRef: RefObject<HTMLElement | null>;
  /** Undefined until the user is known: nothing is read or written meanwhile. */
  storageKey: string | undefined;
  items: ProgressItem[];
  /** The key of the item whose "done" needs the quiz instead of just reading it. */
  questionsKey?: string;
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
  return {
    /** Whether the item counts as done (read; for the questions item: answered correctly). */
    isDone,
    /** Index of the current item. */
    current,
    /** 0..100 over all items. */
    percent: items.length ? Math.round((doneCount / items.length) * 100) : 0,
    quizDone,
    setQuizDone,
    ready: loadedKey === storageKey,
  };
}
