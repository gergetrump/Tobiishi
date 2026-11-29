import { useId, useRef, useState, type FormEvent } from "react";
import type { NumQuestion, QuizQuestion } from "./GroupConfiguration";
import { MathText, RichText, plainMathLabel } from "./LessonMath";
import "./studybookGlass.css";
import "./lessonQuiz.css";

const attemptSize = 3;
const defaultTolerance = 0.01;

/** Options that are only math have no readable text, so name them from the TeX source, or fall back to "Option A". */
function optionLabel(option: string, index: number) {
  const text = plainMathLabel(option);
  return `Option ${String.fromCharCode(65 + index)}${text ? `: ${text}` : ""}`;
}

const decimalPattern = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

function parseDecimal(text: string) {
  const cleaned = text.trim().replace(/\u2212/g, "-");
  // A single comma is a decimal comma ("0,5"); no thousands separators are supported.
  const normalised = /^[^.,]*,[^.,]*$/.test(cleaned) ? cleaned.replace(",", ".") : cleaned;
  return decimalPattern.test(normalised) ? Number(normalised) : NaN;
}

/** Parses "0.5", ".5", "0,5", "1e-3", "-3/4" and "1/2". NaN for anything else (including a zero denominator). */
export function parseNumber(text: string | undefined) {
  if (text === undefined || !text.trim()) return NaN;
  const parts = text.split("/");
  if (parts.length > 2) return NaN;
  if (parts.length === 1) return parseDecimal(parts[0]);
  const value = parseDecimal(parts[0]) / parseDecimal(parts[1]);
  return Number.isFinite(value) ? value : NaN;
}

const numberHelp = "Enter a number such as 0.5, 1/2 or -3/4.";

function numCorrect(question: NumQuestion, text: string | undefined) {
  const value = parseNumber(text);
  return Number.isFinite(value) && Math.abs(value - question.answer) <= (question.tol ?? defaultTolerance);
}

/** Detail of the `lesson-quiz-progress` event (see docs/studybook-style.md). `done`: every question of the lesson has been answered correctly at least once. */
export type LessonQuizProgress = { answered: number; correct: number; total: number; done: boolean };

export default function LessonQuiz({ questions }: { questions: QuizQuestion[] }) {
  const [attempt, setAttempt] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  /** The number last verified with "Check" for each numeric question. */
  const [verified, setVerified] = useState<Record<string, string>>({});
  /** Numeric fields the reader has left once (or tried to check): only then does a malformed entry get a message. */
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [hintsShown, setHintsShown] = useState<Record<string, number>>({});
  const [score, setScore] = useState<number>();
  const [open, setOpen] = useState(true);
  /** Questions of the whole lesson that were checked / answered correctly at least once (across rotations). */
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [solved, setSolved] = useState<Record<string, boolean>>({});
  const root = useRef<HTMLElement>(null);
  const bodyId = useId();
  const count = Math.min(attemptSize, questions.length);
  const current = Array.from({ length: count }, (_, index) => questions[(attempt + index) % questions.length]);

  function isCorrect(question: QuizQuestion) {
    return question.kind === "num" ? numCorrect(question, typed[question.id]) : answers[question.id] === question.correctIndex;
  }

  function answered(question: QuizQuestion) {
    return question.kind === "num" ? Number.isFinite(parseNumber(typed[question.id])) : answers[question.id] !== undefined;
  }

  /** Records checked questions and tells the reader (the outline listens) through a bubbling DOM event on the quiz root. */
  function report(results: { question: QuizQuestion; correct: boolean }[]) {
    const nextChecked = { ...checked };
    const nextSolved = { ...solved };
    for (const { question, correct } of results) {
      nextChecked[question.id] = true;
      if (correct) nextSolved[question.id] = true;
    }
    setChecked(nextChecked);
    setSolved(nextSolved);
    const ids = new Set(questions.map(question => question.id));
    const count = (record: Record<string, boolean>) => Object.keys(record).filter(id => ids.has(id)).length;
    const detail: LessonQuizProgress = { answered: count(nextChecked), correct: count(nextSolved), total: ids.size, done: ids.size > 0 && count(nextSolved) === ids.size };
    root.current?.dispatchEvent(new CustomEvent<LessonQuizProgress>("lesson-quiz-progress", { bubbles: true, detail }));
  }

  function grade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    report(current.map(question => ({ question, correct: isCorrect(question) })));
    setScore(current.filter(isCorrect).length);
  }

  return (
    <section ref={root} className="lesson-block lesson-check" aria-label="Self-check">
      <header className="quiz-head">
        <h2>Self-check</h2>
        <span className="quiz-chip" aria-hidden="true">{score !== undefined ? `Score ${score}/${count}` : `${count} ${count === 1 ? "question" : "questions"}`}</span>
        <button type="button" className="quiz-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(value => !value)}>
          <span className="quiz-chevron" aria-hidden="true" />
          <span className="quiz-sr">{open ? "Collapse self-check" : "Expand self-check"}</span>
        </button>
      </header>
      <form className="lesson-quiz" id={bodyId} hidden={!open} onSubmit={grade}>
        {current.map((question, index) => {
          const hints = (question.hints ?? []).slice(0, 3);
          const shown = Math.min(hintsShown[question.id] ?? 0, hints.length);
          const done = score !== undefined;
          const correct = isCorrect(question);
          const invalid = question.kind === "num" && !done && touched[question.id] === true && Boolean(typed[question.id]?.trim()) && !answered(question);
          return (
            <fieldset key={`${attempt}-${question.id}`} disabled={done} className={done ? (correct ? "is-correct" : "is-wrong") : undefined} aria-label={`Question ${index + 1}: ${plainMathLabel(question.prompt)}`}>
              <legend><span className="quiz-number">{index + 1}.</span> <RichText text={question.prompt} phrasing /></legend>
              {question.kind === "num" ? (
                <>
                  <div className="quiz-num">
                    <input type="text" inputMode="decimal" autoComplete="off" spellCheck={false} required value={typed[question.id] ?? ""}
                      aria-label={`Answer to question ${index + 1}${question.unit ? ` in ${question.unit}` : ""}`}
                      aria-invalid={invalid || undefined} aria-describedby={invalid ? `${question.id}-help` : undefined}
                      onBlur={() => setTouched(previous => ({ ...previous, [question.id]: true }))}
                      onChange={event => setTyped(previous => ({ ...previous, [question.id]: event.target.value }))} />
                    {question.unit && <span className="quiz-unit" aria-hidden="true">{question.unit}</span>}
                    <button type="button" className="secondary quiz-num-check" disabled={done || !answered(question)}
                      onClick={() => {
                        setVerified(previous => ({ ...previous, [question.id]: typed[question.id] }));
                        report([{ question, correct: numCorrect(question, typed[question.id]) }]);
                      }}>
                      Check this answer
                    </button>
                  </div>
                  {invalid && <p id={`${question.id}-help`} role="alert" className="quiz-wrong quiz-feedback"><span className="quiz-icon" aria-hidden="true">!</span>{numberHelp}</p>}
                  {!done && verified[question.id] !== undefined && verified[question.id] === typed[question.id] && (
                    <p role="status" className={numCorrect(question, verified[question.id]) ? "quiz-correct quiz-feedback" : "quiz-wrong quiz-feedback"}>
                      <span className="quiz-icon" aria-hidden="true">{numCorrect(question, verified[question.id]) ? "✓" : "✗"}</span>
                      {numCorrect(question, verified[question.id]) ? "That matches." : "Not quite. Try again, or reveal a hint."}
                    </p>
                  )}
                </>
              ) : question.options.map((option, optionIndex) => {
                const selected = answers[question.id] === optionIndex;
                const right = done && optionIndex === question.correctIndex;
                const wrong = done && selected && !right;
                return (
                  <label className={`quiz-choice${selected ? " is-selected" : ""}${right ? " is-right" : ""}${wrong ? " is-wrong" : ""}`} key={option}>
                    <input type="radio" name={question.id} required aria-label={optionLabel(option, optionIndex)} checked={selected}
                      onChange={() => setAnswers(previous => ({ ...previous, [question.id]: optionIndex }))} />
                    <span className="quiz-letter" aria-hidden="true">{String.fromCharCode(65 + optionIndex)}</span>
                    <span className="quiz-option-text"><MathText text={option} /></span>
                    {(right || wrong) && <span className="quiz-mark" aria-hidden="true">{right ? "✓" : "✗"}</span>}
                  </label>
                );
              })}
              {hints.length > 0 && (
                <div className="quiz-hints">
                  {shown > 0 && (
                    <ol aria-label={`Hints for question ${index + 1}`}>
                      {hints.slice(0, shown).map((hint, hintIndex) => (
                        <li key={hintIndex}><strong className="quiz-pill">Hint {hintIndex + 1}/{hints.length}:</strong> <RichText text={hint} phrasing /></li>
                      ))}
                    </ol>
                  )}
                  {shown < hints.length && !done && (
                    <div className="quiz-hint-row">
                      <span className="quiz-steps" aria-hidden="true">
                        {hints.map((_, hintIndex) => <i key={hintIndex} className={hintIndex < shown ? "is-shown" : undefined} />)}
                      </span>
                      <button type="button" className="secondary quiz-hint-button"
                        onClick={() => setHintsShown(previous => ({ ...previous, [question.id]: shown + 1 }))}>
                        {shown === 0 ? "Show a hint" : `Show hint ${shown + 1}/${hints.length}`}
                      </button>
                    </div>
                  )}
                </div>
              )}
              {done && (
                <div className="quiz-feedback" role="group" aria-label={`Feedback for question ${index + 1}`}>
                  <p className={`quiz-fb ${correct ? "quiz-correct" : "quiz-wrong"}`}>
                    <span className="quiz-icon" aria-hidden="true">{correct ? "✓" : "✗"}</span>
                    <span>
                    <strong>{correct ? "Correct. " : "Review this one. "}</strong>
                    {question.kind === "num"
                      ? (!correct && <>
                          {answered(question) ? `You entered ${typed[question.id]}. ` : "No valid number entered. "}
                          Expected {question.answer} (±{question.tol ?? defaultTolerance}){question.unit ? ` ${question.unit}` : ""}.{" "}
                        </>)
                      : !correct && question.wrong?.find(item => item.index === answers[question.id])?.msg
                        && <MathText text={`${question.wrong.find(item => item.index === answers[question.id])!.msg} `} />}
                    </span>
                  </p>
                  {question.explanation && <div className="quiz-explanation"><RichText text={question.explanation} /></div>}
                </div>
              )}
            </fieldset>
          );
        })}
        {score === undefined ? (
          <button type="submit" disabled={current.some(question => !answered(question))}>Check answers</button>
        ) : (
          <>
            <p role="status" className="quiz-score"><strong>Score {score}/{count}</strong></p>
            <button type="button" onClick={() => {
              setAttempt(previous => previous + 1);
              setAnswers({});
              setTyped({});
              setVerified({});
              setTouched({});
              setHintsShown({});
              setScore(undefined);
            }}>Try again</button>
          </>
        )}
      </form>
    </section>
  );
}
