// Sample knowledge graph: topics with prerequisites + per-user mastery. Stand-in for the real API.
export type Topic = {
  id: string; title: string; course: string;
  prereqs: string[];
  mastery: number;   // 0..1
  levels: number;    // exercise levels on the tile
  levelsDone: number;
};
const t = (id: string, title: string, course: string, prereqs: string[], mastery: number, levels = 4): Topic =>
  ({ id, title, course, prereqs, mastery, levels, levelsDone: Math.round(mastery * levels) });

export const COURSES = [
  { id: "ml", title: "Machine Learning", hue: 150 },
  { id: "prob", title: "Probability", hue: 35 },
  { id: "la", title: "Linear Algebra", hue: 215 },
] as const;

export const TOPICS: Topic[] = [
  t("la-vec", "Vectors & spaces", "la", [], 1),
  t("la-mat", "Matrices", "la", ["la-vec"], 1),
  t("la-det", "Determinants", "la", ["la-mat"], 0.9),
  t("la-eig", "Eigenvalues", "la", ["la-mat", "la-det"], 0.7),
  t("la-svd", "SVD", "la", ["la-eig"], 0.35),
  t("la-proj", "Projections", "la", ["la-vec"], 0.8),
  t("la-ls", "Least squares", "la", ["la-proj", "la-mat"], 0.5),
  t("p-comb", "Counting", "prob", [], 1),
  t("p-axioms", "Axioms", "prob", ["p-comb"], 1),
  t("p-cond", "Conditional prob.", "prob", ["p-axioms"], 0.85),
  t("p-bayes", "Bayes' rule", "prob", ["p-cond"], 0.6),
  t("p-rv", "Random variables", "prob", ["p-axioms"], 0.75),
  t("p-dist", "Distributions", "prob", ["p-rv"], 0.5),
  t("p-exp", "Expectation", "prob", ["p-rv"], 0.55),
  t("p-clt", "Limit theorems", "prob", ["p-exp", "p-dist"], 0.15),
  t("p-mle", "Max. likelihood", "prob", ["p-dist", "p-bayes"], 0.1),
  t("ml-intro", "What is learning", "ml", [], 1),
  t("ml-linreg", "Linear regression", "ml", ["ml-intro", "la-ls"], 0.6),
  t("ml-logreg", "Logistic regression", "ml", ["ml-linreg", "p-mle"], 0.2),
  t("ml-bias", "Bias & variance", "ml", ["ml-linreg"], 0.4),
  t("ml-reg", "Regularisation", "ml", ["ml-bias"], 0.25),
  t("ml-nb", "Naive Bayes", "ml", ["p-bayes", "ml-intro"], 0.45),
  t("ml-knn", "k-NN", "ml", ["ml-intro"], 0.9),
  t("ml-tree", "Decision trees", "ml", ["ml-knn"], 0.3),
  t("ml-svm", "SVMs", "ml", ["ml-logreg", "la-proj"], 0),
  t("ml-nn", "Neural networks", "ml", ["ml-logreg"], 0),
  t("ml-bp", "Backprop", "ml", ["ml-nn", "la-mat"], 0),
  t("ml-pca", "PCA", "ml", ["la-svd", "p-exp"], 0),
  t("ml-km", "k-means", "ml", ["ml-knn"], 0.05),
  t("ml-em", "EM & mixtures", "ml", ["ml-km", "p-mle"], 0),
];

export type TileState = "mastered" | "learning" | "frontier" | "locked";
/** frontier = prerequisites met but not started; locked = some prereq below threshold. */
export function stateOf(topic: Topic, byId: Map<string, Topic>, threshold = 0.5): TileState {
  if (topic.mastery >= 0.85) return "mastered";
  if (topic.mastery > 0) return "learning";
  return topic.prereqs.every((p) => (byId.get(p)?.mastery ?? 0) >= threshold) ? "frontier" : "locked";
}
