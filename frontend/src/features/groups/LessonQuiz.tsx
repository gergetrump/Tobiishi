import { useState, type FormEvent } from "react";
import type { NumQuestion, QuizQuestion } from "./GroupConfiguration";
import { MathText, plainMathLabel } from "./LessonMath";

const attemptSize = 3;
const defaultTolerance = 0.01;

/** Options that are only math have no readable text, so name them from the TeX source, or fall back to "Option A". */
function optionLabel(option: string, index: number) {
  const text = plainMathLabel(option);
  return `Option ${String.fromCharCode(65 + index)}${text ? `: ${text}` : ""}`;
}

function parseNumber(text: string | undefined) {
  if (text === undefined || !text.trim()) return NaN;
  return Number(text.trim().replace(",", "."));
}

function numCorrect(question: NumQuestion, text: string | undefined) {
  const value = parseNumber(text);
  return Number.isFinite(value) && Math.abs(value - question.answer) <= (question.tol ?? defaultTolerance);
}

export default function LessonQuiz({ questions }: { questions: QuizQuestion[] }) {
  const [attempt, setAttempt] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  /** The number last verified with "Check" for each numeric question. */
  const [verified, setVerified] = useState<Record<string, string>>({});
  const [hintsShown, setHintsShown] = useState<Record<string, number>>({});
  const [score, setScore] = useState<number>();
  const count = Math.min(attemptSize, questions.length);
  const current = Array.from({ length: count }, (_, index) => questions[(attempt + index) % questions.length]);

  function isCorrect(question: QuizQuestion) {
    return question.kind === "num" ? numCorrect(question, typed[question.id]) : answers[question.id] === question.correctIndex;
  }

  function answered(question: QuizQuestion) {
    return question.kind === "num" ? Number.isFinite(parseNumber(typed[question.id])) : answers[question.id] !== undefined;
  }

  function grade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setScore(current.filter(isCorrect).length);
  }

  return (
    <section className="lesson-block lesson-check" aria-label="Self-check">
      <h2>Self-check</h2>
      <form className="lesson-quiz" onSubmit={grade}>
        {current.map((question, index) => {
          const hints = (question.hints ?? []).slice(0, 3);
          const shown = Math.min(hintsShown[question.id] ?? 0, hints.length);
          const done = score !== undefined;
          const correct = isCorrect(question);
          return (
            <fieldset key={`${attempt}-${question.id}`} disabled={done} aria-label={`Question ${index + 1}: ${plainMathLabel(question.prompt)}`}>
              <legend>{index + 1}. <MathText text={question.prompt} /></legend>
              {question.kind === "num" ? (
                <>
                  <div className="quiz-num">
                    <input type="number" step="any" inputMode="decimal" required value={typed[question.id] ?? ""}
                      aria-label={`Answer to question ${index + 1}${question.unit ? ` in ${question.unit}` : ""}`}
                      onChange={event => setTyped(previous => ({ ...previous, [question.id]: event.target.value }))} />
                    {question.unit && <span className="quiz-unit" aria-hidden="true">{question.unit}</span>}
                    <button type="button" className="secondary quiz-num-check" disabled={done || !answered(question)}
                      onClick={() => setVerified(previous => ({ ...previous, [question.id]: typed[question.id] }))}>
                      Check this answer
                    </button>
                  </div>
                  {!done && verified[question.id] !== undefined && verified[question.id] === typed[question.id] && (
                    <p role="status" className={numCorrect(question, verified[question.id]) ? "quiz-correct quiz-feedback" : "quiz-wrong quiz-feedback"}>
                      {numCorrect(question, verified[question.id]) ? "That matches." : "Not quite. Try again, or reveal a hint."}
                    </p>
                  )}
                </>
              ) : question.options.map((option, optionIndex) => (
                <label className="quiz-choice" key={option}>
                  <input type="radio" name={question.id} required aria-label={optionLabel(option, optionIndex)} checked={answers[question.id] === optionIndex}
                    onChange={() => setAnswers(previous => ({ ...previous, [question.id]: optionIndex }))} />
                  <MathText text={option} />
                </label>
              ))}
              {hints.length > 0 && (
                <div className="quiz-hints">
                  {shown > 0 && (
                    <ol aria-label={`Hints for question ${index + 1}`}>
                      {hints.slice(0, shown).map((hint, hintIndex) => (
                        <li key={hintIndex}><strong>Hint {hintIndex + 1}/{hints.length}:</strong> <MathText text={hint} /></li>
                      ))}
                    </ol>
                  )}
                  {shown < hints.length && !done && (
                    <button type="button" className="secondary quiz-hint-button"
                      onClick={() => setHintsShown(previous => ({ ...previous, [question.id]: shown + 1 }))}>
                      {shown === 0 ? "Show a hint" : `Show hint ${shown + 1}/${hints.length}`}
                    </button>
                  )}
                </div>
              )}
              {done && (
                <div className="quiz-feedback" role="group" aria-label={`Feedback for question ${index + 1}`}>
                  <p className={correct ? "quiz-correct" : "quiz-wrong"}>
                    <strong>{correct ? "Correct. " : "Review this one. "}</strong>
                    {question.kind === "num"
                      ? (!correct && <>
                          {answered(question) ? `You entered ${typed[question.id]}. ` : "No valid number entered. "}
                          Expected {question.answer} (±{question.tol ?? defaultTolerance}){question.unit ? ` ${question.unit}` : ""}.{" "}
                        </>)
                      : !correct && question.wrong?.find(item => item.index === answers[question.id])?.msg
                        && <MathText text={`${question.wrong.find(item => item.index === answers[question.id])!.msg} `} />}
                    {question.explanation && <MathText text={question.explanation} />}
                  </p>
                </div>
              )}
            </fieldset>
          );
        })}
        {score === undefined ? (
          <button type="submit" disabled={current.some(question => !answered(question))}>Check answers</button>
        ) : (
          <>
            <p role="status"><strong>Score {score}/{count}</strong></p>
            <button type="button" onClick={() => {
              setAttempt(previous => previous + 1);
              setAnswers({});
              setTyped({});
              setVerified({});
              setHintsShown({});
              setScore(undefined);
            }}>Try again</button>
          </>
        )}
      </form>
    </section>
  );
}
