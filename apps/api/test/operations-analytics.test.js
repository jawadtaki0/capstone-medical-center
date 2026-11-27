import assert from "node:assert/strict";
import test from "node:test";
import { operationsAnalytics } from "../src/operations-analytics.js";
import { activityHandoff } from "../../../shared/activity-handoff.mjs";

test("Beirut analytics counts observed transactions, preserves unknown uptime, and omits identity", () => {
  const now = new Date("2026-11-27T10:00:00Z");
  const items = [
    { kind: "request", at: new Date("2026-11-26T22:45:00Z"), name: "private" },
    { kind: "cancel", at: new Date("2026-11-27T07:00:00Z") },
    { kind: "reschedule", at: new Date("2026-11-20T07:00:00Z") },
    { kind: "email_failed", at: new Date("2026-11-27T08:00:00Z") },
  ];
  const report = operationsAnalytics(items, 7, now);
  assert.equal(report.kpis.requests.value, 1);
  assert.equal(report.kpis.emailFailures.value, 1);
  assert.equal(report.daily.at(-1).date, "2026-11-27");
  assert.equal(report.daily.at(-1).requests, 1);
  assert.equal(report.hourly[9].today, 1);
  assert.equal(report.hourly[9].lastWeek, 1);
  assert.equal(report.uptime.at(-1).state, "unknown");
  assert.equal(JSON.stringify(report).includes("private"), false);
});

test("Website to Staff handoff accepts only approved activity filters", () => {
  assert.deepEqual(
    activityHandoff(
      "cedar-staff://activity?src=web&action=rescheduled&range=today",
    ),
    { source: "website", action: "rescheduled", range: "today" },
  );
  assert.equal(
    activityHandoff(
      "cedar-staff://activity?src=web&action=created&range=today&recordId=private",
    ),
    null,
  );
  assert.equal(
    activityHandoff("https://activity?src=web&action=created&range=today"),
    null,
  );
});
