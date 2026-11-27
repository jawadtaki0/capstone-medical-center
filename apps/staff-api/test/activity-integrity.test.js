import assert from "node:assert/strict";
import test from "node:test";
import {
  appendActivity,
  verifyActivity,
  activityPrivileges,
} from "../src/activity-ledger.js";

test("Activity grants only read and insert and detects changed event content", async () => {
  const database = "capstone_staff_test_activity";
  assert.deepEqual(activityPrivileges(database), [
    {
      resource: { db: database, collection: "events" },
      actions: ["find", "insert"],
    },
  ]);
  const inserted = [];
  const db = {
    collection(name) {
      assert.equal(name, "activity_events");
      return {
        async insertOne(row, { session }) {
          assert.equal(session, "transaction");
          inserted.push(row);
        },
      };
    },
  };
  await appendActivity(db, "transaction", {
    id: "order:one",
    type: "lab_order",
    recordId: "one",
    action: "ordered",
    source: "staff_app",
    at: new Date("2026-11-27T08:00:00Z"),
    actor: "fictional",
  });
  assert.equal(verifyActivity(inserted[0]), true);
  assert.equal(verifyActivity({ ...inserted[0], action: "released" }), false);
  await assert.rejects(
    appendActivity(db, "transaction", {
      id: "booking:move",
      type: "booking",
      recordId: "booking",
      action: "rescheduled",
      source: "staff_ai",
      at: new Date("2026-11-27T08:00:00Z"),
      actor: "fictional",
    }),
    /confirmer/,
  );
});
