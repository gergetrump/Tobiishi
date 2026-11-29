import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type { MapApi } from "../../map/api";
import OwnerControls from "./OwnerControls";

type QuestionBase = {
  id: string;
  prompt: string;
  explanation?: string;
  /** Up to three nudges, revealed one at a time. */
  hints?: string[];
};

export type McqQuestion = QuestionBase & {
  kind?: "mcq";
  options: string[];
  correctIndex: number;
  /** Feedback for a specific wrong option. */
  wrong?: { index: number; msg: string }[];
};

export type NumQuestion = QuestionBase & {
  kind: "num";
  answer: number;
  /** Absolute tolerance, 0.01 when left out. */
  tol?: number;
  unit?: string;
};

export type QuizQuestion = McqQuestion | NumQuestion;

export type LessonCallout = { kind: "example" | "trap" | "deeper" | "steps"; title?: string; body: string };

export type LessonSectionData = {
  title: string;
  pages?: string;
  body: string;
  takeaway?: string;
  equation?: string;
  sourcePage?: number;
  /** One lead line (<= 400 characters). */
  gist?: string;
  /** "Why it matters" note (<= 1200 characters). */
  why?: string;
  callouts?: LessonCallout[];
};

export type TopicLesson = {
  summary: string;
  sourceMaterialId?: string;
  sourcePage?: number;
  sections: LessonSectionData[];
  check?: { question: string; answer: string };
  questions?: QuizQuestion[];
  /** Reading goal in minutes. */
  goalMinutes?: number;
  /** TeX, shown as a strip above the sections. */
  keyFormulas?: string[];
  glossary?: Record<string, { text: string }>;
};
export type Topic = { id: string; name: string; lesson?: TopicLesson };
export type Configuration = { name: string; description: string; topics: Topic[]; revision: number };

export default function GroupConfiguration({ groupId, canEdit, onSave, mapApi, onDeleted }: {
  groupId: string;
  canEdit: boolean;
  onSave: (name: string) => void;
  /** When given, the owner also sees "Open to everyone" and "Delete this group". */
  mapApi?: MapApi;
  onDeleted?: (groupId: string) => void;
}) {
  const path = `/groups/${groupId}/configuration`;
  const [draft, setDraft] = useState<Configuration>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function reload() {
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      setDraft(await api<Configuration>(path));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void reload(); }, [path]);

  function edit(update: Partial<Configuration>) {
    setDraft(current => current && { ...current, ...update });
    setSaved(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const configuration = await api<Configuration>(path, "PUT", {
        ...draft,
        name: draft.name.trim(),
        topics: draft.topics.map(topic => ({ id: topic.id, name: topic.name.trim() })),
      });
      setDraft(configuration);
      onSave(configuration.name);
      setSaved(true);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Study group configuration">
      <h3>{canEdit ? "Group configuration" : "Group details"}</h3>
      {draft && (canEdit ? (
        <form className="auth-form" onSubmit={save}>
          <label>Group name
            <input required maxLength={120} value={draft.name} disabled={busy} onChange={event => edit({ name: event.target.value })} />
          </label>
          <label>Description
            <textarea maxLength={4000} value={draft.description} disabled={busy} onChange={event => edit({ description: event.target.value })} />
          </label>
          <fieldset disabled={busy}>
            <legend>Course topics</legend>
            {draft.topics.map((topic, index) => (
              <div key={topic.id}>
                <label>Topic {index + 1}
                  <input required maxLength={120} value={topic.name} onChange={event => edit({
                    topics: draft.topics.map(item => item.id === topic.id ? { ...item, name: event.target.value } : item),
                  })} />
                </label>
                <button type="button" aria-label={`Remove topic ${index + 1}`}
                  onClick={() => edit({ topics: draft.topics.filter(item => item.id !== topic.id) })}>Remove</button>
              </div>
            ))}
            <button type="button" disabled={draft.topics.length >= 100} onClick={() => edit({
              topics: [...draft.topics, { id: crypto.randomUUID(), name: "" }],
            })}>Add topic</button>
          </fieldset>
          <button disabled={busy || !draft.name.trim() || draft.topics.some(topic => !topic.name.trim())}>Save configuration</button>
        </form>
      ) : (
        <>
          {draft.description && <p>{draft.description}</p>}
          <h4>Course topics</h4>
          {draft.topics.length ? <ol>{draft.topics.map(topic => <li key={topic.id}>{topic.name}</li>)}</ol> : <p>No topics yet.</p>}
        </>
      ))}
      {busy && <p role="status">Loading configuration…</p>}
      {saved && <p role="status">Configuration saved.</p>}
      {error && <p role="alert">{error}</p>}
      <button type="button" disabled={busy} onClick={() => void reload()}>Reload saved configuration</button>
      {canEdit && mapApi && <OwnerControls api={mapApi} groupId={groupId} onDeleted={id => onDeleted?.(id)} />}
    </section>
  );
}
