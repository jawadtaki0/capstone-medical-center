import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  issueOperationsAccess,
  verifyOperationsAccess,
} from "../../../shared/operations-access.mjs";
import { websiteOperationsHandler } from "../src/website-operations.js";

test("Website Operations exposes queue metrics only to a current Staff Admin access code", async () => {
  const key = randomBytes(32);
  const now = 1_800_000_000_000;
  const enrollment = { installation: "fixture", key };
  assert.throws(
    () => issueOperationsAccess(["Clinic Admin"], enrollment, now),
    { code: "permission_denied" },
  );
  const token = issueOperationsAccess(["Admin"], enrollment, now);
  assert.equal(verifyOperationsAccess(token, enrollment, now), true);
  assert.equal(
    verifyOperationsAccess(token, enrollment, now + 10 * 60_000),
    false,
  );
  const handler = websiteOperationsHandler(
    enrollment,
    async () => ({
      count: 2,
      oldest: new Date(now - 90_000),
      staff: "offline",
      durationMs: 75_000,
      patientName: "synthetic private",
    }),
    () => now,
  );
  const request = async (headers) => {
    const response = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    await handler({ headers }, response);
    return response;
  };
  assert.equal(
    (await request({ cookie: "cedar_session=fixture" })).statusCode,
    403,
  );
  const allowed = await request({ authorization: "Bearer " + token });
  assert.equal(allowed.statusCode, 200);
  assert.equal(allowed.body.queue.count, 2);
  assert.equal(allowed.body.queue.staff, "offline");
  assert.equal(allowed.body.queue.durationMs, 75000);
  assert.equal(
    allowed.body.queue.oldest.toISOString(),
    new Date(now - 90_000).toISOString(),
  );
  assert.equal(JSON.stringify(allowed.body).includes("patientName"), false);
});

test("Operations suppresses private outcome fields and reports only observed health", async () => {
  const now = Date.UTC(2026, 10, 27, 10);
  const enrollment = { installation: "fixture", key: randomBytes(32) };
  const response = {
    json(body) {
      this.body = body;
    },
  };
  const totals = [
    { status: "committed", count: 3, recordId: "hidden-fixture" },
  ];
  const recent = [
    { status: "committed", completedAt: new Date(now), name: "hidden-fixture" },
  ];
  const authorization =
    "Bearer " + issueOperationsAccess(["Admin"], enrollment, now);
  const read = (input) =>
    websiteOperationsHandler(
      enrollment,
      async () => ({
        count: 2,
        oldest: new Date(now - 11 * 60_000),
        staff: "offline",
        durationMs: 800_000,
        totals,
        recent,
        ...input,
      }),
      () => now,
    )({ headers: { authorization } }, response);
  await read({});
  assert.deepEqual(response.body.health, {
    email: "unknown",
    staffSync: "delayed",
  });
  await read({ emailFailures: 3, lastSuccessfulAt: new Date(now - 5_000) });
  assert.deepEqual(response.body.health, {
    email: "alert",
    staffSync: "observed",
  });
  assert.equal(JSON.stringify(response.body).includes("hidden-fixture"), false);
});
