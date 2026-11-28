import type { Item, Lesson } from "../types";

/* Original dummy lessons. Math is written as $tex$ inside String.raw templates so backslashes stay literal. */
const r = String.raw;

const mcq = (id: string, title: string, q: string, options: string[], correct: number, hints: string[], sol: string, wrong: Array<{ index: number; msg: string }> = [], lvl = 1, uses: string[] = []): Item =>
  ({ id, type: "mcq", lvl, title, uses, q: { type: "mcq", q, options, correct, hints, sol, wrong } });
const num = (id: string, title: string, q: string, answer: number, hints: string[], sol: string, rel = 0.01, lvl = 2, uses: string[] = []): Item =>
  ({ id, type: "num", lvl, title, uses, q: { type: "num", q, answer, rel, tol: 1e-6, hints, sol } });

const glossary = {
  n: { kind: "var" as const, text: r`the input size, e.g. the number of items in a list`, concept: "cost" },
  T: { kind: "var" as const, text: r`running time counted in basic operations, as a function of $n$`, concept: "cost" },
  O: { kind: "term" as const, text: r`an upper bound on growth, ignoring constant factors`, concept: "cost" },
};
const concepts = { cost: { title: "Cost of an algorithm", hue: 1 }, search: { title: "Searching", hue: 2 }, sort: { title: "Sorting", hue: 3 } };
const slide = (name: string, page: number, label: string) => ({ img: `/prototype/slides/${name}.svg`, page, label, kind: "slide" });

const growth: Lesson = {
  schema: "lesson/1", id: "growth", title: "Counting steps: growth rates",
  goal: { label: "Algorithms · counting steps", coreMinutes: 13, optionalMinutes: 4 }, glossary, concepts,
  chapters: [
    {
      id: "ops", n: 1, h: "What we count", plannedMin: 6, topics: ["Basic operations", "Leading terms"], keyFormulas: [r`T(n)=n\cdot n=n^2`],
      blocks: [
        {
          kind: "lesson", id: "ops.b1", title: "Count operations, not seconds",
          html: r`<p>A stopwatch measures a machine as much as an algorithm. Instead we count <b>basic operations</b> as a function of the input size $n$ and call it $T(n)$.</p>
<ol class='steps'><li><b>Pick the dominating operation</b>, for example comparisons.</li><li><b>Count how often it runs</b> for an input of size $n$.</li><li><b>Keep the leading term.</b> Constants and lower-order terms stop mattering as $n$ grows.</li></ol>
<div class='example'><b>Worked example</b><div>A loop over $n$ items with an inner loop over all $n$ items runs $T(n)=n\cdot n=n^2$ comparisons.</div></div>
<aside class='trap'><p><b>Trap.</b> $T(n)=3n^2+10n$ is still quadratic: for $n=1000$ the $10n$ term is only 0.3% of the total.</p></aside>`,
          gist: "Count basic operations as a function of $n$ and keep the leading term.", why: "Every later comparison of algorithms rests on this counting model.",
          source: slide("growth-1", 1, "Sample slides · Counting steps · p.1"), uses: [], skippable: false, lvl: 1,
        },
        {
          kind: "qset", id: "ops.q1", title: "Check · counting", minutes: 4,
          items: [
            mcq("ops.c1", "Pick T(n)", r`A function runs one loop of $n$ iterations and each iteration does 4 comparisons. Which is $T(n)$ (in comparisons)?`, ["$n+4$", "$4n$", "$n^4$", "$4^n$"], 1,
              ["How many comparisons per iteration, and how many iterations?", "Multiply the two.", "$4$ comparisons $\\times$ $n$ iterations."], r`$T(n)=4\cdot n=4n$.`, [{ index: 0, msg: "That adds the two numbers; the loop body repeats, so the counts multiply." }], 1, ["ops.b1"]),
            num("ops.c2", "Evaluate T(n)", r`For $T(n)=3n^2+10n$, how many operations does an input of size $n=100$ take?`, 31000,
              ["Substitute $n=100$.", "$3\\cdot100^2=30000$.", "Add $10\\cdot100=1000$."], r`$3\cdot10^4+10\cdot100=30000+1000=31000$.`, 0.01, 2, ["ops.b1"]),
          ],
        },
      ],
    },
    {
      id: "rates", n: 2, h: "Comparing growth rates", plannedMin: 7, topics: ["Common growth rates", "Doubling the input"], keyFormulas: [r`n\log_2 n`],
      blocks: [
        {
          kind: "lesson", id: "rates.b1", title: "Growth rates side by side",
          html: r`<p>Four growth rates cover most of what you meet. The table shows how fast each one runs away.</p>
<table><tr><th>$n$</th><th>$\log_2 n$</th><th>$n\log_2 n$</th><th>$n^2$</th><th>$2^n$</th></tr>
<tr><td>10</td><td>3.3</td><td>33</td><td>100</td><td>1 024</td></tr>
<tr><td>100</td><td>6.6</td><td>664</td><td>10 000</td><td>$1.3\cdot10^{30}$</td></tr>
<tr><td>1000</td><td>10.0</td><td>9 966</td><td>1 000 000</td><td>$10^{301}$</td></tr></table>
<p>Doubling the input multiplies a quadratic cost by 4, but adds only a constant to a logarithmic one.</p>
<details class='deeper'><summary>Why $\log_2$?</summary><p>The base only changes a constant factor: $\log_2 n=\log_{10} n/\log_{10}2$. In growth-rate talk, all logarithm bases are equivalent.</p></details>`,
          gist: "Logarithmic and $n\\log n$ costs stay manageable; quadratic hurts; exponential is hopeless.", why: "Choosing the right growth rate matters more than tuning constants.",
          source: slide("growth-2", 2, "Sample slides · Counting steps · p.2"), uses: ["ops.b1"], skippable: false, lvl: 2,
        },
        {
          kind: "qset", id: "rates.q1", title: "Check · growth", minutes: 4,
          items: [
            { id: "rates.c1", type: "table", lvl: 2, title: "Fill in the costs", uses: ["rates.b1"], q: { type: "table", q: r`Fill in the exact values for $n=1024$.`, cols: ["Quantity", "Value"], rows: [[r`$\log_2 1024$`, { a: 10 }], [r`$n\log_2 n$`, { a: 10240 }], [r`$n^2$`, { a: 1048576 }]], rel: 0.01, hints: [r`$1024=2^{10}$.`, r`$n\log_2 n=1024\cdot10$.`, r`$1024^2=2^{20}$.`], sol: r`$\log_2 1024=10$, so $n\log_2 n=10240$ and $n^2=1\,048\,576$.` } },
            { id: "rates.c2", type: "predict", lvl: 2, title: "Double the input", uses: ["rates.b1"], q: { type: "predict", q: r`A quadratic algorithm takes 1 second for $n=1000$. About how long will $n=2000$ take?`, options: ["2 seconds", "4 seconds", "1 second plus 1000 steps", "about the same"], correct: 1, reveal: r`Doubling $n$ in $n^2$ gives $(2n)^2=4n^2$, so four times as long.` } },
          ],
        },
      ],
    },
    {
      id: "amort", n: 3, h: "Optional: amortised cost", plannedMin: 4, optional: true, topics: ["Dynamic arrays"],
      blocks: [
        {
          kind: "lesson", id: "amort.b1", title: "Appending to a growing array", skippable: true,
          html: r`<p>A dynamic array doubles its capacity when full and copies everything over. One append can cost $n$ copies, yet appending $n$ items copies fewer than $2n$ elements in total: $1+2+4+\dots+n/2<n$, plus $n$ writes.</p><p>So the <b>average</b> cost per append is constant. We say append is $O(1)$ <i>amortised</i>.</p>`,
          gist: "Rare expensive steps can still average out to a cheap step.", why: null, source: null, uses: ["ops.b1"], lvl: 3,
        },
        {
          kind: "qset", id: "amort.q1", title: "Explain it", minutes: 2,
          items: [{ id: "amort.c1", type: "reveal", lvl: 3, title: "Why constant on average?", uses: ["amort.b1"], q: { type: "blurt", q: "A single append can cost $n$ copies. In one or two lines: why is append still $O(1)$ amortised?", mode: "exam", rubric: ["The expensive copy is rare: after copying at size $k$, the next $k$ appends are cheap", "Total over $n$ appends stays below $2n$, so the average per append is constant"], model: r`Copies happen only at sizes $1,2,4,\dots$, so they sum to less than $2n$ over $n$ appends: constant per append on average.` } }],
        },
      ],
    },
  ],
};

const binarySearch: Lesson = {
  schema: "lesson/1", id: "binary-search", title: "Binary search",
  goal: { label: "Algorithms · binary search", coreMinutes: 12, optionalMinutes: 0 }, glossary, concepts,
  chapters: [
    {
      id: "halve", n: 1, h: "Halving the search space", plannedMin: 6, topics: ["Precondition", "Number of comparisons"], keyFormulas: [r`\lfloor\log_2 n\rfloor+1`],
      blocks: [
        {
          kind: "lesson", id: "halve.b1", title: "Look in the middle",
          html: r`<p>On a <b>sorted</b> array we can discard half of the remaining candidates with one comparison.</p>
<ol class='steps'><li>Compare the target with the middle element.</li><li>If equal, done. If the target is smaller, keep the left half, otherwise the right half.</li><li>Repeat on the remaining half until it is empty.</li></ol>
<p>After $k$ comparisons at most $n/2^k$ candidates remain, so the search needs at most $\lfloor\log_2 n\rfloor+1$ comparisons. For $n=1000$ that is 10.</p>
<aside class='trap'><p><b>Trap.</b> Binary search on an unsorted array is not just slow, it is <i>wrong</i>: discarding half is only justified by the ordering.</p></aside>`,
          gist: "One comparison halves the candidates, so the cost grows like $\\log_2 n$.", why: "The standard example of a logarithmic algorithm.",
          source: slide("binary-search-1", 1, "Sample slides · Binary search · p.1"), uses: [], lvl: 1,
        },
        {
          kind: "qset", id: "halve.q1", title: "Check · halving", minutes: 4,
          items: [
            mcq("halve.c1", "Precondition", "What must hold for binary search to be correct?", ["The array has no duplicates", "The array is sorted", "The array has a power-of-two length", "The target is in the array"], 1,
              ["Why is it allowed to throw away half?", "Think about what the middle element tells you.", "The order of the elements."], "Discarding half is only justified when the array is sorted.", [{ index: 3, msg: "Binary search can report that the target is absent, so that is not required." }], 1, ["halve.b1"]),
            num("halve.c2", "Worst case comparisons", r`What is the maximum number of comparisons binary search needs on $n=1\,000\,000$ sorted items?`, 20,
              [r`Use $\lfloor\log_2 n\rfloor+1$.`, r`$2^{19}=524288$ and $2^{20}=1048576$.`, r`$\lfloor\log_2 10^6\rfloor=19$.`], r`$\lfloor\log_2 10^6\rfloor+1=19+1=20$.`, 0, 2, ["halve.b1"]),
          ],
        },
      ],
    },
    {
      id: "bounds", n: 2, h: "Getting the boundaries right", plannedMin: 6, topics: ["Loop invariant", "Off-by-one"], keyFormulas: [],
      blocks: [
        {
          kind: "lesson", id: "bounds.b1", title: "Where the bugs hide",
          html: r`<p>Most bugs in binary search are off-by-one errors. Keep the invariant <i>the target, if present, lies in $[lo, hi]$</i> and the loop is easy to get right.</p>
<pre><code>lo, hi = 0, len(a) - 1
while lo &lt;= hi:
    mid = (lo + hi) // 2
    if a[mid] == x: return mid
    if a[mid] &lt; x: lo = mid + 1
    else:          hi = mid - 1
return -1</code></pre>
<p>Both updates exclude <code>mid</code>, which was just checked. That guarantees the range shrinks every round.</p>`,
          gist: "Keep the invariant and always exclude the element you just checked.", why: "Interview favourite, and a good model for reasoning about loops.",
          source: slide("binary-search-2", 2, "Sample slides · Binary search · p.2"), uses: ["halve.b1"], lvl: 2,
        },
        {
          kind: "qset", id: "bounds.q1", title: "Check · boundaries", minutes: 4,
          items: [
            { id: "bounds.c1", type: "predict", lvl: 2, title: "Trace the search", uses: ["bounds.b1"], q: { type: "predict", q: r`For <code>a = [2, 4, 7, 9, 12]</code> and <code>x = 9</code>, which index does the code above return?`, options: ["0", "2", "3", "4"], correct: 2, reveal: r`<code>mid=2</code>, $7<9$ so <code>lo=3</code>. Then <code>mid=(3+4)//2=3</code> and <code>a[3]==9</code>: it returns 3.` } },
            { id: "bounds.c2", type: "own", lvl: 3, title: "Your own question", uses: ["bounds.b1"], q: { type: "own", n: 1, q: r`Write one question a classmate could use to test the <code>lo = mid + 1</code> update, with its answer.` } },
          ],
        },
      ],
    },
  ],
};

const sorting: Lesson = {
  schema: "lesson/1", id: "sorting", title: "Sorting and its cost",
  goal: { label: "Algorithms · sorting", coreMinutes: 10, optionalMinutes: 0 }, glossary, concepts,
  chapters: [
    {
      id: "two", n: 1, h: "Insertion sort and merge sort", plannedMin: 10, topics: ["Quadratic vs $n\\log n$"], keyFormulas: [r`n\log_2 n`],
      blocks: [
        {
          kind: "lesson", id: "two.b1", title: "Two ways to sort",
          html: r`<p><b>Insertion sort</b> grows a sorted prefix: take the next element and shift larger ones right until it fits. In the worst case that is $1+2+\dots+(n-1)=n(n-1)/2$ shifts, so $T(n)\approx n^2/2$.</p>
<p><b>Merge sort</b> splits the array in half, sorts both halves, and merges them in linear time. The recursion is $\log_2 n$ levels deep and each level does about $n$ work, so $T(n)\approx n\log_2 n$.</p>
<div class='example'><b>Worked example</b><div>For $n=1024$: insertion sort needs up to $523\,776$ shifts, merge sort about $10\,240$ steps, roughly 50 times fewer.</div></div>`,
          gist: "Insertion sort is quadratic, merge sort is $n\\log n$.", why: "Shows how an algorithmic idea changes the growth rate, not just the constants.",
          source: slide("sorting-1", 1, "Sample slides · Sorting · p.1"), uses: [], lvl: 2,
        },
        {
          kind: "qset", id: "two.q1", title: "Check · sorting costs", minutes: 5,
          items: [
            mcq("two.c1", "Pick the growth", "Which statement about the worst case is correct?", ["Insertion sort is $O(n\\log n)$", "Merge sort is $O(n^2)$", "Insertion sort is $O(n^2)$ and merge sort is $O(n\\log n)$", "Both are $O(n)$"], 2,
              ["Which one repeats a linear shift for every element?", "Which one halves the problem?", "Quadratic for insertion, $n\\log n$ for merge."], r`Insertion sort shifts up to $n$ elements for each of $n$ elements ($O(n^2)$); merge sort has $\log_2 n$ levels of linear work ($O(n\log n)$).`, [], 2, ["two.b1"]),
            num("two.c2", "Insertion sort shifts", r`How many shifts does insertion sort need in the worst case for $n=100$? Use $n(n-1)/2$.`, 4950, [r`Substitute $n=100$.`, r`$100\cdot99=9900$.`, "Divide by 2."], r`$100\cdot99/2=4950$.`, 0.01, 2, ["two.b1"]),
            { id: "two.c3", type: "table", lvl: 2, title: "Compare for n = 1024", uses: ["two.b1"], q: { type: "table", q: "Fill in the approximate step counts for $n=1024$.", cols: ["Algorithm", "Steps"], rows: [["insertion sort, worst case", { a: 523776 }], [r`merge sort, $n\log_2 n$`, { a: 10240 }]], rel: 0.01, hints: [r`Use $n(n-1)/2$ for insertion sort.`, r`$\log_2 1024=10$.`, r`$1024\cdot1023/2=523776$.`], sol: r`Insertion: $1024\cdot1023/2=523\,776$. Merge: $1024\cdot10=10\,240$.` } },
          ],
        },
      ],
    },
  ],
};

const drillComplexity: Lesson = {
  schema: "lesson/1", id: "drill-complexity", title: "Drill: complexity",
  goal: { label: "Algorithms · complexity drill", coreMinutes: 6, optionalMinutes: 0 }, glossary, concepts,
  chapters: [{
    id: "mix", n: 1, h: "Mixed questions", plannedMin: 6, topics: [], keyFormulas: [],
    blocks: [{
      kind: "qset", id: "mix.q1", title: "Mixed drill", minutes: 6,
      items: [
        mcq("mix.c1", "Nested loops", "Two nested loops each run $n$ times. What is the growth rate of the loop body count?", ["$n$", "$2n$", "$n^2$", "$2^n$"], 2, ["Multiply the iteration counts.", "$n$ times $n$.", "Quadratic."], "The body runs $n\\cdot n=n^2$ times.", [], 1),
        num("mix.c2", "Evaluate", r`$T(n)=n\log_2 n$. What is $T(256)$?`, 2048, [r`$\log_2 256=8$.`, r`$256=2^8$.`, "Multiply 256 by 8."], r`$256\cdot8=2048$.`, 0.01, 2),
        mcq("mix.c3", "Leading term", "Which function grows fastest?", ["$100n$", "$n\\log_2 n$", "$n^2/100$", "$50\\log_2 n$"], 2, ["Think about very large $n$.", "Constants do not change the growth rate.", "Quadratic beats the rest."], "For large $n$ the quadratic term dominates regardless of the constant factor.", [], 2),
        { id: "mix.c4", type: "reveal", lvl: 3, title: "Constants vs growth", uses: [], q: { type: "blurt", q: "An $O(n^2)$ algorithm beats an $O(n\\log n)$ one for small $n$. Give one reason this can happen.", mode: "exam", rubric: ["Constant factors and lower-order terms dominate for small $n$", "Growth rates only describe behaviour as $n$ becomes large"], model: "Big-O hides constant factors: a simple quadratic loop can have a much smaller constant than a more elaborate $n\\log n$ method, so it wins until $n$ is large enough." } },
      ],
    }],
  }],
};

const drillSearchSort: Lesson = {
  schema: "lesson/1", id: "drill-search-sort", title: "Drill: search and sort",
  goal: { label: "Algorithms · search and sort drill", coreMinutes: 8, optionalMinutes: 0 }, glossary, concepts,
  chapters: [{
    id: "mix", n: 1, h: "Mixed questions", plannedMin: 8, topics: [], keyFormulas: [],
    blocks: [{
      kind: "qset", id: "mix2.q1", title: "Mixed drill", minutes: 8,
      items: [
        num("mix2.c1", "Comparisons", r`Maximum comparisons of binary search on $n=1023$ sorted items? Use $\lfloor\log_2 n\rfloor+1$.`, 10, [r`$2^{10}=1024$.`, r`$\lfloor\log_2 1023\rfloor=9$.`, "Add one."], r`$\lfloor\log_2 1023\rfloor+1=9+1=10$.`, 0, 2),
        mcq("mix2.c2", "Which sort", "You must sort 10 million records and the input may be adversarial. Which is the safer choice?", ["Insertion sort", "Merge sort", "Either, they cost the same", "Neither works at this size"], 1, ["Compare the worst-case growth rates.", "$n^2$ versus $n\\log n$ at $n=10^7$.", "Merge sort."], "Insertion sort's worst case is quadratic ($10^{14}$ steps); merge sort stays near $n\\log n\\approx2.3\\cdot10^8$.", [], 2),
        { id: "mix2.c3", type: "predict", lvl: 2, title: "Spot the bug", uses: [], q: { type: "predict", q: "A binary search uses <code>lo = mid</code> instead of <code>lo = mid + 1</code> when <code>a[mid] &lt; x</code>. What can go wrong?", options: ["It returns the wrong index", "It can loop forever", "It becomes linear but stays correct", "Nothing"], correct: 1, reveal: "When <code>lo</code> and <code>hi</code> are adjacent, <code>mid</code> equals <code>lo</code>, so <code>lo = mid</code> does not shrink the range: an infinite loop." } },
      ],
    }],
  }],
};

export const lessons: Record<string, Lesson> = {
  growth,
  "binary-search": binarySearch,
  sorting,
  "drill-complexity": drillComplexity,
  "drill-search-sort": drillSearchSort,
};
