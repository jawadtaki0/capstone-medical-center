import assert from "node:assert/strict";
import test from "node:test";
import { activityScope, activityCsv } from "../src/activity-history.js";

test("Activity scope intersects grants and CSV excludes patient names and executable cells", () => {
  assert.deepEqual(
    activityScope(["Receptionist"], ["clinic:main", "laboratory"]),
    { admin: false, clinics: ["clinic:main"], lab: false },
  );
  assert.deepEqual(activityScope(["Lab Admin"], ["clinic:main"]), {
    admin: false,
    clinics: [],
    lab: true,
  });
  const csv = activityCsv([
    {
      recordId: "=Example",
      patientDisplay: "Private Givenname",
      action: "rescheduled",
      source: "website",
      at: "2026-11-27T08:00:00Z",
    },
  ]);
  assert.ok(csv.includes("'=Example"));
  assert.ok(!csv.includes("Private Givenname"));
});
