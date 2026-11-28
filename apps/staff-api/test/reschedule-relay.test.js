import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createSecurityFixture } from "./helpers/security-fixture.js";
import { createRescheduleQueue } from "../../api/src/reschedule-queue.js";
import { createRescheduleDispatcher } from "../../api/src/reschedule-dispatcher.js";

test("Durable queue admits one active change, retries the same ID and replays oldest first", async () => {
  const f = await createSecurityFixture({
    collectionPrefix:
      "closeout_review_" + randomUUID().replaceAll("-", "") + "_",
  });
  try {
    const now = { value: new Date("2026-11-27T05:00:00Z") };
    const queue = createRescheduleQueue({ db: f.db, clock: () => now.value });
    await queue.ensureIndexes();
    const bookingId = "a".repeat(64);
    const original = {
      date: "2026-11-27",
      startTime: "11:00",
      professionalId: "doctor:one",
    };
    const destination = {
      date: "2026-11-28",
      startTime: "11:30",
      sourceSessionId: "session:other",
      scopeId: "clinic:main",
    };
    const make = (ref, id = randomUUID()) => ({
      id,
      bookingId: ref,
      expectedVersion: 1,
      original,
      destination,
      channel: "account",
      expiresAt: new Date(+now.value + 60_000),
    });
    const first = make(bookingId),
      other = make(bookingId);
    const race = await Promise.allSettled([
      queue.submit(first),
      queue.submit(other),
    ]);
    assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
    const won = race.find((r) => r.status === "fulfilled").value;
    const saved = won.id === first.id ? first : other;
    assert.equal((await queue.submit(saved)).id, saved.id);
    await assert.rejects(queue.submit({ ...saved, expectedVersion: 2 }), {
      code: "reschedule_id_conflict",
    });
    now.value = new Date(+now.value + 1);
    const next = make("b".repeat(64));
    await queue.submit(next);
    assert.equal((await queue.status()).count, 2);

    const relay = createRescheduleDispatcher(queue);
    const sent = [];
    let online = relay.connect((command) => sent.push(command.id));
    await online.ready;
    assert.deepEqual(sent, [saved.id]);
    online.close(); // Staff may have committed, so the same ID must be replayed.
    online = relay.connect((command) => sent.push(command.id));
    await online.ready;
    assert.deepEqual(sent, [saved.id, saved.id]);
    await online.outcome({
      id: saved.id,
      status: "committed",
      appointment: destination,
    });
    assert.deepEqual(sent, [saved.id, saved.id, next.id]);
    assert.equal(
      (await queue.get(saved.bookingId, saved.id)).status,
      "committed",
    );
    online.close();
    const expired = make("c".repeat(64));
    await queue.submit(expired);
    now.value = new Date(+now.value + 61_000);
    await queue.expireQueued();
    assert.equal(
      (await queue.get(expired.bookingId, expired.id)).reason,
      "expired",
    );
    assert.equal(
      (await queue.get(next.bookingId, next.id)).status,
      "in_flight",
    );
  } finally {
    await f.close();
  }
});

test("Offline expiry records one email and remains replayable as a WhatsApp draft on reconnect", async () => {
  const { createRescheduleBinding } = await import(
    "../../api/src/reschedule-binding.js"
  );
  const f = await createSecurityFixture({
    collectionPrefix:
      "closeout_review_" + randomUUID().replaceAll("-", "") + "_",
  });
  try {
    const captured = [];
    const clock = () => new Date("2026-11-27T08:00:00Z");
    const binding = await createRescheduleBinding(f.db, f.client, {
      clock,
      deliver: async (draft) => captured.push(draft),
    });
    const bookingId = "d".repeat(64);
    await f.db.collection("website_requests").insertOne({
      _id: bookingId,
      owner: { accountId: "demo", profileId: "child" },
      language: "en",
    });
    await f.db.collection("patient_accounts").insertOne({
      _id: "demo",
      email: "fixture@example.invalid",
      emailVerifiedAt: clock(),
      profiles: [{ id: "child", relationship: "child" }],
    });
    const id = randomUUID();
    await binding.rescheduleQueue.submit({
      id,
      bookingId,
      expectedVersion: 1,
      original: { date: "2026-11-27" },
      destination: { date: "2026-11-28" },
      channel: "account",
      expiresAt: new Date(+clock() - 1),
    });
    await binding.rescheduleQueue.expireQueued();
    await binding.rescheduleQueue.expireQueued();
    assert.equal(captured.length, 1);
    assert.equal(
      (await binding.rescheduleQueue.get(bookingId, id)).reason,
      "expired",
    );
    assert.equal((await binding.rescheduleQueue.dispatchNext()).id, id);
    await binding.rescheduleQueue.finish({
      id,
      status: "rejected",
      reason: "expired",
    });
    assert.equal(await binding.rescheduleQueue.dispatchNext(), null);
  } finally {
    await f.close();
  }
});

test("A queued request expires while Staff and browsers are idle", async () => {
  const start = Date.now();
  const deadline = new Date(start + 40);
  let waiting = true;
  let finish;
  const expired = new Promise((resolve) => {
    finish = resolve;
  });
  const queue = {
    async nextExpiry() {
      return waiting ? deadline : null;
    },
    async expireQueued() {
      if (Date.now() <= +deadline || !waiting) return;
      waiting = false;
      finish(Date.now());
    },
  };
  const relay = createRescheduleDispatcher(queue);
  try {
    await relay.wake();
    const done = await Promise.race([
      expired,
      new Promise((resolve) => setTimeout(() => resolve(null), 500)),
    ]);
    assert.ok(done > +deadline);
  } finally {
    relay.close?.();
  }
});
