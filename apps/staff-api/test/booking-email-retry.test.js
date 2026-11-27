import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createSecurityFixture } from "./helpers/security-fixture.js";
import { createBookingEmailRetry } from "../../api/src/booking-email-retry.js";

test("Retry claims one confirmed delivery failure, audits the administrator, and never changes booking fields", async () => {
  const f = await createSecurityFixture({
    collectionPrefix:
      "closeout_review_" + randomUUID().replaceAll("-", "") + "_",
  });
  try {
    const db = f.db;
    const jobs = db.collection("reschedule_requests");
    const requests = db.collection("website_requests");
    const booking = {
      _id: "synthetic",
      status: "confirmed",
      selection: { startTime: "11:30" },
    };
    await requests.insertOne(booking);
    const failure = new Date();
    await jobs.insertMany([
      {
        _id: "A",
        bookingId: booking._id,
        emailState: "failed",
        emailCompletedAt: failure,
      },
      {
        _id: "B",
        bookingId: booking._id,
        emailState: "unknown",
        emailCompletedAt: failure,
      },
    ]);
    const sent = [];
    const retry = createBookingEmailRetry({
      db,
      client: f.client,
      sendMove: async (id) => sent.push(id),
    });
    const confirmed = { id: "A", kind: "move", at: +failure };
    const unknown = { ...confirmed, id: "B" };
    assert.equal(await retry(unknown, "staff-admin"), false);
    assert.equal(await retry(confirmed, null), false);
    assert.deepEqual(
      (
        await Promise.all([
          retry(confirmed, "staff-admin"),
          retry(confirmed, "staff-admin"),
        ])
      ).sort(),
      [false, true],
    );
    assert.deepEqual(sent, ["A"]);
    assert.deepEqual(await requests.findOne({ _id: booking._id }), booking);
    assert.equal(
      await db
        .collection("security_events")
        .countDocuments({
          action: "booking_email_retry",
          actorId: "staff-admin",
        }),
      1,
    );
    assert.equal((await jobs.findOne({ _id: "B" })).emailState, "unknown");
  } finally {
    await f.close();
  }
});
