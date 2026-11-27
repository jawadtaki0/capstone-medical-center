import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Staff booking records open the common move form with the current confirmed booking selected", () => {
  const records = readFileSync(
    new URL("../src/components/BookingRecords.jsx", import.meta.url),
    "utf8",
  );
  assert.match(records, /Reschedule booking \{b\.bookingNumber\}/);
  assert.match(
    records,
    /<AssistantChange[\s\S]*?type="reschedule"[\s\S]*?initialBooking=\{moving\}/,
  );
  const form = readFileSync(
    new URL("../src/components/AssistantChange.jsx", import.meta.url),
    "utf8",
  );
  assert.match(form, /useState\(initialBooking\)/);
  assert.match(form, /onClick=\{confirm\}/);
});
