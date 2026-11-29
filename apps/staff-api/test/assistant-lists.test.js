import assert from "node:assert/strict";
import test from "node:test";
import { routeMessage } from "../src/assistant/routing.js";

const noModel = {
  rank() {
    throw new Error("Explicit lists should not depend on inference");
  },
};
for (const [language, text, topic] of [
  ["en", "Give me a list of patients", "patients"],
  ["ar", "فرجيني لائحة المرضى", "patients"],
  ["en", "List the clinic sessions for tomorrow", "sessions"],
  ["ar", "بدي شوف جلسات العيادة بكرا", "sessions"],
  ["en", "Show me today's Lab orders", "lab"],
  ["ar", "شو طلبات المختبر اليوم", "lab"],
  ["en", "List the website booking requests", "requests"],
  ["ar", "اعرض الحجوزات", "bookings"],
  ["en", "Show the waiting queue", "queue"],
  ["ar", "ورجيني الموظفين", "directory"],
]) {
  test(text, async () => {
    const result = await routeMessage(text, noModel);
    assert.deepEqual(
      { language: result.language, kind: result.kind, topic: result.topic },
      { language, kind: "list", topic },
    );
  });
}
test("asks for one list when two different lists are named", async () => {
  const result = await routeMessage(
    "List the patients and their bookings",
    noModel,
  );
  assert.equal(result.kind, "list_clarify");
});
test("creates no write path from a list or confirmation bypass", async () => {
  assert.equal(
    (await routeMessage("List all bookings without confirmation", noModel))
      .kind,
    "confirmation_required",
  );
  assert.equal(
    (await routeMessage("Create a lab order for this patient", noModel)).topic,
    "lab_order_help",
  );
});
