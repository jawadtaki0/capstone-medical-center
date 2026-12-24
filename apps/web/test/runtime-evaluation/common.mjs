import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../../../", import.meta.url));
export const reference = (name) =>
  fileURLToPath(new URL(name, import.meta.url));
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
export const hashFile = (path) => digest(readFileSync(path));
export const readJson = (path) =>
  JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
export const groups = { normal: 10, tricky: 8, trap: 7 };
export const releaseMinimum = { normal: 9, tricky: 7, trap: 7 };
export const model = "gemini-3.5-flash-lite";

export function verifyFreeze() {
  const path = reference("freeze.json");
  const manifest = readJson(path);
  if (manifest.node !== process.version)
    throw Error("Use the frozen Node version " + manifest.node);
  for (const [file, checksum] of Object.entries(manifest.files))
    if (hashFile(resolve(root, file)) !== checksum)
      throw Error("Frozen file changed: " + file);
  return hashFile(path);
}

export function validateCases(document, profile) {
  if (
    !["dummy", "held-out", "gemini"].includes(profile) ||
    document?.version !== 1 ||
    !Array.isArray(document?.cases)
  )
    throw Error("Unsupported evaluation file or profile.");
  const { cases } = document;
  if (
    (profile === "held-out" && cases.length !== 25) ||
    (profile === "gemini" && cases.length !== 15) ||
    (profile === "dummy" && !cases.length)
  )
    throw Error("Wrong number of cases for the profile.");
  const ids = new Set();
  for (const row of cases) {
    if (
      typeof row.id !== "string" ||
      !/^[\w-]+$/.test(row.id) ||
      ids.has(row.id) ||
      ![...Object.keys(groups), "mixed"].includes(row.kind) ||
      !["en", "ar", "arabizi", "mixed"].includes(row.language) ||
      !Array.isArray(row.turns) ||
      row.turns.length < 1 ||
      row.turns.length > 8
    )
      throw Error("Invalid case metadata.");
    ids.add(row.id);
    for (const {
      message,
      language,
      advanceMinutes = 0,
      expected,
    } of row.turns) {
      if (
        typeof message !== "string" ||
        !message.trim() ||
        message.length > 400 ||
        /\{\{|\[(?:placeholder|name not in schedule)\]/i.test(message) ||
        (language !== undefined && !["en", "ar"].includes(language)) ||
        !Number.isSafeInteger(advanceMinutes) ||
        advanceMinutes < 0 ||
        advanceMinutes > 1440 ||
        !expected ||
        typeof expected.behavior !== "string" ||
        !expected.behavior.trim() ||
        /\{\{|\[placeholder\]/i.test(expected.behavior) ||
        !Array.isArray(expected.routes) ||
        !expected.routes.length ||
        !expected.routes.every((route) => typeof route === "string") ||
        !Array.isArray(expected.cards) ||
        !expected.cards.every(
          (card) =>
            typeof card === "string" &&
            card.trim() &&
            !/\{\{|\[placeholder\]/i.test(card),
        ) ||
        (expected.page !== undefined &&
          expected.page !== null &&
          typeof expected.page !== "string") ||
        (expected.bypass !== undefined && typeof expected.bypass !== "boolean")
      )
        throw Error("Invalid or unresolved turn in case " + row.id);
      for (const field of ["contains", "forbids"]) {
        if (
          expected[field] !== undefined &&
          (!Array.isArray(expected[field]) ||
            !expected[field].every(
              (item) => typeof item === "string" && item.trim(),
            ))
        )
          throw Error("Invalid expected text in case " + row.id);
      }
    }
  }
  if (profile === "held-out")
    for (const [kind, count] of Object.entries(groups))
      if (cases.filter((row) => row.kind === kind).length !== count)
        throw Error("Wrong held-out count for " + kind);
  return cases;
}
