import assert from "node:assert/strict";
import test from "node:test";
import {
  browserPublicRequest,
  localRoute,
} from "../server/public-assistant-context.js";
import { agreeHoursIntent } from "../server/public-assistant-hours-routing.js";

test("An explicit hours question wins over an unrelated preparation cue", () => {
  const request = browserPublicRequest(
    "What are the hearing department hours on Saturday so I can plan my preparation?",
    null,
    "2026-11-27",
  );
  assert.deepEqual(request, {
    intent: "hours",
    service: "audiometry",
    date: "2026-11-28",
  });
});
test("Uncertain hours are accepted only with a single agreeing service", async () => {
  const words = "Is the Lab staffed early enough before noon on Saturday?";
  assert.equal(
    (
      await agreeHoursIntent(words, "2026-11-27", null, async () => [
        { intent: "labHours", score: 0.91 },
      ])
    ).service,
    "laboratory",
  );
  assert.equal(
    await agreeHoursIntent(words, "2026-11-27", null, async () => [
      { intent: "centerHours", score: 0.91 },
    ]),
    null,
  );
});
test("Changing an owned appointment remains a local account action", () => {
  assert.equal(
    localRoute("Could I move my appointment to a different time?")?.intent,
    "reschedule_request",
  );
});
