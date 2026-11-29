import assert from "node:assert/strict";
import test from "node:test";
import { createAssistantService } from "../src/assistant/service.js";
import { createBookingService } from "../src/bookings.js";

const now = () => new Date("2026-11-29T20:00:00Z");
const day = "2026-12-01";
const booked = {
  patientName: "Maya Example",
  professionalName: "Dr. Noor Example",
  startTime: "09:00",
  endTime: "11:00",
};
const expectedLine = "Maya Example · Dr. Noor Example · 09:00–11:00";
const assistant = ({
  allowed = true,
  rows = [booked],
  hasMore = false,
} = {}) => {
  const reads = [];
  const stored = [];
  const service = createAssistantService({
    transaction: (run) => run(),
    authenticated: async () => ({
      account: { roles: [allowed ? "Admin" : "Lab Admin"] },
    }),
    now,
    summary: () => ({
      read: async () => ({
        capabilities: { bookingView: allowed },
        counts: {},
      }),
    }),
    bookings: () => ({
      listConfirmedForDate: async (token, date) => {
        reads.push({ token, date });
        return { rows, hasMore };
      },
    }),
    matcher: {
      rank: () => {
        throw Error("Unexpected model call");
      },
    },
    chats: {
      assertWritable: async () => {},
      append: async (_token, _id, _text, reply) => {
        stored.push(reply);
        return "turn";
      },
    },
  });
  return { service, reads, stored };
};

for (const text of [
  "List all patient bookings for 1 december",
  "Please display all appointments on December 1st",
  "Show me who's booked on the 1st of December",
  "Can you show bookings for December the 1st?",
  "Who is booked on Dec 1, 2026?",
  "Which patients have appointments on 01/12/2026?",
  "Show me the bookings for 2026-12-01",
  "Get me the booked appointments for Tuesday",
  "Show all patients booked for 1 Dec",
  "بدي شوف مواعيد المرضى يوم ١ كانون الأول",
  "اعرض الحجوزات بتاريخ ١ ديسمبر ٢٠٢٦",
  "مين عنده موعد بـ١ كانون الاول؟",
  "مين محجوز يوم ١ كانون الاول؟",
]) {
  test(text, async () => {
    const { service, reads } = assistant();
    const reply = await service.message("same-session", { text });
    assert.equal(reply.date, day);
    assert.deepEqual(reply.steps, [expectedLine]);
    assert.deepEqual(reads, [{ token: "same-session", date: day }]);
  });
}

test("invalid date and separate requests never produce date-filtered reads", async () => {
  const { service, reads } = assistant();
  const invalid = await service.message("same-session", {
    text: "Show bookings on 31 February",
  });
  assert.equal(invalid.kind, "list_clarify");
  const separate = await service.message("same-session", {
    text: "List patients and their bookings for December 1",
  });
  assert.equal(separate.kind, "list_clarify");
  assert.deepEqual(reads, []);
});

test("denies roles before reading and marks bounded availability", async () => {
  const denied = assistant({ allowed: false });
  assert.equal(
    (
      await denied.service.message("same-session", {
        text: "List bookings for Dec 1",
      })
    ).kind,
    "denied",
  );
  assert.deepEqual(denied.reads, []);
  const limited = assistant({ hasMore: true });
  const reply = await limited.service.message("same-session", {
    text: "List bookings for Dec 1",
  });
  assert.match(reply.reply, /open Bookings/i);
  assert.deepEqual(reply.steps, [expectedLine]);
  const empty = assistant({ rows: [] });
  assert.match(
    (
      await empty.service.message("same-session", {
        text: "List bookings for Dec 1",
      })
    ).reply,
    /no confirmed bookings/i,
  );
});

test("booking names are shown in the reply and omitted from saved chats", async () => {
  const { service, stored } = assistant();
  const reply = await service.message("same-session", {
    chatId: "chat",
    text: "List bookings for Dec 1",
  });
  assert.deepEqual(reply.steps, [expectedLine]);
  assert.equal(stored[0].stale, true);
  assert.doesNotMatch(JSON.stringify(stored), /Maya Example|Noor Example/u);
});

test("booking reader searches only assigned clinic scopes, exact date and confirmed rows", async () => {
  const fixtures = {
    operational_scopes: [
      { id: "one", kind: "clinic" },
      { id: "two", kind: "clinic" },
      { id: "lab", kind: "service" },
    ],
    operational_grants: [{ id: "staff", scopeIds: ["one", "lab"] }],
  };
  const reads = [];
  let roles = ["Receptionist"];
  const service = createBookingService({
    db: {
      collection: (name) => ({
        find: (filter, options) => {
          if (name !== "bookings")
            return { toArray: async () => fixtures[name] ?? [] };
          reads.push({ filter, options });
          return {
            sort: () => ({
              limit: () => ({
                maxTimeMS: () => ({
                  toArray: async () => [
                    { ...booked, patientNumber: "private" },
                  ],
                }),
              }),
            }),
          };
        },
      }),
    },
    transaction: (run) => run({}),
    authenticated: async () => ({ account: { _id: "staff", roles } }),
    now,
  });
  assert.deepEqual(await service.listConfirmedForDate("token", day), {
    rows: [booked],
    hasMore: false,
  });
  assert.deepEqual(reads[0].filter, {
    date: day,
    status: "confirmed",
    scopeId: { $in: ["one"] },
  });
  roles = ["Clinic Admin", "Receptionist"];
  await service.listConfirmedForDate("token", day);
  assert.deepEqual(reads[1].filter.scopeId.$in, ["one"]);
  roles = ["Admin"];
  await service.listConfirmedForDate("token", day);
  assert.deepEqual(reads[2].filter.scopeId.$in, ["one", "two"]);
  roles = ["Lab Admin"];
  await assert.rejects(service.listConfirmedForDate("token", day), {
    code: "booking_forbidden",
  });
  assert.equal(reads.length, 3);
});
