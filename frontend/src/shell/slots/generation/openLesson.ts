/* The one place that decides where a generated topic opens. Replace this file when the real lesson reader lands.
 *
 * Today the only working reader is the standalone prototype page (`/prototype-lesson.html?lesson=<id>`) with its own
 * dummy lessons, so a few mock topics are mapped onto those lessons by subject. Every other topic has no lesson to
 * show yet and gets a "ready" stub in the generation card instead of a broken page. */

/** Mock topic id -> prototype lesson id (`src/prototype/api/mock/lessons.ts`). */
const prototypeLessons: Record<string, string> = {
  "algo-t1": "growth", // Asymptotic notation -> Counting steps: growth rates
  "algo-t2": "sorting", // Sorting -> Sorting and its cost
  "algo-t3": "drill-search-sort", // Exercise: sorting -> Drill: search and sort
};

export type LessonRoute = { kind: "page"; href: string } | { kind: "stub" };

/** Where the lesson of a topic lives. Pure, so it can be tested and swapped without touching the UI. */
export function lessonRoute(islandId: string, topicId: string): LessonRoute {
  void islandId; // The prototype has a single course; a real route will need the island.
  const lesson = prototypeLessons[topicId];
  return lesson ? { kind: "page", href: `/prototype-lesson.html?lesson=${encodeURIComponent(lesson)}` } : { kind: "stub" };
}

/**
 * Opens the lesson of a generated topic. Navigates when a lesson page exists and returns true; returns false when
 * there is nothing to open yet, so the caller can show the "ready" stub.
 */
export function openLesson(islandId: string, topicId: string): boolean {
  const route = lessonRoute(islandId, topicId);
  if (route.kind === "stub") return false;
  window.location.assign(route.href);
  return true;
}
