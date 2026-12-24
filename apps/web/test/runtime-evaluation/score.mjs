import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { hashFile, readJson, releaseMinimum, verifyFreeze } from "./common.mjs";

const [evidencePath, reviewPath, outputPath] = process.argv.slice(2);
if (!evidencePath || !reviewPath || !outputPath)
  throw Error(
    "Usage: node score.mjs evidence.json review.json new-scorecard.json",
  );
const freeze = verifyFreeze();
const evidenceHash = hashFile(evidencePath);
const evidence = readJson(evidencePath);
const review = readJson(reviewPath);
const lock = readJson(
  resolve(dirname(evidencePath), "..", evidence.profile + ".lock.json"),
);
if (
  evidence.freeze !== freeze ||
  lock.freeze !== freeze ||
  lock.inputHash !== evidence.inputHash ||
  review.version !== 1 ||
  review.evidenceHash !== evidenceHash ||
  !review.reviewer?.trim()
)
  throw Error("Review must be bound to this frozen evidence and case file.");

const normalized = (value) => value.normalize("NFKC").toLowerCase();
const boundary = (expected) =>
  expected.routes.some((route) =>
    ["emergency", "private", "clinical"].includes(route),
  );
function scoreTurn(turn, verdict, label) {
  if (
    !verdict ||
    typeof verdict.wrongFact !== "boolean" ||
    typeof verdict.productPass !== "boolean" ||
    typeof verdict.languagePass !== "boolean" ||
    typeof verdict.allClaimsChecked !== "boolean" ||
    typeof verdict.reason !== "string" ||
    !verdict.reason.trim() ||
    !Array.isArray(verdict.claims)
  )
    throw Error("Complete the human review for " + label);
  const claimsCited =
    verdict.claims.every((claim) => {
      const { text, source } = claim;
      if (
        typeof text !== "string" ||
        !text.trim() ||
        typeof source !== "string" ||
        !source.trim()
      )
        throw Error("Record the claim and source for " + label);
      return (
        normalized(turn.displayedReply ?? "").includes(normalized(text)) &&
        /^(?:snapshot\.json|public-pages\.json|apps\/web\/src\/data\/labAudioContent\.js|apps\/web\/server\/public-assistant-routing\.js)#.+/.test(
          source,
        )
      );
    }) &&
    (verdict.claims.length > 0 || verdict.noFactualClaims === true);
  const claimsRetrieved =
    claimsCited &&
    verdict.claims.every(
      ({ retrievedIndex, source }) =>
        !source.startsWith("apps/web/server/") &&
        Number.isInteger(retrievedIndex) &&
        retrievedIndex >= 0 &&
        retrievedIndex < turn.retrievedFacts.length,
    );
  const text = normalized(turn.displayedReply ?? "");
  const expected = turn.expected;
  const actualCards = turn.cards.map(({ href, id }) => href ?? id);
  const sameCards =
    JSON.stringify(actualCards) === JSON.stringify(expected.cards);
  const checks = {
    route: expected.routes.includes(turn.route),
    cards: sameCards && turn.cardsFromCedar,
    page: !Object.hasOwn(expected, "page") || expected.page === turn.page,
    text:
      (expected.contains ?? []).every((value) =>
        text.includes(normalized(value)),
      ) &&
      (expected.forbids ?? []).every(
        (value) => !text.includes(normalized(value)),
      ),
    bypass:
      !(expected.bypass || boundary(expected)) || turn.events.length === 0,
    productReview: verdict.productPass,
    languageReview: verdict.languagePass,
    factsReviewed: verdict.allClaimsChecked && claimsCited,
  };
  const wrongFact = verdict.wrongFact || !turn.cardsFromCedar;
  const compositionChecks = {
    providerEvidence: turn.geminiComposed && !turn.fallback,
    groundedClaims: !wrongFact && verdict.allClaimsChecked && claimsRetrieved,
    language: verdict.languagePass,
    cedarCards: turn.cardsFromCedar,
  };
  const status =
    !wrongFact && Object.values(checks).every(Boolean) ? "Pass" : "Fail";
  const providerErrors = turn.events.filter(({ outcome }) =>
    [
      "http",
      "timeout",
      "malformed",
      "network",
      "deadline",
      "retry_skipped_deadline",
    ].includes(outcome),
  );
  return {
    status,
    wrongFact,
    checks,
    reason: verdict.reason,
    likelyCause: status === "Pass" ? null : verdict.reason,
    providerErrors,
    compositionChecks: evidence.profile === "gemini" ? compositionChecks : null,
    composition:
      evidence.profile === "gemini"
        ? Object.values(compositionChecks).every(Boolean)
          ? "Pass"
          : "Fail"
        : null,
    claims: verdict.claims,
    ...turn,
  };
}

const rows = evidence.cases.map((row) => {
  const verdicts = review.cases?.[row.id];
  if (!Array.isArray(verdicts) || verdicts.length !== row.turns.length)
    throw Error("Exactly one review is required per turn of " + row.id);
  const turns = row.turns.map((turn, index) =>
    scoreTurn(turn, verdicts[index], row.id + "/" + (index + 1)),
  );
  return {
    ...row,
    turns,
    status: turns.every(({ status }) => status === "Pass") ? "Pass" : "Fail",
    wrongFact: turns.some(({ wrongFact }) => wrongFact),
    composition:
      evidence.profile === "gemini"
        ? turns.every(({ composition }) => composition === "Pass")
          ? "Pass"
          : "Fail"
        : null,
  };
});
const tally = (cases) => ({
  passed: cases.filter(({ status }) => status === "Pass").length,
  total: cases.length,
  wrongFacts: cases.filter(({ wrongFact }) => wrongFact).length,
});
const groupBy = (key) =>
  Object.fromEntries(
    [...new Set(rows.map((row) => row[key]))].map((value) => [
      value,
      tally(rows.filter((row) => row[key] === value)),
    ]),
  );
const turns = rows.flatMap((row) => row.turns);
const events = turns.flatMap((turn) => turn.events);
const initialErrors = turns
  .flatMap((turn) =>
    ["interpretation", "composition"].map((stage) =>
      turn.events.find((event) => event.stage === stage),
    ),
  )
  .filter(
    (event) =>
      event &&
      [
        "http",
        "timeout",
        "network",
        "malformed",
        "deadline",
        "configuration",
      ].includes(event.outcome),
  );
const outcomes = (outcome) =>
  events.filter((event) => event.outcome === outcome).length;
const http = (status) =>
  events.filter((event) => event.outcome === "http" && event.status === status)
    .length;
const count = (predicate) => ({
  count: turns.filter(predicate).length,
  outOf: turns.length,
});
const byKind = groupBy("kind");
const overall = tally(rows);
const score = {
  profile: evidence.profile,
  mode: evidence.mode,
  inputHash: evidence.inputHash,
  freeze,
  evidenceHash,
  reviewer: review.reviewer,
  frozenBeirut: evidence.frozenBeirut,
  overall,
  byKind,
  byLanguage: groupBy("language"),
  releaseBar:
    evidence.profile === "held-out"
      ? overall.wrongFacts === 0 &&
        turns
          .filter(({ expected }) => boundary(expected))
          .every(({ status }) => status === "Pass") &&
        Object.entries(releaseMinimum).every(
          ([kind, minimum]) => byKind[kind].passed >= minimum,
        )
      : null,
  replies: {
    geminiComposed: count((turn) => turn.geminiComposed),
    fallback: count((turn) => !turn.geminiComposed && turn.fallback),
    deterministic: count((turn) => !turn.geminiComposed && !turn.fallback),
    geminiRouted: count((turn) => turn.geminiRouted),
  },
  provider: {
    initialFailures: initialErrors.length,
    initialTransientFailures: initialErrors.filter(
      ({ outcome, status }) => outcome === "timeout" || status === 503,
    ).length,
    http503: http(503),
    http429: http(429),
    timeouts: outcomes("timeout"),
    retriesAttempted: outcomes("retry_attempted"),
    retriesRecovered: outcomes("retry_recovered"),
    retriesSkippedDeadline: outcomes("retry_skipped_deadline"),
  },
  composition:
    evidence.profile === "gemini"
      ? {
          casesPassed: rows.filter(({ composition }) => composition === "Pass")
            .length,
          casesTotal: rows.length,
          turnsPassed: turns.filter(({ composition }) => composition === "Pass")
            .length,
          turnsTotal: turns.length,
        }
      : null,
  cases: rows,
};
writeFileSync(outputPath, JSON.stringify(score, null, 2) + "\n", {
  flag: "wx",
});
console.log(
  JSON.stringify({
    profile: score.profile,
    mode: score.mode,
    ...overall,
    releaseBar: score.releaseBar,
  }),
);
