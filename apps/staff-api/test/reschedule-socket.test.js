import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import { attachRescheduleSocket } from "../../api/src/reschedule-socket.js";
import { startRescheduleConnection } from "../src/reschedule-connection.js";

test("An enrolled outbound connection reports a durable result and stops cleanly", async () => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let observed, disconnected;
  const result = new Promise((done) => {
    observed = done;
  });
  const closed = new Promise((done) => {
    disconnected = done;
  });
  const key = randomBytes(32);
  const relay = attachRescheduleSocket(server, {
    installation: "fixture",
    key,
    getDispatcher: async () => ({
      connect(send) {
        return {
          ready: Promise.resolve().then(() => send({ id: "fixture-job" })),
          heartbeat() {},
          outcome(value) {
            observed(value);
          },
          close() {
            disconnected();
          },
        };
      },
    }),
  });
  const worker = startRescheduleConnection({
    url: "ws://127.0.0.1:" + server.address().port + "/integration/reschedules",
    installation: "fixture",
    key,
    process: async (command) => ({
      id: command.id,
      status: "rejected",
      reason: "slot_taken",
    }),
  });
  try {
    assert.deepEqual(await result, {
      id: "fixture-job",
      status: "rejected",
      reason: "slot_taken",
    });
    worker.stop();
    await closed;
  } finally {
    worker.stop();
    relay.close();
    await new Promise((done) => server.close(done));
  }
});
