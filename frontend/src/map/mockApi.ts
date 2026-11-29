/* Offline MapApi for demos and UI work: three courses, five members, simulated uploads and a ~3 s generation job.
 * State persists in localStorage (`tobiishi.map-mock.v1`) when available; `?mockReset=1` starts from the seed again. */
import { MOCK_COMMUNITY } from "./mockCommunity";
import { fileError } from "../api/groupMaterials";
import { cleanReading, readingProgress } from "./mapping";
import type { LevelStatus, MapInput, MapIsland, MapMember, MapTopic } from "./contract";
import type { TopicLesson } from "../features/groups/GroupConfiguration";
import type { Insight } from "../features/groups/LessonTutor";
import { NotImplementedInBackend, OwnerControlsUnavailable, PublicGroupsUnavailable, type GenerationJob, type MapApi, type MapProfile, type MaterialKind, type MaterialSummary, type PublicGroup, type StudyGroup } from "./api";

type BaseStatus = Exclude<LevelStatus, "done">;
type MockTopic = Omit<MapTopic, "status"> & { status: BaseStatus };
type MockIsland = { id: string; title: string; ownerId: string; topics: MockTopic[] };
type MockPerson = { id: string; name: string; avatarUrl?: string };
type MockMembership = { islandId: string; memberId: string; topicId: string | null; completed: string[]; /** Reading percent per topic ID (the backend keeps the maximum). */ reading?: Record<string, number> };
/** `failAt`: the simulated job fails once this much time has passed (see `generationFailure`). */
type MockJob = { id: string; islandId: string; topicId: string; createdAt: number; failed?: string; failAt?: number };

interface MockState {
  version: 1;
  me: string;
  islands: MockIsland[];
  /** Islands reachable through `acceptInvite`, oldest first. */
  invitable: MockIsland[];
  /** Ids of the groups listed in Discover (`open_join`). Missing in state saved by an older mock: filled from the catalog. */
  openIds?: string[];
  people: MockPerson[];
  memberships: MockMembership[];
  materials: Record<string, MaterialSummary[]>;
  jobs: Record<string, MockJob>;
  profile: { revision: number; document: Record<string, unknown> };
  nextId: number;
}

export interface MockMapApiOptions {
  /** Defaults to `localStorage` when accessible; `null` keeps state in memory only. */
  storage?: Storage | null;
  /** Start from the seed data, discarding saved state. Defaults to `?mockReset=1`. */
  reset?: boolean;
  /** Start as a brand-new user: no display name and no groups (the invitable island stays). Defaults to `?auth=1`. */
  newUser?: boolean;
  /** Duration of a simulated generation job. */
  generationMs?: number;
  /** Simulated request latency. */
  latencyMs?: number;
  /**
   * Demo of the error paths of generation. "first": the first job of each topic fails halfway (a retry succeeds);
   * "unavailable": `requestGeneration` rejects like the real backend does today. Defaults to `?mockGeneration=`.
   */
  generationFailure?: "first" | "unavailable" | null;
}

const storageKey = "tobiishi.map-mock.v1";
const me = "mock-user-you";

/** Small SVG avatar (initials on a coloured disc) as a data URL. */
function avatar(name: string, hue: number): string {
  const initials = name.split(/\s+/).map(part => part[0] ?? "").join("").slice(0, 2).toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">`
    + `<rect width="64" height="64" fill="hsl(${hue} 45% 82%)"/>`
    + `<circle cx="32" cy="32" r="26" fill="hsl(${hue} 50% 42%)"/>`
    + `<text x="32" y="40" font-family="Georgia,serif" font-size="22" text-anchor="middle" fill="#fbf4e6">${initials}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function topics(prefix: string, rows: Array<[string, MockTopic["kind"], BaseStatus]>): MockTopic[] {
  return rows.map(([title, kind, status], index) => ({ id: `${prefix}-t${index + 1}`, title, kind, status }));
}

function seed(): MockState {
  const islands: MockIsland[] = [
    { id: "mock-analysis", title: "Analysis 1", ownerId: me, topics: topics("ana", [
      ["Sets and numbers", "topic", "generated"], ["Sequences", "topic", "generated"], ["Exercise sheet 1", "exercise", "generated"],
      ["Series", "topic", "generated"], ["Continuity", "topic", "known"], ["Exercise sheet 2", "exercise", "known"],
      ["Differentiation", "topic", "fogged"], ["Riemann integral", "topic", "fogged"],
    ]) },
    { id: "mock-algorithms", title: "Introduction to Algorithms", ownerId: "mock-user-lena", topics: topics("algo", [
      ["Asymptotic notation", "topic", "generated"], ["Sorting", "topic", "generated"], ["Exercise: sorting", "exercise", "generated"],
      ["Heaps and priority queues", "topic", "generated"], ["Hashing", "topic", "known"], ["Search trees", "topic", "known"],
      ["Graph traversal", "topic", "fogged"], ["Shortest paths", "topic", "fogged"], ["Dynamic programming", "topic", "fogged"],
    ]) },
    { id: "mock-networks", title: "Computer Networks", ownerId: "mock-user-jonas", topics: topics("net", [
      ["Layers and protocols", "topic", "generated"], ["Physical layer", "topic", "known"], ["Data link layer", "topic", "fogged"],
      ["Exercise: framing", "exercise", "fogged"], ["Network layer", "topic", "fogged"], ["Transport layer", "topic", "fogged"],
    ]) },
  ];
  const invitable: MockIsland[] = [
    { id: "mock-linalg", title: "Linear Algebra", ownerId: "mock-user-aylin", topics: topics("la", [
      ["Vector spaces", "topic", "generated"], ["Linear maps", "topic", "generated"], ["Matrices", "topic", "known"],
      ["Determinants", "topic", "fogged"], ["Eigenvalues", "topic", "fogged"], ["Exercise sheet 1", "exercise", "fogged"],
      ["Inner products", "topic", "fogged"],
    ]) },
  ];
  const people: MockPerson[] = [
    { id: "mock-user-lena", name: "Lena Hoffmann", avatarUrl: avatar("Lena Hoffmann", 15) },
    { id: "mock-user-jonas", name: "Jonas Weber", avatarUrl: avatar("Jonas Weber", 200) },
    { id: "mock-user-aylin", name: "Aylin Demir", avatarUrl: avatar("Aylin Demir", 290) },
    // No picture: the app shows its fallback avatar.
    { id: "mock-user-tom", name: "Tom Becker" },
  ];
  const memberships: MockMembership[] = [
    { islandId: "mock-analysis", memberId: me, topicId: "ana-t2", completed: ["ana-t1", "ana-t2"], reading: { "ana-t4": 43 } },
    { islandId: "mock-analysis", memberId: "mock-user-lena", topicId: "ana-t4", completed: ["ana-t1", "ana-t2", "ana-t3", "ana-t4"] },
    { islandId: "mock-analysis", memberId: "mock-user-tom", topicId: null, completed: [], reading: { "ana-t3": 30, "ana-t4": 60 } },
    { islandId: "mock-algorithms", memberId: me, topicId: "algo-t1", completed: ["algo-t1"], reading: { "algo-t2": 60 } },
    { islandId: "mock-algorithms", memberId: "mock-user-lena", topicId: "algo-t4", completed: ["algo-t1", "algo-t2", "algo-t3", "algo-t4"] },
    { islandId: "mock-algorithms", memberId: "mock-user-jonas", topicId: "algo-t2", completed: ["algo-t1", "algo-t2"], reading: { "algo-t3": 25, "algo-t4": 50 } },
    { islandId: "mock-algorithms", memberId: "mock-user-aylin", topicId: "algo-t2", completed: ["algo-t1", "algo-t2"] },
    { islandId: "mock-networks", memberId: me, topicId: null, completed: [] },
    { islandId: "mock-networks", memberId: "mock-user-jonas", topicId: "net-t1", completed: ["net-t1"] },
    { islandId: "mock-networks", memberId: "mock-user-aylin", topicId: null, completed: [] },
    { islandId: "mock-linalg", memberId: "mock-user-aylin", topicId: "la-t2", completed: ["la-t1", "la-t2"] },
    { islandId: "mock-linalg", memberId: "mock-user-tom", topicId: "la-t1", completed: ["la-t1"] },
  ];
  const material = (id: string, filename: string, kind: MaterialKind, mine = false): MaterialSummary =>
    ({ id, filename, kind, status: "queued", canDelete: mine });
  return {
    version: 1,
    me,
    islands,
    invitable,
    people,
    memberships,
    materials: {
      "mock-analysis": [material("mock-m1", "Lecture 05 Continuity.pdf", "lecture", true), material("mock-m2", "Sheet 02.pdf", "exercise")],
      "mock-algorithms": [material("mock-m3", "Lecture 06 Search trees.pdf", "lecture")],
      "mock-networks": [material("mock-m4", "Lecture 02 Physical layer.pdf", "lecture")],
    },
    jobs: {},
    profile: { revision: 1, document: { displayName: "Sam Fischer", picture: "" } },
    nextId: 1,
  };
}

/** Public groups of the mock: a joined one, and some to join (one with a very long name and description, for layout checks). */
function publicCatalog(): Array<{ island: MockIsland; description: string | null; members: number }> {
  return [
    { island: { id: "mock-algorithms", title: "Introduction to Algorithms", ownerId: "mock-user-lena", topics: [] },
      description: "Weekly problem sessions for the algorithms lecture.", members: 4 },
    { island: { id: "mock-physics", title: "Experimental Physics 2", ownerId: "mock-user-tom", topics: topics("phy", [
      ["Electrostatics", "topic", "generated"], ["Magnetostatics", "topic", "generated"], ["Induction", "topic", "known"],
      ["Maxwell's equations", "topic", "fogged"], ["Waves", "topic", "fogged"],
    ]) }, description: "Lecture notes and exercise discussions for the second physics course.", members: 12 },
    { island: { id: "mock-long", title: "Advanced Topics in Computational Statistics and Probabilistic Machine Learning (Winter Term, Master)",
      ownerId: "mock-user-aylin", topics: topics("long", [["Sampling", "topic", "generated"], ["Variational inference", "topic", "fogged"]]) },
      description: "A group for everybody working through the master level course on computational statistics, Monte Carlo methods, variational inference and probabilistic programming. We share summaries, meet on Thursdays in the library, and prepare for the oral exam together.".repeat(2),
      members: 1043 },
    { island: { id: "mock-empty", title: "Study skills", ownerId: "mock-user-jonas", topics: [] }, description: null, members: 2 },
  ];
}

/** A lesson using every optional field of the richer shape (lesson/2), about a made-up topic. */
function richMockLesson(): TopicLesson {
  return {
    summary: "Sorting networks compare fixed pairs of wires, so the comparisons never depend on the data, and \\(n\\) wires need \\(O(n \\log^2 n)\\) comparators. This is sample content from the offline mock.",
    goalMinutes: 12,
    keyFormulas: [
      "\\text{very long formula label}: \\; a_1 + a_2 + a_3 + a_4 + a_5 + a_6 + a_7 + a_8 + a_9 + a_{10} + a_{11} + a_{12} = S",
      "C(n) \\le n\\lceil \\log_2 n \\rceil^{2}",
      "D(2^k) = \\frac{k(k+1)}{2}",
      "\\text{sorted} \\iff \\forall\\, i<j:\\; y_i \\le y_j \\text{ for every input from } \\{0,1\\}^n",
    ],
    glossary: {
      "comparator": { text: "A gate with two wires that puts the smaller value on the upper wire and the larger on the lower wire." },
      "depth": { text: "The number of comparator layers, counted when independent comparators run in parallel." },
      "zero-one principle": { text: "A network that sorts every input of zeros and ones sorts every input of numbers." },
    },
    sections: [
      { title: "Comparators and wires", pages: "1-2", body: "A comparator takes two wires and swaps their values when they are out of order. A network is a fixed list of comparators, so its depth does not depend on the input.",
        gist: "A sorting network is a fixed wiring diagram of comparators.",
        why: "Because the comparisons are fixed, every layer can run in parallel in hardware, and a network can be checked without running it on real data.",
        takeaway: "The same comparators run on every input.",
        callouts: [
          { kind: "example", title: "Two wires", body: "Inputs (5, 2) enter one comparator. The upper wire leaves with 2 and the lower with 5.\n\nWith inputs (2, 5) nothing changes, so the comparator is idle but still present." },
          { kind: "steps", title: "Check a network by hand", body: "1. Write the four inputs on four wires.\n2. Apply the first layer of comparators.\n3. Apply the second layer using the new values.\n4. Read the outputs from top to bottom and confirm they ascend." },
          { kind: "example", title: "A long worked example with a title that keeps going so that it wraps onto a second line on narrow screens", body: "Take eight wires carrying the values 7, 3, 9, 1, 8, 2, 6 and 4. The first layer compares the pairs (1,2), (3,4), (5,6) and (7,8) and leaves 3, 7, 1, 9, 2, 8, 4, 6. The second layer compares wires that are two apart, the third merges the two sorted halves, and every layer needs only one comparator per wire pair.\n\nAfter the last layer the outputs read 1, 2, 3, 4, 6, 7, 8, 9. Notice that the same six layers would have run if the inputs had been already sorted, reversed, or all equal, because the wiring never looks at the data. The only thing that changes between inputs is which comparators swap and which stay idle, and an idle comparator costs the same silicon as a busy one.\n\nThis is why the depth of the network, not the number of swaps, is the quantity to optimise." },
          { kind: "trap", title: "An empty note", body: "" },
          { kind: "deeper", body: "" },
        ] },
      { title: "The zero-one principle", pages: "3", body: "To test a network it is enough to try all inputs made of zeros and ones. For n wires that is \\(2^n\\) cases instead of \\(n!\\) orderings, and a comparator treats zeros and ones like any two values.",
        gist: "Test with zeros and ones only, and you have tested everything.",
        why: "It turns an unbounded testing problem into a finite one, and it is the reason the proofs in this chapter stay short.",
        takeaway: "Checking \\(2^n\\) bit patterns proves correctness for all inputs.",
        callouts: [
          { kind: "trap", title: "Not a statement about speed", body: "The principle says nothing about how many comparators you need. A correct network can still be far larger than necessary." },
          { kind: "steps", title: "Code and math together", body: "Write the test as `for mask in range(2**n)` in code\nCheck the count \\(2^n\\) against \\(n!\\) for n = 4: 16 versus 24\nStop at the first mask where `out != sorted(out)`" },
          { kind: "trap", title: "Code and math in a trap", body: "Writing `2^n` in code is not \\(2^n\\) in math: in Python `2^n` is XOR, so use `2**n`.\n- the exponent \\(n\\) must be an integer\n- \\(n! = 1 \\cdot 2 \\cdots n\\) grows faster than \\(2^n\\)" },
          { kind: "deeper", title: "Why monotone maps matter", body: "Applying a monotone function such as \\(f(x) = [x > t]\\) to every wire commutes with each comparator. A network that fails on some input therefore fails on the zero-one input obtained by choosing a suitable threshold \\(t\\)." },
        ] },
      { title: "Counting comparators and depth", pages: "4-5", body: "Merging two sorted halves recursively gives a comparator count that grows like n log squared n. The depth of this construction is the sum of the layers needed at each merge level, which is much smaller than the comparator count.",
        gist: "Recursive merging gives networks of size \\(O(n \\log^2 n)\\).",
        equation: "C(n) = 2\\,C\\!\\left(\\tfrac{n}{2}\\right) + \\frac{n}{2}\\log_2 n \\;\\Rightarrow\\; C(n) = \\sum_{j=1}^{\\log_2 n} 2^{\\log_2 n - j}\\cdot \\frac{2^{j}}{2}\\, j = \\frac{n}{2}\\sum_{j=1}^{\\log_2 n} j = \\frac{n \\log_2 n\\,(\\log_2 n + 1)}{4}",
        why: "Size and depth trade off differently in software and in hardware, so you should always ask which of the two a design needs.",
        takeaway: "Merging halves costs about n log squared n comparators in total.",
        callouts: [
          { kind: "example", body: "For n = 8 the formula gives \\(8 \\cdot 3 \\cdot 4 / 4 = 24\\) comparators, and the depth is \\(3 \\cdot 4 / 2 = 6\\) layers." },
        ] },
      { title: "Where \\((\\hat y-y)x\\) comes from, and text patterns", pages: "6",
        body: "Match a word with `\\bthe\\b`, a capital at the start with `^[A-Z]`, and a whole line with `^the$`. The price $5 and the cost $7 are plain text, not math. Math such as \\(x^2\\) still renders, and a broken fragment like \\(\\frac{1}{\\) stays readable.\n\nSteps in order:\n1. Read the input\n2. Compare the pairs\n3. Write the output\n\nThings to remember:\n- fixed wiring\n- no data-dependent branches\n• a comparator is a gate",
        gist: "Use `code` for patterns and \\(x\\) for math.\n- first point\n- second point",
        why: "Plain lists work here too:\n- they stay short\n- they stay readable",
        takeaway: "Backticks mean code, backslash-parenthesis means math.",
        callouts: [
          { kind: "example", title: "Worked example", body: "Match `^the$` against the line the.\n- it matches\n- the dollar sign is literal" },
          { kind: "trap", title: "Trap", body: "A `$` alone never starts math." },
          { kind: "steps", title: "Steps", body: "Write down the pattern\nTest it on one line\nTest it on an empty line" },
          { kind: "deeper", title: "Go deeper (optional): anchors", body: "Anchors match positions, not characters.\n\nSo `^` and `$` have zero width." },
        ] },
    ],
    questions: [
      { id: "r1", kind: "num", prompt: "How many layers does a sorting network built this way have for n = 16 wires? Use \\(D(2^k) = k(k+1)/2\\).", answer: 10, tol: 0.01, unit: "layers",
        hints: ["Write n as a power of two first.", "Here k = 4.", "Substitute k = 4 into k(k+1)/2."],
        explanation: "With k = 4 we get 4 \\cdot 5 / 2 = 10 layers." },
      { id: "r5", kind: "num", prompt: "What is half of one, as a number or a fraction a/b?\nLines of the prompt\nkeep going on and on so that this question needs several lines to read.", answer: 0.5, tol: 0.001,
        hints: ["Think of splitting one into two equal parts.", "Write it as 1/2 or 0.5."], explanation: "Half of one is 1/2 = 0.5.\n- also 0,5 with a comma" },
      { id: "r2", kind: "num", prompt: "A network has 24 comparators and 6 layers. What is the average number of comparators per layer?", answer: 4, tol: 0.5, unit: "comparators",
        explanation: "24 / 6 = 4." },
      { id: "r3", prompt: "Which statement is the zero-one principle?", options: ["Networks with zero depth are sorted", "A network that sorts all 0-1 inputs sorts all inputs", "Comparators may only compare zeros", "Only n! inputs need testing"], correctIndex: 1,
        wrong: [{ index: 0, msg: "Depth is about layers, not about the inputs." }, { index: 3, msg: "That is the number of permutations, the cost the principle avoids." }],
        hints: ["Think about which finite set of inputs suffices."],
        explanation: "Testing all \\(2^n\\) bit patterns suffices." },
      { id: "r4", prompt: "What is fixed in advance in a sorting network?", options: ["The list of comparators", "The input values", "The outcome of each comparison"], correctIndex: 0,
        wrong: [{ index: 2, msg: "Outcomes depend on the data; only the positions are fixed." }],
        explanation: "Only the wiring is fixed." },
    ],
  };
}

// ---- Mock lesson with symbol-keyed glossary entries (hover cards on formula symbols). Dummy content. ----
function symbolMockLesson(): TopicLesson {
  return {
    summary: "A series adds the terms \\(a_i\\) of a sequence. The partial sum \\(S_n\\) adds the first \\(n\\) terms, and a geometric series has a constant ratio \\(r\\). This is sample content from the offline mock.",
    goalMinutes: 8,
    keyFormulas: ["S_n = \\sum_{i=1}^{n} a_i", "\\sum_{i=0}^{\\infty} r^i = \\frac{1}{1-r} \\quad (|r| < 1)", "|S_n - S| < \\varepsilon \\text{ for all } n \\ge N"],
    glossary: {
      "S_n": { text: "The partial sum of the first \\(n\\) terms: \\(S_n = a_1 + \\dots + a_n\\)." },
      "a_i": { text: "The \\(i\\)-th term of the sequence that is being added up." },
      "r": { text: "The ratio between two consecutive terms of a geometric series." },
      "\\varepsilon": { text: "A small positive tolerance: how close the partial sums must get to the limit." },
      "N": { text: "An index after which every partial sum stays within the tolerance." },
      "convergence": { text: "The partial sums approach one finite number as more terms are added." },
      "partial sum": { text: "The sum of only the first few terms of a series." },
    },
    sections: [
      { title: "Partial sums", body: "Adding the first \\(n\\) terms gives the partial sum \\(S_n\\). A series shows convergence when the partial sum settles down.",
        gist: "A series is the limit of its partial sums.",
        equation: "S_n = \\sum_{i=1}^{n} a_i = a_1 + a_2 + \\dots + a_n",
        takeaway: "Every question about a series is a question about \\(S_n\\).",
        callouts: [{ kind: "example", title: "Four terms", body: "With \\(a_i = 1/2^i\\) the partial sum is \\(S_4 = 1/2 + 1/4 + 1/8 + 1/16 = 15/16\\)." }] },
      { title: "The geometric series", body: "If each term is the previous one times \\(r\\), the partial sum has a closed form. For \\(|r| < 1\\) the series has convergence to \\(1/(1-r)\\).",
        equation: "S_n = \\sum_{i=0}^{n-1} r^i = \\frac{1 - r^n}{1 - r}, \\qquad \\lim_{n \\to \\infty} S_n = \\frac{1}{1-r}",
        takeaway: "Only a ratio with \\(|r| < 1\\) gives a finite sum." },
      { title: "A deliberately very long section title that keeps going so that the outline row has to wrap onto several lines without breaking the layout of the rail or the panel", body: "Short body text for the long title. The tolerance \\(\\varepsilon\\) and the index \\(N\\) are the two numbers of the definition of convergence.", takeaway: "Long titles wrap." },
    ],
    questions: [
      { id: "s1", prompt: "For which ratios \\(r\\) does the geometric series have a finite sum?", options: ["Only r = 0", "All r with |r| < 1", "All positive r"], correctIndex: 1, explanation: "It needs |r| < 1." },
      { id: "s2", prompt: "What is \\(S_2\\) for the terms 3 and 4?", options: ["3", "7", "12"], correctIndex: 1, explanation: "3 + 4 = 7." },
    ],
  };
}
// ---- end of the symbol-keyed mock lesson ----
/** One saved AI note for the margin of the first section of the rich mock lesson (dummy content). */
export function mockInsights(): Insight[] {
  return [{
    id: "mock-note-1", section: "Comparators and wires", quote: "A comparator takes two wires", mode: "explain",
    question: "Why two wires and not three?",
    answer: {
      heading: "Two wires keep the gate simple",
      paragraphs: [
        "A comparator only has to decide one thing: which of two values is smaller. With three wires you would need to pick a minimum, a median and a maximum, which is three comparisons wired together, not one gate.",
        "Larger gates can always be built from pairs, so the theory stays with \\(2\\)-input comparators, and the cost is counted in comparators.",
      ],
    },
  }, {
    // Dummy note with the delimiter and escape variants a model can emit (raw TeX used to show through).
    id: "mock-note-2", section: "Comparators and wires", quote: "\\(2\\)-input comparators", mode: "derive",
    question: "Derive the growth law.",
    answer: {
      heading: "Growth law for \\(|V|\\)",
      paragraphs: [
        "Escaped bars: \\(\\|V\\| = k\\,N^{\\beta}\\) and the exponent satisfies \\(\\|\\beta\\| < 1\\) with \\(\\|k\\|\\) positive.",
        "Dollar delimiters: with $|V| = k\\,N^{\\beta}$ the log-log plot is a line, and $$\\log |V| = \\log k + \\beta \\log N$$ gives its slope.",
        "Double-escaped: \\\\(\\\\|V\\\\| = k\\\\,N^{\\\\beta}\\\\)",
        "Bare TeX with a stray backslash: |V| = k\\,N^{\\beta} \\",
        "Braces: the set \\(\\{N_1, N_2\\}\\) and the bare form \\frac{a + b}{c} are both fine; it costs $5 and $10 in plain text.",
      ],
    },
  }];
}

/** The mock's lesson for a topic, in the shape the real lesson reader renders (`topic.lesson` of the configuration). */
function mockLesson(title: string): TopicLesson {
  if (title === "Sorting") return richMockLesson();
  if (title === "Series") return symbolMockLesson();
  return {
    summary: `A short, sourced walk through ${title}. This is sample content from the offline mock.`,
    sections: [
      { title: `What ${title} is about`, pages: "1-2", body: `First idea of ${title}. The mock has no source slides, so there is no source pane.`, takeaway: "Start from the definition." },
      { title: "A worked example", pages: "3", body: "Apply the definition to one small case before generalising.", takeaway: "Examples first, then the rule." },
      { title: "Find the relative degree", pages: "4", body: "Differentiate the output until the input appears, for example with \\(L_g L_f^{r-1} h(x) \\neq 0\\) in the inline text.",
        takeaway: "The number of derivatives is the relative degree.",
        equation: "y^{(r)} = L_f^{r} h(x) + L_g L_f^{r-1} h(x)\\, u = \\frac{\\partial}{\\partial x}\\left(\\frac{\\partial h}{\\partial x} f(x)\\right) f(x) + \\frac{\\partial}{\\partial x}\\left(\\frac{\\partial h}{\\partial x} g(x)\\right) g(x)\\, u + \\sum_{i=1}^{n} \\alpha_i(x)\\, z_i^{2}" },
    ],
    check: { question: `State ${title} in one sentence.`, answer: "Any sentence that uses the definition." },
    questions: [
      { id: "q1", prompt: `Which statement fits ${title}?`, options: ["The first", "The second", "The third"], correctIndex: 1, explanation: "The second one follows from the definition." },
      { id: "q2", prompt: "Examples help because they…", options: ["replace the definition", "make the rule concrete", "shorten the lecture"], correctIndex: 1, explanation: "They make the rule concrete." },
      { id: "q4", prompt: "Which expression is the relative degree condition?", options: ["\\(L_g L_f^{r-1} h(x) \\neq 0\\)", "\\(\\frac{\\partial h}{\\partial x} = 0\\)", "\\(\\dot{x} = f(x)\\)"], correctIndex: 0, explanation: "The input first appears after r derivatives." },
      { id: "q3", prompt: "Pick the odd one out.", options: ["A", "B", "C"], correctIndex: 2, explanation: "C is the odd one." },
    ],
  };
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function load(storage: Storage | null, reset: boolean, newUser = false): MockState {
  if (!reset) {
    try {
      const saved = JSON.parse(storage?.getItem(storageKey) ?? "null") as MockState | null;
      if (saved?.version === 1 && Array.isArray(saved.islands)) return saved;
    } catch {
      // Unreadable or blocked storage: fall back to the seed.
    }
  }
  const fresh = seed();
  if (!newUser) return fresh;
  return {
    ...fresh,
    islands: [],
    memberships: [],
    profile: { revision: 0, document: {} },
  };
}

/** A done chapter keeps its demo quiz numbers; a generated one shows only the reading percent the user has reached. */
function topicProgress(status: LevelStatus, index: number, reading: number): MapTopic["progress"] {
  if (status === "done") return { reading: 1, answered: 6, total: 6, firstTry: 4 + (index % 3), done: true };
  if (status === "generated" && reading > 0) return readingProgress(reading);
  return undefined;
}

export function createMockMapApi(options: MockMapApiOptions = {}): MapApi & { reset(): void } {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const reset = options.reset ?? (typeof location !== "undefined" && new URLSearchParams(location.search).get("mockReset") === "1");
  const generationMs = options.generationMs ?? 3000;
  const latencyMs = options.latencyMs ?? 120;
  // `?mockReading=unavailable`: like a backend without the reading route (PUT answers 404, progress omits `reading`).
  const readingUnavailable = typeof location !== "undefined" && new URLSearchParams(location.search).get("mockReading") === "unavailable";
  const urlFailure = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("mockGeneration");
  const generationFailure = options.generationFailure !== undefined ? options.generationFailure
    : urlFailure === "fail" ? "first" : urlFailure === "unavailable" ? "unavailable" : null;
  const newUser = options.newUser ?? (typeof location !== "undefined" && new URLSearchParams(location.search).get("auth") === "1");
  let state = load(storage, reset, newUser);
  const listeners = new Set<(input: MapInput) => void>();

  let listFlaked = false;
  const wait = (ms = latencyMs) => new Promise<void>(resolve => setTimeout(resolve, ms));
  const newId = (prefix: string) => `mock-${prefix}-${Date.now().toString(36)}-${state.nextId++}`;

  function save() {
    try {
      storage?.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Quota or privacy mode: keep working in memory.
    }
  }

  function island(islandId: string): MockIsland {
    const found = state.islands.find(item => item.id === islandId);
    if (!found) throw new Error("Study group not found.");
    return found;
  }

  function myName() {
    const name = state.profile.document.displayName;
    return typeof name === "string" && name.trim() ? name.trim() : "Study group member";
  }

  function myPicture() {
    const picture = state.profile.document.picture;
    return typeof picture === "string" && picture ? picture : undefined;
  }

  function snapshot(): MapInput {
    const mine = new Map(state.memberships.filter(row => row.memberId === state.me).map(row => [row.islandId, new Set(row.completed)]));
    const myReading = new Map(state.memberships.filter(row => row.memberId === state.me).map(row => [row.islandId, row.reading ?? {}]));
    const islands: MapIsland[] = state.islands.map(item => ({
      id: item.id,
      title: item.title,
      topics: item.topics.map((topic, index) => {
        const status: LevelStatus = mine.get(item.id)?.has(topic.id) ? "done" : topic.status;
        const progress = topicProgress(status, index, readingUnavailable ? 0 : myReading.get(item.id)?.[topic.id] ?? 0);
        return progress ? { ...topic, status, progress } : { ...topic, status };
      }),
    }));
    const visible = new Set(state.islands.map(item => item.id));
    const members: MapMember[] = state.memberships.filter(row => visible.has(row.islandId)).map(row => {
      const person = row.memberId === state.me
        ? { id: state.me, name: myName(), avatarUrl: myPicture() }
        : state.people.find(item => item.id === row.memberId) ?? { id: row.memberId, name: "Study group member" };
      const reading = readingUnavailable ? {} : cleanReading(row.reading);
      return {
        ...person, islandId: row.islandId, topicId: row.topicId, completedTopicIds: [...row.completed],
        ...(Object.keys(reading).length ? { reading } : {}),
      };
    });
    return { islands, members };
  }

  function emit() {
    save();
    if (!listeners.size) return;
    const input = snapshot();
    listeners.forEach(listener => listener(input));
  }

  /** An uploaded lecture lifts the first fogged topic to known (the demo's "upload lecture N" step). */
  function liftNextTopic(islandId: string) {
    const next = island(islandId).topics.find(topic => topic.status === "fogged");
    if (next) next.status = "known";
  }

  function jobView(job: MockJob): GenerationJob {
    const elapsed = Date.now() - job.createdAt;
    const base = { id: job.id, islandId: job.islandId, topicId: job.topicId };
    if (job.failAt !== undefined && elapsed >= job.failAt) job.failed ??= "The generator stopped before it finished (simulated failure).";
    if (job.failed) return { ...base, status: "failed", error: job.failed };
    if (elapsed >= generationMs) return { ...base, status: "succeeded", progress: 1 };
    if (elapsed < Math.min(300, generationMs / 4)) return { ...base, status: "queued", progress: 0 };
    return { ...base, status: "running", progress: Math.min(0.99, elapsed / generationMs) };
  }

  /** Apply finished jobs (also those that finished while the page was closed). Returns true if anything changed. */
  function settleJobs(): boolean {
    let changed = false;
    for (const job of Object.values(state.jobs)) {
      if (jobView(job).status !== "succeeded") continue;
      const topic = state.islands.find(item => item.id === job.islandId)?.topics.find(item => item.id === job.topicId);
      if (topic && topic.status !== "generated") {
        topic.status = "generated";
        changed = true;
      }
    }
    return changed;
  }

  function openIds(): string[] {
    state.openIds ??= publicCatalog().map(entry => entry.island.id);
    return state.openIds;
  }

  /** The group when the user owns it. Like the backend: 404 for a non-member, 403 for a member who is no owner.
   * `?mockOwnerCtl=unavailable` behaves like a backend without these routes. */
  function ownedIsland(groupId: string): MockIsland {
    if (new URLSearchParams(location.search).get("mockOwnerCtl") === "unavailable") throw new OwnerControlsUnavailable();
    const found = state.islands.find(item => item.id === groupId);
    if (!found) throw new Error("Study group not found.");
    if (found.ownerId !== state.me) throw new Error("Only the owner of this study group can do this.");
    return found;
  }

  function toGroup(item: MockIsland): StudyGroup {
    return { id: item.id, name: item.title, ownerId: item.ownerId, openJoin: openIds().includes(item.id) };
  }

  function profile(): MapProfile {
    const field = (value: unknown) => typeof value === "string" ? value : "";
    return {
      revision: state.profile.revision,
      displayName: field(state.profile.document.displayName),
      picture: field(state.profile.document.picture),
      document: { ...state.profile.document },
    };
  }

  if (settleJobs()) save();

  return {
    mode: "mock",
    async currentUserId() { return state.me; },

    async loadMap() {
      await wait();
      if (settleJobs()) save();
      return snapshot();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    async listMaterials(islandId) {
      await wait();
      island(islandId);
      return (state.materials[islandId] ?? []).map(item => ({ ...item }));
    },

    async uploadMaterial(islandId, file, onProgress, uploadOptions = {}) {
      island(islandId);
      const problem = fileError(file);
      if (problem) throw new Error(problem);
      onProgress?.({ label: "Preparing upload…" });
      await wait();
      for (let percent = 0; percent <= 100; percent += 10) {
        onProgress?.({ label: "Uploading to S3…", percent });
        await wait(80);
      }
      onProgress?.({ label: "Verifying file and adding it to the explorer…" });
      await wait(250);
      const material: MaterialSummary = {
        id: newId("material"), filename: file.name, kind: uploadOptions.kind ?? "lecture", status: "queued", canDelete: true,
      };
      (state.materials[islandId] ??= []).unshift(material);
      if (material.kind === "lecture") liftNextTopic(islandId);
      emit();
      return { ...material };
    },

    async requestGeneration(islandId, topicId) {
      await wait();
      if (generationFailure === "unavailable") {
        throw new NotImplementedInBackend("Topic generation", "POST /api/groups/{group_id}/topics/{topic_id}/generate");
      }
      const topic = island(islandId).topics.find(item => item.id === topicId);
      if (!topic) throw new Error("Topic not found.");
      if (!state.memberships.some(row => row.islandId === islandId && row.memberId === state.me)) {
        throw new Error("Study group not found.");
      }
      const pending = Object.values(state.jobs).find(job => job.islandId === islandId && job.topicId === topicId
        && ["queued", "running"].includes(jobView(job).status));
      if (pending) return jobView(pending);
      if (topic.status === "generated") throw new Error("This topic has already been generated.");
      const firstForTopic = !Object.values(state.jobs).some(job => job.islandId === islandId && job.topicId === topicId);
      const job: MockJob = { id: newId("job"), islandId, topicId, createdAt: Date.now() };
      if (generationFailure === "first" && firstForTopic) job.failAt = generationMs / 2;
      state.jobs[job.id] = job;
      save();
      setTimeout(() => { if (settleJobs()) emit(); }, generationMs + 20);
      return jobView(job);
    },

    async getGenerationJob(jobId) {
      await wait(30);
      const job = state.jobs[jobId];
      if (!job) throw new Error("Generation job not found.");
      if (settleJobs()) emit();
      return jobView(job);
    },

    async getTopicLesson(islandId, topicId) {
      await wait();
      const found = island(islandId);
      const topic = found.topics.find(item => item.id === topicId);
      // Like the backend: only a topic with a lesson (here: generated) has one.
      if (!topic || topic.status !== "generated") throw new Error("This topic has no lesson yet.");
      return { groupName: found.title, topic: { id: topic.id, name: topic.title, lesson: mockLesson(topic.title) } };
    },

    async markComplete(islandId, topicId) {
      await wait();
      if (!island(islandId).topics.some(item => item.id === topicId)) throw new Error("Topic not found.");
      const row = state.memberships.find(item => item.islandId === islandId && item.memberId === state.me);
      if (!row) throw new Error("Study group not found.");
      if (!row.completed.includes(topicId)) row.completed.push(topicId);
      // Like the backend's last_topic_id: the most recently completed topic.
      row.topicId = topicId;
      emit();
    },

    async setReadingProgress(islandId, topicId, percent) {
      const value = Math.min(100, Math.round(percent));
      if (!Number.isFinite(value) || value <= 0) return;
      if (readingUnavailable) return; // the older backend answers 404 and the client ignores it
      const row = state.memberships.find(item => item.islandId === islandId && item.memberId === state.me);
      if (!row || !island(islandId).topics.some(item => item.id === topicId)) return;
      const reading = row.reading ??= {};
      if (value <= (reading[topicId] ?? 0)) return; // monotonic, like the server
      reading[topicId] = value;
      emit();
    },

    async getProfile() {
      await wait();
      return profile();
    },

    async putProfile(next) {
      await wait();
      if (next.revision !== state.profile.revision) throw new Error("The document changed. Reload before saving.");
      state.profile = {
        revision: state.profile.revision + 1,
        document: { ...next.document, displayName: next.displayName.trim(), picture: next.picture },
      };
      emit();
      return profile();
    },

    async listGroups() {
      await wait();
      // `?mockGroups=flaky`: the first read of the group list made by the Settings page fails once, like a throttled
      // request (Settings must retry instead of showing "no groups").
      if (!listFlaked && new URLSearchParams(location.search).get("mockGroups") === "flaky" && document.querySelector(".shell-settings")) { listFlaked = true; throw new Error("The request failed."); }
      return state.islands.map(toGroup);
    },

    async createGroup(name) {
      await wait();
      const title = name.trim();
      if (!title || title.length > 120) throw new Error("Enter a group name of up to 120 characters.");
      // Like the backend: a new group starts without topics until the owner configures them.
      const created: MockIsland = { id: newId("group"), title, ownerId: state.me, topics: [] };
      state.islands.push(created);
      state.memberships.push({ islandId: created.id, memberId: state.me, topicId: null, completed: [] });
      emit();
      return toGroup(created);
    },

    async listPublicGroups(): Promise<PublicGroup[]> {
      await wait(350);
      if (new URLSearchParams(location.search).get("mockPublic") === "unavailable") throw new PublicGroupsUnavailable();
      if (new URLSearchParams(location.search).get("mockPublic") === "error") throw new Error("The request failed. Please try again.");
      if (new URLSearchParams(location.search).get("mockPublic") === "none") return [];
      const open = openIds();
      const listed = publicCatalog().filter(entry => open.includes(entry.island.id)).map(({ island: item, description, members }) => {
        const joined = state.islands.some(owned => owned.id === item.id);
        return { id: item.id, name: item.title, description, memberCount: members + (joined && item.id !== "mock-algorithms" ? 1 : 0), joined };
      });
      // Groups of the user that were opened but are not in the catalog.
      const own = state.islands.filter(item => open.includes(item.id) && !publicCatalog().some(entry => entry.island.id === item.id))
        .map(item => ({ id: item.id, name: item.title, description: null, memberCount: state.memberships.filter(row => row.islandId === item.id).length, joined: true }));
      return [...listed, ...own];
    },

    async joinPublicGroup(groupId) {
      await wait();
      const entry = publicCatalog().find(item => item.island.id === groupId);
      if (!entry) throw new Error("Study group not found.");
      if (!state.islands.some(owned => owned.id === groupId)) {
        state.islands.push(seed().islands.find(item => item.id === groupId) ?? entry.island);
        state.memberships.push({ islandId: groupId, memberId: state.me, topicId: null, completed: [] });
        // Members are only visible after joining: put two other people on the new island.
        const first = state.islands.find(item => item.id === groupId)?.topics[0]?.id ?? null;
        state.memberships.push({ islandId: groupId, memberId: "mock-user-lena", topicId: first, completed: first ? [first] : [] });
        state.memberships.push({ islandId: groupId, memberId: "mock-user-tom", topicId: null, completed: [] });
      }
      emit();
    },

    async leaveGroup(groupId) {
      await wait();
      const owned = state.islands.find(item => item.id === groupId);
      if (!owned) throw new Error("You are not a member of this study group.");
      if (owned.ownerId === state.me) throw new Error("Owners can't leave their study group.");
      state.islands = state.islands.filter(item => item.id !== groupId);
      state.memberships = state.memberships.filter(row => row.islandId !== groupId);
      emit();
    },

    async deleteGroup(groupId) {
      await wait();
      ownedIsland(groupId);
      state.islands = state.islands.filter(item => item.id !== groupId);
      state.memberships = state.memberships.filter(row => row.islandId !== groupId);
      delete state.materials[groupId];
      state.openIds = openIds().filter(id => id !== groupId);
      emit();
    },

    async setGroupOpen(groupId, open) {
      await wait();
      ownedIsland(groupId);
      state.openIds = [...openIds().filter(id => id !== groupId), ...(open ? [groupId] : [])];
      emit();
    },

    async listCommunityDashboards() {
      await wait();
      return MOCK_COMMUNITY.map(item => ({ ...item }));
    },

    async acceptInvite(token) {
      await wait();
      if (!token.trim()) throw new Error("Enter an invitation link or code.");
      const joined = state.invitable.shift();
      if (!joined) throw new Error("This invitation has expired or was already used.");
      state.islands.push(joined);
      state.memberships.push({ islandId: joined.id, memberId: state.me, topicId: null, completed: [] });
      emit();
      return toGroup(joined);
    },

    reset() {
      state = seed();
      emit();
    },
  };
}
