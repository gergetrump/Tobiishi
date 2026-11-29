import type { StudyApi } from "..";
import type { Lesson, LessonState, LevelProgress, ProgressByLevel } from "../types";
import { island } from "./island";
import { lessons } from "./lessons";
import { mockTutor } from "./tutor";

/* In-memory content with learner state persisted in localStorage (this device only). */

const key = (lessonId: string) => `tobiishi:prototype:state:${lessonId}`;
const ANSWERED = ["correct1", "correcth", "skipped", "missed"];
const delay = () => new Promise((resolve) => setTimeout(resolve, 60));

function read(lessonId: string): LessonState | null {
  try {
    const raw = localStorage.getItem(key(lessonId));
    return raw ? (JSON.parse(raw) as LessonState) : null;
  } catch {
    return null;
  }
}

function summarize(lessonId: string, plannedMin: number): LevelProgress {
  const lesson = lessons[lessonId];
  const total = lesson.chapters.flatMap((c) => c.blocks).flatMap((b) => (b.kind === "qset" ? b.items : [])).length;
  const state = read(lessonId);
  const items = (state?.items ?? {}) as Record<string, { st?: string }>;
  const records = Object.values(items);
  const answered = records.filter((r) => ANSWERED.includes(r.st ?? "")).length;
  const firstTry = records.filter((r) => r.st === "correct1").length;
  const progress = typeof state?.progress === "number" ? state.progress : 0;
  const reading = Math.min(1, progress / (lesson.goal.coreMinutes || plannedMin || 1));
  return { reading, answered, total, firstTry, done: total > 0 && answered >= total && reading >= 0.95 };
}

/** Dev hook: lessons generated outside the repo are served from public/local-lessons (gitignored). */
async function localLesson(id: string): Promise<Lesson | null> {
  if (!/^[a-z0-9-]+$/.test(id)) return null;
  const res = await fetch(`/local-lessons/${id}.json`);
  // A dev server answers unknown paths with index.html, so check that JSON came back.
  return res.ok && (res.headers.get("content-type") ?? "").includes("json") ? ((await res.json()) as Lesson) : null;
}

export const mockApi: StudyApi = {
  async getIsland() {
    await delay();
    return island;
  },
  async getLesson(lessonId) {
    await delay();
    const lesson = lessons[lessonId] ?? (await localLesson(lessonId));
    if (!lesson) throw new Error(`Unknown lesson: ${lessonId}`);
    return lesson;
  },
  async getProgress() {
    const out: ProgressByLevel = {};
    for (const level of island.levels) out[level.id] = summarize(level.lessonId, level.plannedMin);
    return out;
  },
  async loadLessonState(lessonId) {
    return read(lessonId);
  },
  async saveLessonState(lessonId, state) {
    try {
      localStorage.setItem(key(lessonId), JSON.stringify(state));
    } catch {
      /* storage unavailable: progress stays in memory for this page only */
    }
  },
  async resetLessonState(lessonId) {
    try {
      localStorage.removeItem(key(lessonId));
    } catch {
      /* nothing to reset */
    }
  },
  askTutor: mockTutor,
};
