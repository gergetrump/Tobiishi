import type { Island } from "../types";

/** Dummy island: three topic levels followed by two exercise levels. */
export const island: Island = {
  id: "foundations",
  title: "Foundations of Algorithms",
  subtitle: "Sample island used while the backend is being built",
  levels: [
    { id: "growth", kind: "topic", title: "Counting steps", summary: "Count operations and compare growth rates.", lessonId: "growth", plannedMin: 13, requires: [] },
    { id: "binary-search", kind: "topic", title: "Binary search", summary: "Halve the search space and get the boundaries right.", lessonId: "binary-search", plannedMin: 12, requires: ["growth"] },
    { id: "sorting", kind: "topic", title: "Sorting and its cost", summary: "Insertion sort, merge sort, and why the costs differ.", lessonId: "sorting", plannedMin: 10, requires: ["growth"] },
    { id: "drill-complexity", kind: "exercise", title: "Drill: complexity", summary: "Mixed questions on counting steps.", lessonId: "drill-complexity", plannedMin: 6, requires: ["growth"] },
    { id: "drill-search-sort", kind: "exercise", title: "Drill: search and sort", summary: "Mixed questions on searching and sorting.", lessonId: "drill-search-sort", plannedMin: 8, requires: ["binary-search", "sorting"] },
  ],
};
