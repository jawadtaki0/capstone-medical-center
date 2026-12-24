import assert from "node:assert/strict";
import test from "node:test";
import { publishedScheduleCopy } from "../src/lib/publishedScheduleCopy.js";

test("public schedule copy is date-specific, published and no more than seven days old", () => {
  const date = "2026-11-20";
  const capturedAt = "2026-11-19T12:00:00Z";
  const now = Date.parse("2026-11-20T12:00:00Z");
  const schedule = {
    date,
    timeZone: "Asia/Beirut",
    publicationStatus: "published",
    doctorSessions: [],
    specialistSessions: [],
    otherServices: [],
  };
  const copy = { capturedAt, days: { [date]: schedule } };
  assert.deepEqual(publishedScheduleCopy(copy, date, now), {
    schedule,
    capturedAt,
  });
  assert.equal(publishedScheduleCopy(copy, "2026-11-21", now), null);
  assert.equal(
    publishedScheduleCopy(copy, date, Date.parse("2026-12-01")),
    null,
  );
  assert.equal(
    publishedScheduleCopy(copy, date, Date.parse("2026-11-18")),
    null,
  );
  assert.equal(
    publishedScheduleCopy(
      {
        ...copy,
        days: { [date]: { ...schedule, publicationStatus: "unpublished" } },
      },
      date,
      now,
    ),
    null,
  );
});
