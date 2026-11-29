import assert from "node:assert/strict";
import test from "node:test";
import { createAssistantService } from "../src/assistant/service.js";

const at = new Date("2026-11-29T21:35:00Z");
function fixture(capabilities = { bookingView: true, lab: true }) {
  const calls = [];
  const stored = [];
  const call = (kind, token, filter, rows) => {
    calls.push({ kind, token, filter });
    return { rows, hasMore: false };
  };
  const service = createAssistantService({
    transaction: (run) => run(),
    authenticated: async () => ({ account: { roles: ["Admin"] } }),
    now: () => at,
    summary: () => ({ read: async () => ({ capabilities, counts: {} }) }),
    bookings: () => ({
      listConfirmedForDate: (token, date) =>
        call("booking-day", token, date, []),
      listConfirmedStarting: (token, window) =>
        call("booking-window", token, window, [
          {
            date: "2026-11-30",
            patientName: "Synthetic Child",
            professionalName: "Dr. Example",
            startTime: "00:05",
            endTime: "00:20",
          },
        ]),
    }),
    lab: () => (token, input) =>
      call("lab", token, input, [
        {
          patientName: "Synthetic Holder",
          orderNumber: "LAB-test",
          createdAt: at,
          status: "Registered",
        },
      ]),
    chats: {
      assertWritable: async () => {},
      append: async (_token, _id, _text, reply) => {
        stored.push(reply);
        return "turn";
      },
    },
    matcher: {
      rank: () => {
        throw Error("Explicit lists do not use the model");
      },
    },
  });
  return {
    calls,
    stored,
    message: (text, options = {}) =>
      service.message("staff", { text, ...options }),
  };
}

for (const text of [
  "List bookings for the next 2 hours",
  "Who is booked in the next two hours?",
  "اعرض الحجوزات خلال الساعتين الجايين",
]) {
  test(text, async () => {
    const f = fixture();
    const r = await f.message(text);
    assert.deepEqual(f.calls, [
      {
        kind: "booking-window",
        token: "staff",
        filter: { start: at, end: new Date("2026-11-29T23:35:00Z") },
      },
    ]);
    assert.match(
      r.steps[0],
      /2026-11-30.*Synthetic Child.*Dr\. Example.*00:05–00:20/u,
    );
  });
}

test("next hour is one hour, not a full calendar day", async () => {
  const f = fixture();
  await f.message("List bookings for the next hour");
  assert.equal(f.calls[0].filter.end.toISOString(), "2026-11-29T22:35:00.000Z");
});

for (const [text, date] of [
  ["Show me today's Lab orders", "2026-11-29"],
  ["List Lab orders on 1 December", "2026-12-01"],
  ["اعرض طلبات المختبر بتاريخ ١ كانون الاول", "2026-12-01"],
]) {
  test(text, async () => {
    const f = fixture();
    const r = await f.message(text, { chatId: "chat" });
    assert.deepEqual(f.calls, [
      {
        kind: "lab",
        token: "staff",
        filter: { action: "assistant-list", date },
      },
    ]);
    assert.match(r.steps[0], /Synthetic Holder.*LAB-test.*23:35/u);
    assert.equal(f.stored[0].stale, true);
    assert.doesNotMatch(
      JSON.stringify(f.stored[0]),
      /Synthetic Holder|LAB-test/u,
    );
  });
}

test("future Lab orders explain the available worklist and booking windows retain permission checks", async () => {
  const f = fixture({ lab: true, bookingView: false });
  assert.match(
    (await f.message("List Lab orders for the next two hours")).reply,
    /registration time|registered/i,
  );
  assert.equal(
    (await f.message("List bookings for the next hour")).kind,
    "denied",
  );
  assert.deepEqual(f.calls, []);
});
