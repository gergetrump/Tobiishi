/* The lesson of a ready topic as a full page over the map. Loads the topic's lesson through the map API and records
 * "Mark complete" through it too, so the map (progress, done state, avatar) updates at once. Escape or Back returns to the map. */
import { useEffect, useMemo, useState } from "react";
import LessonReader from "../../features/groups/LessonReader";
import type { ReadingSync } from "../../features/groups/useReadingProgress";
import type { MapApi, MapInput, TopicLessonData } from "../../map";

export interface LessonViewProps {
  api: MapApi;
  islandId: string;
  topicId: string;
  /** The data the map shows; the topic's `done` status comes from it. */
  input?: MapInput;
  onClose(): void;
}

export default function LessonView({ api, islandId, topicId, input, onClose }: LessonViewProps) {
  const [lesson, setLesson] = useState<TopicLessonData>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [savedDone, setSavedDone] = useState(false);
  const [userId, setUserId] = useState<string>();
  useEffect(() => { let live = true; api.currentUserId().then(id => { if (live) setUserId(id); }, () => undefined); return () => { live = false; }; }, [api]);
  const done = savedDone || input?.islands.find(island => island.id === islandId)?.topics.find(topic => topic.id === topicId)?.status === "done";

  // The percent the map already has for this chapter (100 once completed); the reader merges it with its local one.
  const known = done ? 100 : Math.round((input?.members.find(member => member.islandId === islandId && member.id === userId)?.reading?.[topicId] ?? 0));
  const send = useMemo(() => (percent: number, options?: { keepalive?: boolean }) =>
    api.setReadingProgress(islandId, topicId, percent, options), [api, islandId, topicId]);
  const readingSync = useMemo<ReadingSync>(() => ({ known, send }), [known, send]);

  useEffect(() => {
    let live = true;
    setLesson(undefined);
    setError("");
    api.getTopicLesson(islandId, topicId)
      .then(result => { if (live) setLesson(result); })
      .catch((failure: unknown) => { if (live) setError(failure instanceof Error && failure.message ? failure.message : "Could not load this lesson."); });
    return () => { live = false; };
  }, [api, islandId, topicId, retry]);

  async function complete() {
    if (saving || done) return;
    setSaving(true);
    setSaveError("");
    try {
      await api.markComplete(islandId, topicId);
      setSavedDone(true);
    } catch (failure) {
      setSaveError(failure instanceof Error && failure.message ? failure.message : "Could not save your progress.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="shell-page" role="region" aria-label="Lesson">
      {lesson ? (
        <LessonReader groupId={islandId} groupName={lesson.groupName} topic={lesson.topic} closeLabel="Back to map" tutor={api.mode === "real"}
          onClose={onClose}
          readingSync={readingSync}
          completion={{ done, busy: saving, error: saveError, onComplete: () => void complete() }} />
      ) : (
        <div className="shell-page-bar">
          <span className="wordmark"><span className="brand-mark" aria-hidden="true" />Lesson</span>
          <button type="button" onClick={onClose}>Back to map</button>
          {error
            ? <div className="shell-lesson-state"><p role="alert">{error}</p><button type="button" onClick={() => setRetry(n => n + 1)}>Try again</button></div>
            : <p className="shell-lesson-state" role="status">Loading lesson…</p>}
        </div>
      )}
    </div>
  );
}
