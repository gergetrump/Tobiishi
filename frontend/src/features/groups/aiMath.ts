// Normalises the math in AI-written margin notes to the \( ... \) / \[ ... \] form the lesson renderer understands.
// Lesson text itself is never passed through here: it stays \( \) / \[ \] only.

const codePattern = /(\x60\x60\x60[\s\S]*?\x60\x60\x60|\x60[^\x60\n]+\x60)/;
// Existing or alternative delimiters, and bare environments (kept verbatim).
const mathPattern = new RegExp(
  [
    String.raw`\\\[([\s\S]+?)\\\]`, // \[ .. \]
    String.raw`\\\(([\s\S]+?)\\\)`, // \( .. \)
    String.raw`\$\$([\s\S]+?)\$\$`, // $$ .. $$
    String.raw`(?<![\\$\w])\$(?![\s$])([^$\n]+?)(?<![\s\\])\$(?![\d$\w])`, // $ .. $ (not currency: "$5 and $10")
    String.raw`(\\begin\{([a-zA-Z*]+)\}[\s\S]+?\\end\{\6\})`, // bare environment
  ].join("|"),
  "g",
);

/** Cleans the inside of a math fragment: stray double escapes, `\|` written for a bar, a lone trailing backslash. */
function cleanMath(raw: string) {
  let math = raw.trim();
  if (!/\\begin\{/.test(math)) math = math.replace(/\\\\(?=[A-Za-z|,;])/g, "\\");
  math = math.replace(/\\\|/g, "|");
  math = math.replace(/(?<!\\)\\\s*$/, "").trim();
  return math;
}

const texWord = /(?<![A-Za-z0-9:])\\(?:[A-Za-z]{2,}|[|{},;])|[A-Za-z0-9)}\]][\^_]\{|[A-Za-z]\^[A-Za-z0-9]/;
const glueOperator = /^[=+\-*/<>≈≤≥~±]+$/;
// One-character operands and bracketed bars/operands: "|V|", "(N)", "k", "1".
const glueOperand = /^[([|]*[A-Za-z0-9][)\]|]*$|^[|]+[A-Za-z0-9\\]*[|]+$|^[A-Za-z0-9]+[=+\-*/<>][A-Za-z0-9]+$/;
const hasOperator = /[=+\-*/<>|()^_]/;

function balanced(text: string) {
  return (text.match(/\{/g)?.length ?? 0) - (text.match(/\}/g)?.length ?? 0);
}

/** Wraps the maximal TeX-looking run of each line of plain text in \( \). Conservative: needs a real TeX command or script. */
function wrapBareTex(plain: string) {
  return plain.split("\n").map(rawLine => {
    const line = rawLine.replace(/(?<!\\)\\+(?=\s*$)/, m => (m.length === 1 ? "" : m));
    if (!texWord.test(line)) return line;
    const parts = line.split(/(\s+)/); // words at even indices, whitespace at odd
    const kind = parts.map((part, index) => {
      if (index % 2 || !part) return "";
      const bare = part.replace(/[.,;:!?]+$/, "");
      return texWord.test(bare) ? "T" : glueOperator.test(part) || glueOperand.test(bare) ? "G" : "O";
    });
    const out: string[] = [];
    let index = 0;
    while (index < parts.length) {
      if (index % 2 || kind[index] === "O" || kind[index] === "") { out.push(parts[index]); index++; continue; }
      let end = index;
      let hasTex = false;
      let cursor = index;
      while (cursor < parts.length && (cursor % 2 || kind[cursor] === "T" || kind[cursor] === "G")) {
        if (cursor % 2 === 0) { end = cursor; if (kind[cursor] === "T") hasTex = true; }
        cursor++;
      }
      // Extend over words until braces balance (\frac{a + b}{c}).
      while (balanced(parts.slice(index, end + 1).join("")) > 0 && end + 2 < parts.length) end += 2;
      if (!hasTex) { out.push(...parts.slice(index, end + 1)); index = end + 1; continue; }
      let first = index;
      let last = end;
      const edge = (at: number) => kind[at] === "G" && !hasOperator.test(parts[at]);
      while (first < last && edge(first)) first += 2;
      while (last > first && edge(last)) last -= 2;
      const run = parts.slice(first, last + 1).join("");
      const tail = /[.,;:!?]+$/.exec(run)?.[0] ?? "";
      const body = tail ? run.slice(0, -tail.length) : run;
      out.push(...parts.slice(index, first), `\\(${cleanMath(body)}\\)${tail}`);
      out.push(...parts.slice(last + 1, end + 1));
      index = end + 1;
    }
    return out.join("");
  }).join("\n");
}

function normalizeSegment(segment: string) {
  const text = /\\begin\{/.test(segment) ? segment : segment.replace(/\\\\(?=[A-Za-z()[\]|,;])/g, "\\");
  let result = "";
  let offset = 0;
  for (const match of text.matchAll(mathPattern)) {
    result += wrapBareTex(text.slice(offset, match.index).replace(/\\\$/g, "$"));
    if (match[5] !== undefined) result += match[5];
    else if (match[1] !== undefined || match[3] !== undefined) result += `\\[${cleanMath(match[1] ?? match[3])}\\]`;
    else result += `\\(${cleanMath(match[2] ?? match[4])}\\)`;
    offset = match.index + match[0].length;
  }
  return result + wrapBareTex(text.slice(offset).replace(/\\\$/g, "$"));
}

/** Math from AI notes: accepts \( \), \[ \], $ $ and $$ $$, repairs common escapes, and wraps obvious bare TeX. */
export function normalizeAiMath(text: string) {
  return text.split(codePattern).map((piece, index) => (index % 2 ? piece : normalizeSegment(piece))).join("");
}
