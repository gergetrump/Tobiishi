import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import TimeGlow from "../../shell/TimeGlow";
import { getAuthClient } from "../../auth/authClient";
import ScrollProgressBar from "./ScrollProgressBar";
import IslandTileButton from "./IslandTileButton";
import StudyBookShell from "./StudyBookShell";
import FormulaHoverCard, { useGlossaryMarks, useGlossaryWords } from "./FormulaHover";
import { readingStorageKey, useReadingProgress, type ProgressItem, type ReadingSync } from "./useReadingProgress";
import type { OutlineEntry } from "./OutlineRail";
import LessonQuiz from "./LessonQuiz";
import { LessonTutor, useLessonInsights } from "./LessonTutor";
import type { Topic } from "./GroupConfiguration";
import { Callout, KeyFormulas } from "./LessonRich";
import { GlossaryMarkContext, MathText, RichText, parseBlocks, type TextDecorator } from "./LessonMath";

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

/** Event a quiz can dispatch (bubbling, from inside the questions area) to tell the reader its progress. See docs/studybook-layout.md. */
export const QUIZ_PROGRESS_EVENT = "lesson-quiz-progress";
export type QuizProgressDetail = { done: boolean };

const questionsId = "lesson-questions";
const formulasId = "lesson-key-formulas";

/** The signed-in user's id for the per-user reading state ("anon" when there is no session, e.g. the offline demo). */
function useReadingUser() {
  const [user, setUser] = useState<string>();
  useEffect(() => {
    let live = true;
    getAuthClient().sessionClaims()
      .then(claims => { if (live) setUser(claims?.sub ? String(claims.sub) : "anon"); })
      .catch(() => { if (live) setUser("anon"); });
    return () => { live = false; };
  }, []);
  return user;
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
export default function LessonReader({ groupId, groupName, topic, closeLabel, completion, readingSync, tutor = true, onClose }: {
  groupId: string;
  groupName: string;
  topic: Topic;
  /** Text of the buttons that leave the reader, e.g. "Back to map". */
  closeLabel: string;
  completion?: LessonCompletion;
  /** Reports the reading percent to the server and merges the server's percent into the rail. Leave it out for local-only progress. */
  readingSync?: ReadingSync;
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

  const glossary = useGlossaryWords(lesson?.glossary);
  const marks = useGlossaryMarks(lesson?.glossary);
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLElement>(null);
  const questions = useRef<HTMLDivElement>(null);
  const user = useReadingUser();
  const hasQuestions = Boolean(lesson?.questions?.length || lesson?.check);
  const items = useMemo<ProgressItem[]>(() => [
    ...(lesson?.sections ?? []).map((section, index) => ({ key: `s:${section.title}`, id: `lesson-section-${index}` })),
    ...(hasQuestions ? [{ key: "questions", id: questionsId }] : []),
  ], [lesson, hasQuestions]);
  const progress = useReadingProgress({
    scrollerRef: scroller, items, questionsKey: lesson?.questions?.length ? "questions" : undefined,
    storageKey: user ? readingStorageKey(user, groupId, topic.id) : undefined, sync: readingSync,
  });
  const entries: OutlineEntry[] = items.map((item, index) => {
    const isQuestions = item.key === "questions";
    const read = progress.isDone(item.key);
    return {
      key: item.key, id: item.id, kind: isQuestions ? "questions" : "section", number: isQuestions ? "?" : String(index + 1),
      label: isQuestions ? "Questions" : lesson!.sections[index].title,
      state: progress.current === index ? "current" : read ? "done" : "later", read,
    };
  });

  // The quiz tells the reader when every question was answered correctly: an event it dispatches, or (until it does) what shows on screen.
  const { setQuizDone } = progress;
  useEffect(() => {
    const area = questions.current;
    if (!area) return;
    const onProgress = (event: Event) => { if ((event as CustomEvent<QuizProgressDetail>).detail?.done) setQuizDone(true); };
    area.addEventListener(QUIZ_PROGRESS_EVENT, onProgress);
    const observer = new MutationObserver(() => {
      const sets = area.querySelectorAll(".lesson-quiz fieldset");
      if (sets.length && [...sets].every(set => set.querySelector(".quiz-correct"))) setQuizDone(true);
    });
    observer.observe(area, { childList: true, subtree: true });
    return () => { area.removeEventListener(QUIZ_PROGRESS_EVENT, onProgress); observer.disconnect(); };
  }, [setQuizDone, topic.id, hasQuestions]);

  function goTo(id: string) {
    const block = document.getElementById(id);
    if (!block) return;
    block.focus({ preventScroll: true });
    block.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  const sourceId = lesson?.sourceMaterialId;
  const chapterPage = lesson?.sourcePage;
  const sourceOpen = Boolean(sourceId && sourcePages.length);

  const completeButton = completion && (
    <button type="button" disabled={completion.busy || completion.done} onClick={completion.onComplete}>
      {completion.done ? "Completed" : completion.busy ? "Saving…" : "Mark complete"}
    </button>
  );

  const reading = (
    <div className={sourceOpen ? "level-spread has-source" : "level-spread"}>
      <article className="level-reading sb-reserve-top">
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
            {lesson.keyFormulas?.length ? <div id={formulasId} tabIndex={-1} className="lesson-formulas-anchor"><KeyFormulas formulas={lesson.keyFormulas} /></div> : null}
            {insights.error && <p role="alert">Saved AI notes could not load. {insights.error}</p>}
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
            {hasQuestions && (
              <div id={questionsId} ref={questions} tabIndex={-1} className="lesson-questions-anchor">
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
            )}
          </div>
        ) : <p>Level content will appear here when the study engine is connected.</p>}
        {completeButton}
        {completion?.error && <p role="alert">{completion.error}</p>}
      </article>
      {sourceId && sourcePages.length > 0 && (
        <Suspense fallback={<p role="status">Loading source viewer…</p>}>
          <LessonSource groupId={groupId} materialId={sourceId} pages={sourcePages} onClose={closeSource} />
        </Suspense>
      )}
    </div>
  );

  return (
    <div className="studybook" ref={root}>
      <TimeGlow />
      <ScrollProgressBar scrollerRef={scroller} />
      <IslandTileButton groupId={groupId} onBack={onClose} label={closeLabel} scrollerRef={scroller} />
      <GlossaryMarkContext.Provider value={marks}>
        <section className="level-view" ref={scroller} aria-labelledby="level-title" onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (sourceOpen) closeSource();
          else onClose();
        }}>
          {lesson ? (
            <StudyBookShell title={topic.name} goalMinutes={lesson.goalMinutes} entries={entries} percent={progress.percent}
              formulas={lesson.keyFormulas} formulasId={formulasId} onGo={goTo}
              footer={completion ? (
                <div className="sb-complete">
                  {progress.percent >= 100 && !completion.done && <p className="sb-hint">You've read everything: mark it complete when you're ready.</p>}
                  {completeButton}{completion.error && <p role="alert">{completion.error}</p>}
                </div>
              ) : undefined}>
              {reading}
            </StudyBookShell>
          ) : reading}
        </section>
      </GlossaryMarkContext.Provider>
      <FormulaHoverCard glossary={lesson?.glossary} rootRef={root} />
    </div>
  );
}
