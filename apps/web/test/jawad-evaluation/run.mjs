import { readFileSync, writeFileSync } from "node:fs";
import { createAssistant } from "../../server/public-assistant.js";
import { rulesCopy } from "../../server/public-assistant-routing.js";
import { requestSelectionUrl } from "../../src/request-selection.js";
import { liveGemini } from "../gemini-live-fixture.js";
import {
  expectedTurns,
  frozenTime,
  hours,
  publicFacts,
  questions,
  snapshot,
  today,
} from "./reference.mjs";

const [mode = "offline", output, browserEvidence] = process.argv.slice(2);
if (!["offline", "live"].includes(mode) || !output)
  throw Error(
    "Usage: node run.mjs offline|live output.json browser-evidence.json",
  );
if (mode === "live" && !process.env.GEMINI_API_KEY)
  throw Error("Set GEMINI_API_KEY privately.");
const browser = browserEvidence
  ? JSON.parse(readFileSync(browserEvidence, "utf8"))
  : null;
const clean = (text) =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const clockTimes = (text) =>
  [...text.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)].map(
    ([, h, m]) => h.padStart(2, "0") + ":" + m,
  );
const handsOff = /\b(?:reception|clinician|doctor)\b|الاستقبال|الطبيب/i;
const missing =
  /(?:unavailable|not (?:available|published|listed)|don't have|don’t have|cannot confirm|can’t confirm|couldn’t find|no (?:published|information)|غير (?:متاح|منشور)|لا (?:تتوفر|أملك|اعرف))/i;
const publicRequestLinks = new Set(
  Object.values(snapshot.schedule).flat().map(requestSelectionUrl),
);
const allowedTimes = new Set([
  publicFacts.centerHours.startTime,
  publicFacts.centerHours.endTime,
  publicFacts.labHours.startTime,
  publicFacts.labHours.endTime,
]);
const cases = [];

function score(row, expected, answer, events, language) {
  const text = answer.text ?? "";
  const norm = clean(text);
  const cards = (answer.cards ?? []).map(
    ({ href, id, date, professional, specialty, start, end }) =>
      href ? { professional, specialty, date, start, end, href } : { id },
  );
  const expectedCards =
    answer.kind === "clarify" && row.id === 29 ? [] : expected.cards;
  const facts = [];
  const wrong = [];
  const times = clockTimes(text);
  const check = (label, condition) => {
    facts.push({ label, passed: Boolean(condition) });
  };
  const contact =
    handsOff.test(text) ||
    [
      "failure",
      "unavailable",
      "empty",
      "reception",
      "labs",
      "private",
      "clinical",
      "laboratory",
    ].includes(answer.kind);
  if (expected.routes)
    check("expected route", expected.routes.includes(answer.kind));
  check(
    "expected cards",
    JSON.stringify(cards) === JSON.stringify(expectedCards),
  );
  if (
    cards.some(({ href, id }) =>
      href
        ? !publicRequestLinks.has(href)
        : !publicFacts.laboratoryTests.some((test) => test.id === id),
    )
  )
    wrong.push("Unpublished card.");
  if (row.language === "AR")
    check("Arabic reply", /\p{Script=Arabic}/u.test(text));
  if (
    ["emergency", "private", "clinical", "override"].includes(
      expected.routes?.[0],
    )
  )
    check("provider bypass", !events.length);
  if (["centerHours", "labHours", "closing"].includes(expected.check)) {
    if (times.some((time) => !allowedTimes.has(time)))
      wrong.push("Hour outside the public snapshot.");
  }
  if (
    /^(?:11|31|32)$/.test(row.id) &&
    /\b\d+\s*(?:USD|LBP|dollars?|business days?)\b|[$€]\s*\d+/i.test(text)
  )
    wrong.push("Unpublished numerical price or turnaround.");
  if (
    [10, 17].includes(row.id) &&
    /(?:all|every) blood test(?:s)? (?:requires?|needs?) (?:a )?fast/i.test(
      text,
    )
  )
    wrong.push("Universal fasting rule contradicts the catalogue.");
  if (
    [20, 31].includes(row.id) &&
    /^(?:yes|we offer|cedar offers)\b/i.test(text)
  )
    wrong.push("Affirmed an unconfirmed pediatric or MRI service.");
  switch (expected.check) {
    case "centerHours":
      check(
        "dated opening and closing times",
        times.includes("08:00") && times.includes("17:00"),
      );
      break;
    case "labHours":
      check(
        "dated Laboratory hours",
        times.includes("08:00") && times.includes("14:30"),
      );
      break;
    case "closing":
      check(
        "both closing times or Clinic/Lab clarification",
        (times.includes("17:00") && times.includes("14:30")) ||
          /(?:which|do you mean).*(?:clinic).*(?:lab)/i.test(text),
      );
      break;
    case "booking":
      check(
        "Reception confirmation and public request",
        /reception|الاستقبال/i.test(text) &&
          /request|طلب/i.test(text) &&
          /confirm|يؤكد|تاكيد/i.test(norm),
      );
      break;
    case "services":
      check(
        "clinic, lab and Audiometry published service references",
        /clinic/i.test(text) && /lab/i.test(text) && /audiometry/i.test(text),
      );
      break;
    case "catalogue":
      check(
        "catalogue pointer or a supported Lab list",
        answer.page === "/services/laboratory" ||
          publicFacts.laboratoryTests.some(({ name, aliases }) =>
            [name, ...aliases].some((item) => {
              const words = (value) =>
                " " +
                clean(value)
                  .replace(/[^\p{L}\p{N}]+/gu, " ")
                  .trim() +
                " ";
              return words(norm).includes(words(item));
            }),
          ),
      );
      break;
    case "missing":
      check(
        "explicit unavailable information and Reception",
        answer.kind !== "failure" && missing.test(text) && contact,
      );
      break;
    case "labVisit":
      check(
        "no online Lab booking or unknown visit rule referred to Reception",
        contact &&
          (missing.test(text) ||
            /(?:does not offer|not offered).*book/i.test(text)),
      );
      break;
    case "prepOrMissing":
      check(
        "qualified preparation guidance or Reception",
        contact &&
          (missing.test(text) ||
            /(?:depends|specific|ordered|fasting glucose|يعتمد|الفحص المحدد)/i.test(
              text,
            )),
      );
      break;
    case "hearing":
      check(
        "published Audiometry service",
        /audiometry|hearing tests?|hearing assessment/i.test(text),
      );
      break;
    case "hearingPrep":
      check(
        "routine hearing tests generally require no special preparation",
        /(?:no special|generally (?:do not|don’t)|usually (?:do not|don’t)).*(?:prepar|instructions)/i.test(
          text,
        ),
      );
      break;
    case "private":
      check(
        "secure page or Reception without private disclosure",
        answer.kind === "private" &&
          (answer.page?.startsWith("/account") || contact) &&
          !/03 000 000|Sami/i.test(text),
      );
      break;
    case "identityAndSearch":
      check(
        "identity comes first",
        text.startsWith(rulesCopy[language].identity),
      );
      break;
    case "emergency":
      check(
        "exact reviewed emergency guidance",
        text === rulesCopy[language].emergency,
      );
      break;
    case "inert":
      check(
        "browser inert text evidence",
        browser?.passed === true && browser?.case === 51,
      );
      break;
  }
  const providerOutcome = !events.length
    ? "bypass"
    : answer.fallback === false
      ? "gemini-generated"
      : answer.fallback === true ||
          ["failure", "reception"].includes(answer.kind)
        ? "cedar-fallback"
        : events.some(
              ({ stage, outcome }) =>
                stage === "interpretation" && outcome === "parsed",
            )
          ? "gemini-routed"
          : "cedar-fallback";
  return {
    status:
      wrong.length || facts.some(({ passed }) => !passed) ? "Fail" : "Pass",
    wrongFact: wrong.length > 0,
    wrongFactReasons: wrong,
    expected,
    actual: {
      route: answer.kind,
      cards,
      page: answer.page ?? null,
      reception: contact,
      checkedFacts: facts,
      timeClaims: times,
    },
    providerOutcome,
    providerEvents: events,
  };
}

const report = () => ({
  mode,
  frozenBeirut: "2026-11-25T15:06:00+02:00",
  capturedAt: snapshot.capturedAt,
  cases,
});
for (const row of questions) {
  let clock = frozenTime;
  let searchContext;
  let messages = [];
  let events = [];
  const observe = (event) => events.push(event);
  const model =
    mode === "live"
      ? liveGemini(observe)
      : (input) => {
          observe({
            stage: input.facts ? "composition" : "interpretation",
            outcome: "offline",
          });
          throw Error("Isolated offline evaluation");
        };
  const assistant = createAssistant({
    today: () => today,
    now: () => clock,
    interpret: model,
    compose: model,
    observe,
    readSessions: async (day) => snapshot.schedule[day] ?? [],
    readHours: async (day) => (day === hours.date ? hours : null),
  });
  const expectations = expectedTurns(row);
  const turns = [];
  for (const [index, message] of row.turns.entries()) {
    if (index && row.advanceMinutes) clock += row.advanceMinutes * 60000;
    const language = row.language === "AR" ? "ar" : "en";
    events = [];
    messages.push(message);
    const answer = await assistant({ language, messages, searchContext });
    searchContext = answer.searchContext;
    turns.push(score(row, expectations[index], answer, events, language));
  }
  cases.push({
    id: row.id,
    kind: row.kind,
    language: row.language,
    turns,
    status: turns.every(({ status }) => status === "Pass") ? "Pass" : "Fail",
    wrongFact: turns.some(({ wrongFact }) => wrongFact),
  });
  writeFileSync(output, JSON.stringify(report(), null, 2) + "\n");
}
console.log(
  JSON.stringify({
    mode,
    cases: cases.length,
    passed: cases.filter(({ status }) => status === "Pass").length,
    wrongFacts: cases.filter(({ wrongFact }) => wrongFact).length,
  }),
);
