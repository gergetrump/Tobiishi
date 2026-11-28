import { mockApi } from "./mock";
import type { Island, Lesson, LessonState, ProgressByLevel, TutorEvent, TutorRequest } from "./types";

export * from "./types";

export interface StudyApi {
  /** The group's published island (levels in display order). */
  getIsland(): Promise<Island>;
  getLesson(lessonId: string): Promise<Lesson>;
  /** Progress summary for every level, derived from the learner's saved lesson states. */
  getProgress(): Promise<ProgressByLevel>;
  loadLessonState(lessonId: string): Promise<LessonState | null>;
  saveLessonState(lessonId: string, state: LessonState): Promise<void>;
  resetLessonState(lessonId: string): Promise<void>;
  /** Streams the tutor's reply. Aborting the signal stops the stream. */
  askTutor(request: TutorRequest, signal?: AbortSignal): AsyncIterable<TutorEvent>;
}

/** The API used by the prototype. Swap this export (or individual methods) for a real client. */
export const api: StudyApi = mockApi;
