import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) =>
  readFile(new URL("../src/" + path, import.meta.url), "utf8");

test("Staff resets page scroll before focusing the new workspace heading", async () => {
  const source = await read("components/Workspace.jsx");
  assert.match(source, /window\.scrollTo\(\{ top: 0, behavior: "instant" \}\)/);
  assert.match(source, /focus\(\{ preventScroll: true \}\)/);
});

test("Assistant scrolls only the conversation, and follows new replies only near the bottom", async () => {
  const source = await read("components/AssistantPanel.jsx");
  assert.doesNotMatch(source, /scrollIntoView/);
  assert.match(source, /scrollHeight\s*-\s*.*scrollTop\s*-\s*.*clientHeight/s);
  assert.match(source, /if \(following\.current && log\)/);
  assert.match(
    await read("components/assistant.css"),
    /\.assistant-turns\s*\{[^}]*overflow-y:\s*auto/s,
  );
});

test("The shared sidebar stays in reach on wide screens while narrow layouts can scroll naturally", async () => {
  const css = await read("components/staff-sidebar.css");
  assert.match(css, /@media \(min-width: 701px\)[\s\S]*position:\s*sticky/);
});
