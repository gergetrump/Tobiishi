import { lazy, Suspense, useEffect, useRef, useState } from "react";
import LessonQuiz from "./LessonQuiz";
import { LessonTutor, useLessonInsights } from "./LessonTutor";
import type { Topic } from "./GroupConfiguration";
import { Callout, KeyFormulas, useGlossary } from "./LessonRich";
import { MathText, RichText, parseBlocks, plainMathLabel, type TextDecorator } from "./LessonMath";

const LessonSource = lazy(() => import("./LessonSource"));

function citedPages(citations: string[]) {
  const pages = new Set<number>();
  for (const citation of citations) {
    for (const entry of citation.split(",")) {
      const range = entry.trim().match(/^(\d+)(?:\s*[–-]\s*(\d+))?$/);
      if (!range) continue;
      const first = Number(range[1]);
      const end = Number(range[2] || range[1]);
      if (!Number.isSafeInteger(first) || !Number.isSafeInteger(end) || first < 1) continue;
      const last = Math.min(end, first + 99);
      for (let page = first; page <= last; page++) pages.add(page);
    }
  }
  return [...pages].sort((left, right) => left - right);
}

function Why({ text, decorate }: { text: string; decorate?: TextDecorator }) {
  const single = parseBlocks(text).length === 1 && !/^\s*(?:[-•]|\d+[.)])\s/.test(text);
  return (
    <div className="lesson-why">
      {single
        ? <p><strong>Why it matters.</strong> <MathText text={text.trim()} decorate={decorate} /></p>
        : <><p><strong>Why it matters.</strong></p><RichText text={text} decorate={decorate} /></>}
    </div>
  );
}

/** What the host provides to let the reader record "Mark complete". Leave it out to hide the button. */
export type LessonCompletion = {
  /** The signed-in user already completed this topic: the button shows "Completed" and stays disabled. */
  done: boolean;
  busy: boolean;
  error: string;
  onComplete: () => void;
};

/**
 * The lesson of one topic: sections with the margin AI tutor, the PDF source pane, the quiz and "Mark complete".
 * Used by the island view of the study-group pages and by the map shell. Fills its positioned parent.
 */
export default function LessonReader({ groupId, groupName, topic, closeLabel, completion, tutor = true, onClose }: {
  groupId: string;
  groupName: string;
  topic: Topic;
  /** Text of the buttons that leave the reader, e.g. "Back to map". */
  closeLabel: string;
  completion?: LessonCompletion;
  /** False when there is no backend for the margin AI tutor (offline demo): no notes are loaded, asking says so. */
  tutor?: boolean;
  onClose: () => void;
}) {
  const lesson = topic.lesson;
  const loaded = useLessonInsights(groupId, lesson && tutor ? topic.id : undefined);
  const insights = tutor ? loaded : { ...loaded, ask: async (): Promise<never> => { throw new Error("The AI tutor is not available in the offline demo."); } };
  const [sourcePages, setSourcePages] = useState<number[]>([]);
  const sourceTrigger = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => { title.current?.focus(); }, [topic.id]);

  function showSource(pages: number[], trigger: HTMLButtonElement) {
    sourceTrigger.current = trigger;
    setSourcePages(pages);
  }

  function closeSource() {
    setSourcePages([]);
    sourceTrigger.current?.focus();
  }

  const glossary = useGlossary(lesson?.glossary);
  const sourceId = lesson?.sourceMaterialId;
  const chapterPage = lesson?.sourcePage;
  const sourceOpen = Boolean(sourceId && sourcePages.length);

  return (
    <section className="level-view" aria-labelledby="level-title" onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (sourceOpen) closeSource();
      else onClose();
    }}>
      <div className={sourceOpen ? "level-spread has-source" : "level-spread"}>
        <article className="level-reading">
          <div className="lesson-bar">
            <button type="button" className="secondary lesson-back" onClick={onClose}>← {closeLabel}</button>
          </div>
          <p className="section-label">{groupName}</p>
          <h1 id="level-title" ref={title} tabIndex={-1}>
            {sourceId && chapterPage ? (
              <button type="button" className="source-heading" title="Preview chapter source"
                onClick={event => {
                  const pages = citedPages(lesson?.sections.flatMap(section => section.pages ? [section.pages] : []) ?? []);
                  showSource(pages.length ? pages : [chapterPage], event.currentTarget);
                }}>{topic.name}</button>
            ) : topic.name}
          </h1>
          {lesson ? (
            <div className="source-lesson">
              <p className="lesson-intro"><MathText text={lesson.summary} /></p>
              {lesson.goalMinutes ? <p className="lesson-goal">Reading goal: ~{lesson.goalMinutes} min</p> : null}
              {lesson.keyFormulas?.length ? <KeyFormulas formulas={lesson.keyFormulas} /> : null}
              {insights.error && <p role="alert">Saved AI notes could not load. {insights.error}</p>}
              <nav className="lesson-outline" aria-label="Lesson outline">
                <ol>
                  {lesson.sections.map((section, index) => (
                    <li key={section.title}>
                      <button type="button" className="secondary" aria-label={plainMathLabel(section.title)} onClick={() => {
                        const block = document.getElementById(`lesson-section-${index}`);
                        block?.focus({ preventScroll: true });
                        block?.scrollIntoView({ block: "start" });
                      }}>{<MathText text={section.title} />}</button>
                    </li>
                  ))}
                </ol>
              </nav>
              {lesson.sections.map((section, index) => (
                <section className="lesson-block" key={section.title} id={`lesson-section-${index}`} tabIndex={-1}>
                  <h2>{sourceId && section.sourcePage ? (
                    <button type="button" className="source-heading" title="Preview this section’s source"
                      onClick={event => {
                        const pages = citedPages(section.pages ? [section.pages] : []);
                        showSource(pages.length ? pages : [section.sourcePage!], event.currentTarget);
                      }}>{<MathText text={section.title} />}</button>
                  ) : <MathText text={section.title} />}</h2>
                  {section.pages ? <p className="lesson-source">Lecture notes · pp. {section.pages}</p> : null}
                  {section.gist ? <div className="lesson-gist"><RichText text={section.gist} /></div> : null}
                  <LessonTutor section={section.title} body={section.body} takeaway={section.takeaway}
                    equation={section.equation} ask={insights.ask} decorate={glossary}
                    why={section.why ? <Why text={section.why} decorate={glossary} /> : null}
                    extras={section.callouts?.length ? section.callouts.map((callout, number) => <Callout key={number} callout={callout} decorate={glossary} />) : null}
                    notes={insights.notes.filter(note => note.section === section.title)} />
                </section>
              ))}
              {lesson.questions?.length ? (
                <LessonQuiz key={topic.id} questions={lesson.questions} />
              ) : lesson.check ? <section className="lesson-block lesson-check" aria-label="Self-check">
                <h2>Self-check</h2>
                <RichText text={lesson.check.question} />
                <details>
                  <summary>Reveal answer</summary>
                  <RichText text={lesson.check.answer} />
                </details>
              </section> : null}
            </div>
          ) : <p>Level content will appear here when the study engine is connected.</p>}
          {completion && (
            <button type="button" disabled={completion.busy || completion.done} onClick={completion.onComplete}>
              {completion.done ? "Completed" : completion.busy ? "Saving…" : "Mark complete"}
            </button>
          )}
          {completion?.error && <p role="alert">{completion.error}</p>}
        </article>
        {sourceId && sourcePages.length > 0 && (
          <Suspense fallback={<p role="status">Loading source viewer…</p>}>
            <LessonSource groupId={groupId} materialId={sourceId} pages={sourcePages} onClose={closeSource} />
          </Suspense>
        )}
      </div>
      <button type="button" className="secondary level-minimap" onClick={onClose}>
        <span className="island-land" aria-hidden="true"><span /></span>
        <span>{closeLabel}</span>
      </button>
    </section>
  );
}
