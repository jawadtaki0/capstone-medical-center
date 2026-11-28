import { createHash } from "node:crypto";
import {
  requestCrypto,
  requestTransaction,
} from "../../../shared/website-request-security.mjs";

const sources = {
  move: [
    "reschedule_requests",
    "emailState",
    "emailCompletedAt",
    "emailStartedAt",
  ],
  cancel: [
    "website_requests",
    "cancellationEmailState",
    "cancellationEmailCompletedAt",
    "cancellationEmailStartedAt",
  ],
};
const context = "cedar-booking-email-retry-v1";

export function createBookingEmailRetry({
  db,
  client,
  sendMove,
  sendCancellation,
}) {
  return async ({ kind, id, at }, actor) => {
    const source = Object.hasOwn(sources, kind) && sources[kind];
    const send = kind === "move" ? sendMove : sendCancellation;
    if (
      !actor ||
      !source ||
      !send ||
      typeof id !== "string" ||
      !Number.isSafeInteger(at)
    )
      return false;
    const [collection, state, completed] = source;
    const audit = db.collection("security_events");
    const attempt = createHash("sha256")
      .update(JSON.stringify([kind, id, at]))
      .digest("hex");
    const claimed = await requestTransaction(client, async (session) => {
      if (await audit.findOne({ _id: attempt }, { session })) return false;
      const result = await db.collection(collection).updateOne(
        {
          _id: id,
          [state]: "failed",
          [completed]: new Date(at),
        },
        {
          $set: { [state]: "pending" },
          $unset: { [completed]: "" },
        },
        { session },
      );
      if (!result.modifiedCount) return false;
      await audit.insertOne(
        {
          _id: attempt,
          action: "booking_email_retry",
          actorId: actor,
          occurredAt: new Date(),
          outcome: "queued",
        },
        { session },
      );
      return true;
    });
    if (claimed) await send(id);
    return claimed;
  };
}

export function bookingRetryToken(key, attempt) {
  return Buffer.from(
    JSON.stringify(requestCrypto(key).seal(attempt, context)),
  ).toString("base64url");
}

export function readBookingRetryToken(key, token) {
  if (typeof token !== "string" || !/^[\w-]{40,700}$/.test(token)) return null;
  try {
    return requestCrypto(key).open(
      JSON.parse(Buffer.from(token, "base64url")),
      context,
    );
  } catch {
    return null;
  }
}

export async function bookingEmailFailures(db, key) {
  const stale = new Date(Date.now() - 30_000);
  const failures = await Promise.all(
    Object.entries(sources).map(
      async ([kind, [collection, state, completed, started]]) => {
        const entries = await db
          .collection(collection)
          .find(
            {
              $or: [
                {
                  [state]: { $in: ["failed", "unknown"] },
                  [completed]: { $type: "date" },
                },
                { [state]: "sending", [started]: { $lte: stale } },
              ],
            },
            {
              projection: {
                [state]: 1,
                [completed]: 1,
                [started]: 1,
                status: 1,
                bookingId: 1,
                noticeRequestId: 1,
                owner: 1,
              },
            },
          )
          .sort({ [completed]: -1, [started]: -1 })
          .limit(20)
          .toArray();
        return entries.map((entry) => ({
          at: entry[completed] ?? entry[started],
          template:
            kind === "cancel" || entry.status === "cancelled"
              ? "cancellation"
              : "reschedule",
          state: entry[state] === "sending" ? "unknown" : entry[state],
          owner: entry.owner,
          bookingId: entry.bookingId ?? entry.noticeRequestId,
          ...(entry[state] === "failed" && {
            retry: bookingRetryToken(key, {
              kind,
              id: entry._id,
              at: +entry[completed],
            }),
          }),
        }));
      },
    ),
  );
  const recent = failures
    .flat()
    .sort((a, b) => +b.at - +a.at)
    .slice(0, 20);
  const references = [
    ...new Set(recent.map(({ bookingId }) => bookingId).filter(Boolean)),
  ];
  const linked = references.length
    ? await db
        .collection("website_requests")
        .find({ _id: { $in: references } }, { projection: { owner: 1 } })
        .toArray()
    : [];
  const owners = new Map(linked.map(({ _id, owner }) => [_id, owner]));
  const accounts = [
    ...new Set(
      recent
        .map((item) => (item.owner ?? owners.get(item.bookingId))?.accountId)
        .filter(Boolean),
    ),
  ];
  const verified = accounts.length
    ? await db
        .collection("patient_accounts")
        .find(
          { _id: { $in: accounts }, emailVerifiedAt: { $type: "date" } },
          {
            projection: { email: 1, "profiles.id": 1, "profiles.revokedAt": 1 },
          },
        )
        .toArray()
    : [];
  const contacts = new Map(verified.map((account) => [account._id, account]));
  return recent.map(({ owner, bookingId, ...publicEntry }) => {
    const holder = owner ?? owners.get(bookingId);
    const contact = contacts.get(holder?.accountId);
    const address =
      contact?.profiles?.some(
        (p) => p.id === holder?.profileId && !p.revokedAt,
      ) && typeof contact.email === "string"
        ? /^([a-z\d])[^@]*@([a-z\d.-]+)$/iu.exec(contact.email)
        : null;
    return {
      ...publicEntry,
      ...(address && { recipientMasked: address[1] + "•••@" + address[2] }),
    };
  });
}
