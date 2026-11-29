import { useState, type FormEvent } from "react";
import type { QuizQuestion } from "./GroupConfiguration";
import { MathText } from "./LessonMath";

const attemptSize = 3;

export default function LessonQuiz({ questions }: { questions: QuizQuestion[] }) {
  const [attempt, setAttempt] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [score, setScore] = useState<number>();
  const count = Math.min(attemptSize, questions.length);
  const current = Array.from({ length: count }, (_, index) => questions[(attempt + index) % questions.length]);

  function grade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setScore(current.filter(question => answers[question.id] === question.correctIndex).length);
  }

  return (
    <section className="lesson-block lesson-check" aria-label="Self-check">
      <h2>Self-check</h2>
      <form className="lesson-quiz" onSubmit={grade}>
        {current.map((question, index) => (
          <fieldset key={question.id} disabled={score !== undefined}>
            <legend>{index + 1}. <MathText text={question.prompt} /></legend>
            {question.options.map((option, optionIndex) => (
              <label className="quiz-choice" key={option}>
                <input type="radio" name={question.id} required checked={answers[question.id] === optionIndex}
                  onChange={() => setAnswers(previous => ({ ...previous, [question.id]: optionIndex }))} />
                <MathText text={option} />
              </label>
            ))}
            {score !== undefined && (
              <p className={answers[question.id] === question.correctIndex ? "quiz-correct" : undefined}>
                <strong>{answers[question.id] === question.correctIndex ? "Correct. " : "Review this one. "}</strong>
                <MathText text={question.explanation} />
              </p>
            )}
          </fieldset>
        ))}
        {score === undefined ? (
          <button type="submit" disabled={current.some(question => answers[question.id] === undefined)}>Check answers</button>
        ) : (
          <>
            <p role="status"><strong>Score {score}/{count}</strong></p>
            <button type="button" onClick={() => {
              setAttempt(previous => previous + 1);
              setAnswers({});
              setScore(undefined);
            }}>Try again</button>
          </>
        )}
      </form>
    </section>
  );
}
