/* Data contract for the standalone study prototype.
 *
 * Everything the map and the lesson view need goes through `StudyApi` (see ./index.ts). The mock implementation in
 * ./mock serves the shapes below; the real backend can replace it endpoint by endpoint without touching any UI code.
 * These shapes are a proposal: they mirror the backend's "island with topic and exercise levels" concept
 * (docs/island-level-rules.md) and should be reconciled with backend/app/schemas.py as that fills in. */

export type LevelKind = "topic" | "exercise";

export interface Level {
  id: string;
  kind: LevelKind;
  title: string;
  summary: string;
  /** Lesson opened when the level is entered. */
  lessonId: string;
  plannedMin: number;
  /** Level ids that should be finished first (drives the paths drawn on the map). */
  requires: string[];
}

/** One course island: levels in stable display order. */
export interface Island {
  id: string;
  title: string;
  subtitle: string;
  levels: Level[];
}

/** Honest progress per level: reading and questions are tracked separately. */
export interface LevelProgress {
  /** Share of the planned reading time covered, 0..1. */
  reading: number;
  answered: number;
  total: number;
  /** Questions answered correctly on the first try. */
  firstTry: number;
  done: boolean;
}
export type ProgressByLevel = Record<string, LevelProgress>;

/* ---------- lesson content ("lesson/1") ---------- */

export type ItemType = "mcq" | "predict" | "num" | "table" | "reveal" | "own";

export interface Item {
  id: string;
  type: ItemType;
  /** Difficulty 1..5. */
  lvl: number;
  title: string;
  /** Ids of lesson blocks this question builds on. */
  uses: string[];
  /** Type-specific payload (options, answer, tolerance, hints, solution, ...). Rendered by the lesson view. */
  q: Record<string, unknown>;
}

export interface SourceRef {
  img: string;
  page: number;
  label: string;
  kind?: string;
}

export interface LessonBlock {
  kind: "lesson";
  id: string;
  title: string;
  /** Trusted authored HTML; math is written as $tex$. */
  html: string;
  gist?: string | null;
  why?: string | null;
  source?: SourceRef | null;
  uses?: string[];
  skippable?: boolean;
  lvl?: number;
}

export interface QuestionSet {
  kind: "qset";
  id: string;
  title: string;
  minutes: number;
  items: Item[];
}

export interface Chapter {
  id: string;
  n: number;
  h: string;
  plannedMin: number;
  optional?: boolean;
  topics?: string[];
  keyFormulas?: string[];
  blocks: Array<LessonBlock | QuestionSet>;
}

export interface GlossaryEntry {
  kind: "var" | "term";
  text: string;
  concept?: string;
}

export interface Lesson {
  schema: "lesson/1";
  id: string;
  title: string;
  goal: { label: string; coreMinutes: number; optionalMinutes: number };
  glossary: Record<string, GlossaryEntry>;
  concepts: Record<string, { title: string; hue: number }>;
  chapters: Chapter[];
}

/* ---------- persisted learner state per lesson ---------- */

/** Opaque to the API: owned by the lesson view, stored as-is. `updated` is a millisecond timestamp. */
export type LessonState = { updated: number } & Record<string, unknown>;

/* ---------- tutor ---------- */

export type TutorKind = "chat" | "hint";

export interface TutorRequest {
  lessonId: string;
  chapterId?: string;
  blockId?: string;
  /** Question the learner is on, when the thread is anchored to one. */
  itemId?: string;
  kind: TutorKind;
  /** The passage the learner selected. */
  quote: string;
  /** The learner's message. */
  message: string;
  /** Earlier turns of the thread, oldest first. */
  history: Array<{ role: "learner" | "tutor"; text: string }>;
}

export type TutorEvent =
  | { type: "delta"; text: string }
  | { type: "done" }
  | { type: "error"; message: string };
