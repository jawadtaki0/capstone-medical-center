import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createAssistant, cedarToday } from "../../server/public-assistant.js";
import { laboratoryTests } from "../../src/data/labAudioContent.js";
import { requestSelectionUrl } from "../../src/request-selection.js";
import { liveGemini } from "../gemini-live-fixture.js";
import {
  digest,
  model,
  readJson,
  reference,
  validateCases,
  verifyFreeze,
} from "./common.mjs";

const [profile, mode, inputPath, campaignPath, runId] = process.argv.slice(2);
if (
  !["dummy", "held-out", "gemini"].includes(profile) ||
  !["offline", "live"].includes(mode) ||
  !inputPath ||
  !campaignPath ||
  !runId ||
  !/^[\w-]+$/.test(runId) ||
  (profile === "gemini" && mode !== "live") ||
  (profile === "dummy" && mode !== "offline")
)
  throw Error(
    "Usage: node run.mjs profile offline|live cases.json campaign-directory run-id",
  );
if (
  mode === "live" &&
  (!process.env.GEMINI_API_KEY ||
    (process.env.CEDAR_GEMINI_MODEL &&
      process.env.CEDAR_GEMINI_MODEL !== model))
)
  throw Error("Use the private Gemini key and frozen model " + model);

const freeze = verifyFreeze();
const snapshot = readJson(reference("snapshot.json"));
const input = readFileSync(inputPath);
const inputHash = digest(input);
const cases = validateCases(
  JSON.parse(input.toString("utf8").replace(/^\uFEFF/, "")),
  profile,
);
mkdirSync(campaignPath, { recursive: true });
const lockPath = resolve(campaignPath, profile + ".lock.json");
const binding = { profile, freeze, inputHash };
try {
  writeFileSync(lockPath, JSON.stringify(binding), { flag: "wx" });
} catch (error) {
  if (
    error.code !== "EEXIST" ||
    JSON.stringify(readJson(lockPath)) !== JSON.stringify(binding)
  )
    throw Error("Campaign case file or candidate changed.");
}
const runDir = resolve(campaignPath, runId);
mkdirSync(runDir);
const startedAt = new Date().toISOString();
const rows = [];
const publishedLinks = new Set(
  Object.values(snapshot.schedule)
    .flat()
    .filter(
      (record) => record.published !== false && record.available !== false,
    )
    .map(requestSelectionUrl),
);
const labIds = new Set(laboratoryTests.map(({ id }) => id));
for (const row of cases) {
  let clock = Date.parse(snapshot.capturedAt);
  const messages = [];
  const turns = [];
  let searchContext;
  let events, facts, intentKind;
  const observe = (event) => events.push(event);
  const provider =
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
    observe,
    today: () => cedarToday(new Date(clock)),
    now: () => clock,
    readSessions: async (day) => {
      if (!Object.hasOwn(snapshot.schedule, day))
        throw Error("Date outside snapshot");
      return snapshot.schedule[day];
    },
    readHours: async (day) => snapshot.hours[day] ?? null,
    async interpret(input, options) {
      const result = await provider(input, options);
      if (
        ["library", "labs", "sessions", "reception", "unrelated"].includes(
          result?.kind,
        )
      )
        intentKind = result.kind;
      return result;
    },
    compose(input, options) {
      facts = input.facts;
      return provider(input, options);
    },
  });
  for (const turn of row.turns) {
    clock += (turn.advanceMinutes ?? 0) * 60_000;
    events = [];
    facts = [];
    intentKind = null;
    messages.push(turn.message);
    const language = turn.language ?? (row.language === "ar" ? "ar" : "en");
    const started = Date.now();
    const answer = await assistant({ language, messages, searchContext });
    searchContext = answer.searchContext;
    const cards = answer.cards ?? [];
    turns.push({
      language,
      elapsedMs: Date.now() - started,
      beirutDate: cedarToday(new Date(clock)),
      expected: turn.expected,
      route: answer.kind,
      page: answer.page ?? null,
      displayedReply: answer.text,
      cards,
      cardsFromCedar: cards.every(({ href, id }) =>
        href ? publishedLinks.has(href) : labIds.has(id),
      ),
      retrievedFacts: facts,
      sourceId: answer.sourceId ?? null,
      geminiComposed:
        mode === "live" &&
        answer.fallback === false &&
        events.some(
          ({ stage, outcome }) =>
            stage === "composition" && outcome === "accepted",
        ),
      geminiRouted:
        mode === "live" &&
        intentKind !== "reception" &&
        (intentKind === answer.kind ||
          (intentKind === "sessions" && answer.kind === "empty")),
      fallback:
        answer.fallback === true ||
        events.some(({ outcome }) => outcome === "offline") ||
        (events.length > 0 &&
          ["failure", "reception", "unavailable"].includes(answer.kind)),
      events,
    });
  }
  rows.push({ id: row.id, kind: row.kind, language: row.language, turns });
}
if (verifyFreeze() !== freeze || digest(readFileSync(inputPath)) !== inputHash)
  throw Error("Candidate or case file changed during the run.");
writeFileSync(
  resolve(runDir, "evidence.json"),
  JSON.stringify(
    {
      ...binding,
      mode,
      model: mode === "live" ? model : null,
      startedAt,
      completedAt: new Date().toISOString(),
      frozenBeirut: snapshot.capturedAt,
      cases: rows,
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify({ profile, mode, recorded: rows.length, runId }));
