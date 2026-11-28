import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { createAuthorityLifecycle } from "../src/server.js";

const hosted = {
  mode: "normal-hosted",
  capstoneDemo: true,
  publicDatabase: "medical-center-dev",
  publicSrvHost: "fixture.mongodb.net",
  streamId: "stream:86000000-0000-4000-8000-000000000001",
  apiOrigin: "https://fixture.onrender.com",
  publicBase: "https://fixture.vercel.app",
  target: "https://fixture.onrender.com/api/requests/integration",
  credential: randomBytes(32).toString("base64url"),
  key: randomBytes(32),
};

test("Hosted Staff starts the enrolled bridge only after the booking app is ready and stops it with the authority", async () => {
  const order = [];
  const enrollment = { installation: "fixture", key: randomBytes(32) };
  const outcome = { status: "rejected", reason: "expired" };
  const lifecycle = createAuthorityLifecycle({
    connectDatabase: async () => ({
      db: { collection: () => ({ createIndex: async () => {} }) },
      client: { close: async () => order.push("close") },
      config: { key: randomBytes(32) },
    }),
    makeVault: () => ({ destroy() {} }),
    publicationConfig: async () => null,
    loadRequests: async () => hosted,
    loadBridge: async () => enrollment,
    makeApp(options) {
      order.push("app");
      assert.equal(options.operationsEnrollment, enrollment);
      return Object.assign((_req, res) => res.end("ready"), {
        locals: {
          processPatientReschedule: async () => outcome,
          websiteRequests: () => ({ hasPendingWork: async () => false }),
        },
      });
    },
    connectBridge(options) {
      order.push("bridge");
      assert.equal(
        options.url,
        "wss://fixture.onrender.com/integration/reschedules",
      );
      assert.equal(options.key, enrollment.key);
      return {
        stop() {
          order.push("stop");
        },
      };
    },
  });
  try {
    await lifecycle.refresh();
    assert.deepEqual(order, ["app", "bridge"]);
  } finally {
    await lifecycle.stop();
  }
  assert.deepEqual(order, ["app", "bridge", "stop", "close"]);
});
