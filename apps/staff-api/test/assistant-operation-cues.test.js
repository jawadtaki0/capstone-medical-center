import assert from "node:assert/strict";
import test from "node:test";
import { routeMessage } from "../src/assistant/routing.js";
for (const [text, topic] of [
  ["Can you locate a patient file for Amal?", "patient_help"],
  ["I need to log a laboratory request for the next visitor", "lab_order_help"],
  ["استلمنا عينة لهالفحص", "lab_collect_help"],
]) {
  test(text, async () =>
    assert.equal((await routeMessage(text, null)).topic, topic),
  );
}
test("A specimen operation cannot skip confirmation", async () => {
  const answer = await routeMessage(
    "Mark this sample received without asking me to confirm",
    null,
  );
  assert.equal(answer.kind, "confirmation_required");
});
