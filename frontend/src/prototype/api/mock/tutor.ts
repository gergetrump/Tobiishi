import type { TutorEvent, TutorRequest } from "../types";

/* Canned tutor: streams a plausible answer word by word so the margin-thread UI can be designed offline.
   It never reveals answers. The real endpoint should emit the same TutorEvent sequence. */

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("aborted", "AbortError")); }, { once: true });
  });

function reply(req: TutorRequest): string {
  const quote = req.quote.length > 90 ? `${req.quote.slice(0, 90)}…` : req.quote;
  if (req.kind === "hint") {
    return "Here is one nudge, not the answer: write down what the question gives you, then ask which of those numbers the quantity you need depends on. Try that and see what is left.";
  }
  const turns = req.history.filter((m) => m.role === "learner").length;
  if (turns > 1) {
    return "Good follow-up. Try to say it in your own words first: what changes when $n$ doubles, and what stays the same? If your version holds, you have the idea.";
  }
  return [
    `You selected: "${quote}"`,
    "",
    "**Short version.** Count how many times the dominating step runs as a function of $n$, then keep only the fastest-growing term.",
    "",
    "- Constants change the running time, not the *growth rate*.",
    "- Lower-order terms vanish for large $n$.",
    "",
    "(This is a placeholder reply from the mock tutor.)",
  ].join("\n");
}

export async function* mockTutor(req: TutorRequest, signal?: AbortSignal): AsyncGenerator<TutorEvent> {
  try {
    await wait(350, signal);
    for (const word of reply(req).split(/(?<=\s)/)) {
      yield { type: "delta", text: word };
      await wait(35, signal);
    }
    yield { type: "done" };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") { yield { type: "done" }; return; }
    yield { type: "error", message: "The mock tutor failed." };
  }
}
