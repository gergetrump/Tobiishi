import { progressFor, sampleCourses, type GenParams } from "./generateMap";
import type { LevelStatus, MapInput } from "../mountTypes";

/**
 * The generated demo archipelago (sample courses, progress and fog as percentages) as input of the mountable map.
 * A level is done when its progress is complete, open ("generated") when everything before it is done, otherwise
 * only known; the last `fogPct` percent of each course are fogged (never the first chapter).
 */
export function demoInput(params: GenParams): MapInput {
  const islands = sampleCourses(params).map((course, i) => {
    const progress = progressFor(course.levels, params.progressPct[i] ?? 0);
    const n = course.levels.length;
    const fogCount = Math.min(n - 1, Math.round((Math.max(0, Math.min(100, params.fogPct ?? 0)) / 100) * n));
    const topics = course.levels.map((level, k) => {
      const status: LevelStatus = k >= n - fogCount ? "fogged" : progress[level.id]?.done ? "done" : level.requires.every((r) => progress[r]?.done) ? "generated" : "known";
      return { id: level.id, title: level.title, kind: level.kind, status, progress: progress[level.id] };
    });
    return { id: course.id, title: course.title, topics };
  });
  return { islands, members: [], seed: params.seed };
}
