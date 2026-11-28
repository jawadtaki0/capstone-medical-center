import precomputed from "./public-assistant-intent-vectors.json" with { type: "json" };
import { publicIntentBank } from "./public-assistant-intent-bank.js";

const examples = Object.entries(publicIntentBank).flatMap(
  ([intent, questions]) => questions.map(() => intent),
);
const cosine = (left, right) =>
  left.reduce((score, component, index) => score + component * right[index], 0);

export function rankPublicIntentVector(vector) {
  const scored = new Map(
    Object.keys(publicIntentBank).map((intent) => [intent, []]),
  );
  for (const [index, intent] of examples.entries())
    scored.get(intent).push(cosine(vector, precomputed.vectors[index]));
  return [...scored]
    .map(([intent, scores]) => ({
      intent,
      score:
        scores
          .sort((a, b) => b - a)
          .slice(0, 3)
          .reduce((sum, score) => sum + score, 0) / 3,
    }))
    .sort((a, b) => b.score - a.score);
}
