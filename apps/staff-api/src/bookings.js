import { appendActivity } from "./activity-ledger.js";
import { randomUUID } from "node:crypto";
import { beirutEnd } from "../../../shared/website-request-contract.mjs";
import { invalidateAvailability } from "./session-availability.js";
import { StaffError } from "./errors.js";
import {
  dateOnly,
  identifier,
  operationalAccess,
} from "./operational-model.js";
import { validRoles } from "./permissions.js";
import { allowFields } from "./management-validation.js";
import {
  bookingDigest,
  bookingAccess,
  beirutClock,
  assertBookableTime,
  loadBookingAuthority,
  resolveBookingSessions,
} from "./booking-model.js";

const fail = (code, message, status = 409) =>
  new StaffError(code, message, status);
const uuid = (value) => {
  if (
    typeof value !== "string" ||
    !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)
  )
    throw fail(
      "booking_input",
      "Choose a valid patient and confirmation request.",
      400,
    );
  return value;
};
export async function ensureBookingIndexes(db) {
  const b = db.collection("bookings");
  await b.createIndex({ bookingNumber: 1 }, { unique: true });
  await b.createIndex({ actorId: 1, idempotencyKey: 1 }, { unique: true });
  await b.createIndex(
    { datedSessionId: 1, patientId: 1 },
    { unique: true, partialFilterExpression: { status: "confirmed" } },
  );
  await b.createIndex({ date: 1, scopeId: 1, ordinal: 1 });
  await b.createIndex({ patientId: 1, date: 1, status: 1 });
  await b.createIndex({ status: 1, date: 1, ordinal: 1 });
  await db
    .collection("booking_changes")
    .createIndex({ bookingId: 1, occurredAt: -1 });
}
const dto = (b) =>
  Object.fromEntries(
    [
      "id",
      "bookingNumber",
      "patientId",
      "patientNumber",
      "patientName",
      "datedSessionId",
      "sourceSessionId",
      "scopeId",
      "professionalId",
      "professionalName",
      "specialty",
      "date",
      "startTime",
      "endTime",
      "status",
      "admissionKind",
      "createdAt",
      "cancelledAt",
      "cancellationReason",
    ]
      .filter((k) => b[k] !== undefined)
      .map((k) => [k, b[k]]),
  );
export function createBookingService({
  db,
  transaction,
  guard,
  authenticated,
  now,
  afterWrite,
  source = "phone",
  extraAdmission = false,
  patientMoveCutoffMinutes = 120,
}) {
  const bookings = db.collection("bookings");
  const grants = (a, id) => a.grants.find((g) => g.id === id)?.scopeIds ?? [];
  const canBook = (context, a, scopeId) =>
    bookingAccess(
      context.account.roles,
      grants(a, context.account._id),
      a.scopes.find((s) => s.id === scopeId) && {
        ...a.scopes.find((s) => s.id === scopeId),
        active: true,
      },
    );
  const canView = (context, a, scopeId) => {
    const scope = a.scopes.find((s) => s.id === scopeId);
    return (
      scope?.kind === "clinic" &&
      operationalAccess(context.account.roles, grants(a, context.account._id), {
        ...scope,
        active: true,
      }).view
    );
  };
  function authorize(context, a, scopeId, view = false) {
    if (!(view ? canView(context, a, scopeId) : canBook(context, a, scopeId)))
      throw fail(
        "booking_forbidden",
        "Your current roles and explicit clinic assignment do not permit this booking action.",
        403,
      );
  }
  async function run(token, write, action) {
    return transaction(async (session) => {
      if (write) await guard(session);
      const at = now(),
        context = await authenticated(session, token, at);
      if (context.failure) return context;
      if (!validRoles(context.account.roles))
        throw fail(
          "booking_forbidden",
          "Booking access is not permitted.",
          403,
        );
      return action(
        session,
        context,
        await loadBookingAuthority(db, session),
        at,
      );
    });
  }
  async function audit(session, context, b, action, at, reason) {
    const source =
      action === "confirmed" && b.source === "website"
        ? "website"
        : "staff_app";
    const id = randomUUID();
    await db.collection("booking_changes").insertOne(
      {
        _id: id,
        bookingId: b.id,
        actorId: context.account._id,
        action,
        source,
        occurredAt: at,
        ...(reason ? { reason } : {}),
      },
      { session },
    );
    await appendActivity(db, session, {
      id,
      type: "booking",
      recordId: b.id,
      action,
      source,
      at,
      actor: context.account._id,
    });
    await db.collection("security_events").insertOne(
      {
        _id: randomUUID(),
        targetId: b.id,
        actorId: context.account._id,
        action: `booking_${action}`,
        occurredAt: at,
        outcome: "success",
      },
      { session },
    );
  }
  async function patient(input, session) {
    const p = await db
      .collection("patients")
      .findOne({ _id: uuid(input.patientId) }, { session });
    if (!p) throw fail("patient_missing", "Select an existing patient.", 404);
    if (p.reconciledTo)
      throw fail(
        "patient_stale",
        "Select the patient record kept after reconciliation.",
      );
    if (
      !Number.isSafeInteger(input.patientRevision) ||
      input.patientRevision !== p.revision
    )
      throw fail(
        "patient_stale",
        "The selected patient changed. Search and review the patient again.",
      );
    return p;
  }
  function selected(a, input, at) {
    const date = dateOnly(input.date),
      sourceId = identifier(input.sourceSessionId),
      scopeId = identifier(input.scopeId);
    const s = resolveBookingSessions(a.events, a, date).find(
      (v) => v.sourceSessionId === sourceId && v.scopeId === scopeId,
    );
    if (!s)
      throw fail(
        "booking_unavailable",
        "This session is no longer published or available. Reload sessions.",
      );
    assertBookableTime(s, at);
    return s;
  }
  async function availability(s, session) {
    const confirmed = await bookings.countDocuments(
      {
        datedSessionId: s.id,
        status: "confirmed",
        admissionKind: { $ne: "extra" },
      },
      { session },
    );
    return {
      ...s,
      confirmed,
      remaining:
        s.capacity === null ? null : Math.max(0, s.capacity - confirmed),
    };
  }
  async function patientHistoryIds(p, session) {
    const keptId = p.reconciledTo ?? p._id;
    const historical = await db
      .collection("patients")
      .find({ reconciledTo: keptId }, { session, projection: { _id: 1 } })
      .toArray();
    return [keptId, ...historical.map(({ _id }) => _id)];
  }
  async function overlaps(p, s, session) {
    const patientIds = await patientHistoryIds(p, session);
    return (
      await bookings
        .find(
          {
            patientId: { $in: patientIds },
            date: s.date,
            status: "confirmed",
            datedSessionId: { $ne: s.id },
            startTime: { $lt: s.endTime },
            endTime: { $gt: s.startTime },
          },
          { session },
        )
        .sort({ ordinal: 1 })
        .limit(21)
        .toArray()
    ).map(dto);
  }
  async function admit(
    session,
    context,
    p,
    s,
    input,
    at,
    requestDigest,
    previous,
    websiteMove = false,
  ) {
    const capacity = await availability(s, session);
    if (capacity.remaining === null)
      throw fail(
        "booking_limit_unset",
        "Patient limit is Not configured. An authorized schedule manager must configure it first.",
      );
    if (
      await bookings.findOne(
        {
          datedSessionId: s.id,
          patientId: { $in: await patientHistoryIds(p, session) },
          status: "confirmed",
        },
        { session },
      )
    )
      throw fail(
        "booking_duplicate",
        "This patient already has an active booking in this session.",
      );
    if (!extraAdmission && !capacity.remaining)
      throw fail(
        "booking_full",
        "This session is full. No ordinary booking place remains.",
      );
    const counter = db.collection("booking_state"),
      old = await counter.findOne({ _id: "numbers" }, { session });
    if (
      (!old &&
        (await bookings.findOne({}, { session, projection: { _id: 1 } }))) ||
      (old &&
        (!Number.isSafeInteger(old.next) ||
          old.next < 1 ||
          old.next >= Number.MAX_SAFE_INTEGER))
    )
      throw fail(
        "booking_number_unavailable",
        "Booking numbering requires operator reconciliation.",
        503,
      );
    const number = old?.next ?? 1;
    await counter.updateOne(
      { _id: "numbers" },
      { $set: { next: number + 1 } },
      { session, upsert: true },
    );
    const b = {
      _id: randomUUID(),
      id: undefined,
      ordinal: number,
      bookingNumber: `B-${String(number).padStart(8, "0")}`,
      patientId: p._id,
      patientNumber: p.patientNumber,
      patientName: [p.firstName, p.fatherName, p.lastName].join(" "),
      datedSessionId: s.id,
      sourceSessionId: s.sourceSessionId,
      scopeId: s.scopeId,
      professionalId: s.professionalId,
      professionalName: s.professionalName,
      specialty: s.specialty,
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      scheduleSignature: s.scheduleSignature,
      publicationId: s.publicationId,
      publicationSequence: s.publicationSequence,
      limitAtConfirmation: s.capacity,
      status: "confirmed",
      source: websiteMove ? "website" : source,
      ...(source === "walk_in"
        ? { admissionKind: extraAdmission ? "extra" : "walk_in" }
        : {}),
      actorId: context.account._id,
      createdAt: at,
      idempotencyKey: input.idempotencyKey,
      requestDigest,
      ...(previous ? { rescheduledFrom: previous._id } : {}),
    };
    b.id = b._id;
    await bookings.insertOne(b, { session });
    if (!extraAdmission) await invalidateAvailability(db, session, b.date);
    if (!websiteMove) {
      await audit(session, context, b, "confirmed", at);
      if (!previous)
        await afterWrite?.(session, context, b, "confirmed", at, input);
    }
    return b;
  }
  function assertCancellable(b, at) {
    const clock = beirutClock(at);
    if (
      b.date < clock.date ||
      (b.date === clock.date && b.endTime <= clock.time)
    )
      throw fail(
        "booking_ended",
        "The session has ended; this reserved place cannot be cancelled.",
      );
    if (b.queue)
      throw fail(
        "booking_checked_in",
        "This booking has a recorded queue outcome; cancellation cannot release its reserved place.",
      );
  }
  async function release(
    session,
    context,
    b,
    reason,
    input,
    at,
    websiteMove = false,
    moving = false,
  ) {
    b.status = "cancelled";
    b.cancelledAt = at;
    b.cancelledBy = context.account._id;
    b.cancellationReason = reason;
    await bookings.replaceOne({ _id: b._id }, b, { session });
    await invalidateAvailability(db, session, b.date);
    if (!websiteMove) {
      await audit(session, context, b, "cancelled", at, b.cancellationReason);
      if (!moving)
        await afterWrite?.(session, context, b, "cancelled", at, input);
    }
  }
  const bookingSpecialty = (b, a) =>
    b.specialty ??
    resolveBookingSessions(a.events, a, b.date).find(
      (session) =>
        session.id === b.datedSessionId &&
        session.professionalId === b.professionalId,
    )?.specialty;
  const datedBooking = (b, a) => ({
    ...dto(b),
    specialty: bookingSpecialty(b, a),
  });
  const appointment = (booking) => ({
    bookingId: booking._id,
    bookingNumber: booking.bookingNumber,
    scopeId: booking.scopeId,
    professionalId: booking.professionalId,
    professionalName: booking.professionalName,
    date: booking.date,
    startTime: booking.startTime,
    endTime: booking.endTime,
  });
  async function recordMove(
    session,
    context,
    old,
    replacement,
    at,
    source,
    requestId,
  ) {
    const id = `reschedule:${replacement._id}`;
    await db.collection("booking_changes").insertOne(
      {
        _id: id,
        bookingId: replacement._id,
        patientId: replacement.patientId,
        actorId: context.account._id,
        source,
        ...(source === "staff_ai" ? { confirmedBy: context.account._id } : {}),
        action: "rescheduled",
        occurredAt: at,
        previous: appointment(old),
        current: appointment(replacement),
        ...(requestId ? { requestId } : {}),
      },
      { session },
    );
    await appendActivity(db, session, {
      id,
      type: "booking",
      recordId: replacement._id,
      action: "rescheduled",
      source,
      at,
      actor: context.account._id,
      ...(source === "staff_ai" && { confirmedBy: context.account._id }),
    });
  }

  async function queueMoveNotice(session, row, command, status, at) {
    if (!row?.patient?.phone || !Number.isSafeInteger(row.generation)) return;
    const notices = db.collection("website_request_notices");
    if (status === "committed")
      await notices.updateMany(
        { requestId: row._id, state: { $in: ["pending", "call_required"] } },
        { $set: { supersededAt: at, state: "superseded" } },
        { session },
      );
    await notices.insertOne(
      {
        _id: command.id,
        requestId: row._id,
        scopeId: row.scopeId,
        kind: "reschedule_result",
        version: row.sequence + (status === "committed" ? 1 : 0),
        generation: row.generation,
        state: "pending",
        history: [],
        createdAt: at,
        move: {
          status,
          original: command.original,
          destination: command.destination,
        },
      },
      { session },
    );
  }
  async function processPatientReschedule(command) {
    if (
      !Number.isSafeInteger(patientMoveCutoffMinutes) ||
      patientMoveCutoffMinutes < 0
    )
      throw Error("Invalid patient reschedule cutoff");
    const {
      id,
      bookingId,
      channel,
      expectedVersion,
      original,
      destination,
      expiresAt,
    } = command;
    uuid(id);
    if (
      !/^[a-f0-9]{64}$/.test(bookingId) ||
      !["account", "guest_link"].includes(channel) ||
      !Number.isSafeInteger(expectedVersion) ||
      !Number.isFinite(+new Date(expiresAt))
    )
      throw fail("booking_input", "Invalid move command", 400);
    const signature = bookingDigest([
      bookingId,
      channel,
      expectedVersion,
      original,
      destination,
      new Date(expiresAt).toISOString(),
    ]);
    const receipts = db.collection("reschedule_receipts");
    const replay = (row) => {
      if (row.signature !== signature)
        throw fail(
          "booking_idempotency",
          "This move ID refers to different details.",
        );
      return row.outcome;
    };
    try {
      return await transaction(async (session) => {
        await guard(session);
        const at = now();
        const previous = await receipts.findOne({ _id: id }, { session });
        if (previous) return replay(previous);
        const reject = (code) => {
          throw fail(code, "The requested move is unavailable.");
        };
        if (+at > +new Date(expiresAt)) reject("expired");
        const inbox = db.collection("website_request_inbox");
        const row = await inbox.findOne(
          { _id: bookingId, status: "confirmed", sequence: expectedVersion },
          { session },
        );
        if (!row?.bookingId || row.purgedAt) reject("booking_changed");
        const old = await bookings.findOne(
          { _id: row.bookingId, status: "confirmed" },
          { session },
        );
        if (
          !old ||
          old.queue ||
          old.scopeId !== row.scopeId ||
          [
            "bookingNumber",
            "professionalId",
            "date",
            "startTime",
            "endTime",
          ].some((field) => old[field] !== original[field])
        )
          reject("booking_changed");
        const starts = +beirutEnd(old.date, old.startTime);
        if (starts <= +at || starts - +at < patientMoveCutoffMinutes * 60000)
          reject("expired");
        const a = await loadBookingAuthority(db, session);
        const target = selected(a, destination, at);
        const specialty = bookingSpecialty(old, a);
        if (
          target.scopeId !== old.scopeId ||
          target.professionalId !==
            (destination.professionalId ?? old.professionalId) ||
          (target.professionalId !== old.professionalId &&
            (!specialty || target.specialty !== specialty)) ||
          target.id === old.datedSessionId ||
          target.startTime !== destination.startTime ||
          target.endTime !== destination.endTime
        )
          reject("outside_schedule");
        if (+beirutEnd(target.date, target.startTime) <= +at) reject("expired");
        const p = await db
          .collection("patients")
          .findOne({ _id: old.patientId }, { session });
        if (!p) reject("booking_changed");
        const context = { account: { _id: null } };
        const input = { idempotencyKey: id };
        const replacement = await admit(
          session,
          context,
          p,
          target,
          input,
          at,
          signature,
          old,
          true,
        );
        await release(
          session,
          context,
          old,
          "Rescheduled by patient",
          input,
          at,
          true,
        );
        const selection = {
          ...row.selection,
          scopeId: target.scopeId,
          professionalId: target.professionalId,
          professionalName: target.professionalName,
          specialty: target.specialty,
          sourceSessionId: target.sourceSessionId,
          date: target.date,
          startTime: target.startTime,
          endTime: target.endTime,
        };
        await inbox.updateOne(
          { _id: bookingId, sequence: expectedVersion },
          {
            $set: {
              bookingId: replacement._id,
              bookingReference: replacement.bookingNumber,
              selection,
              endsAt: beirutEnd(target.date, target.endTime),
              expiresAt: new Date(
                +beirutEnd(target.date, target.endTime) + 30 * 86400000,
              ),
              syncedSequence: expectedVersion + 1,
            },
            $inc: { revision: 1, sequence: 1 },
          },
          { session },
        );
        await queueMoveNotice(session, row, command, "committed", at);
        await recordMove(session, context, old, replacement, at, "website", id);
        const outcome = {
          id,
          status: "committed",
          appointment: { ...appointment(replacement), selection },
        };
        await receipts.insertOne(
          { _id: id, signature, outcome, at },
          { session },
        );
        return outcome;
      });
    } catch (error) {
      const reason = {
        expired: "expired",
        booking_changed: "booking_changed",
        outside_schedule: "outside_schedule",
        booking_ended: "expired",
        booking_unavailable: "outside_schedule",
        booking_limit_unset: "availability_unknown",
        booking_full: "slot_taken",
        booking_duplicate: "slot_taken",
      }[error.code];
      if (!reason) throw error;
      return transaction(async (session) => {
        await guard(session);
        const previous = await receipts.findOne({ _id: id }, { session });
        if (previous) return replay(previous);
        const outcome = { id, status: "rejected", reason };
        const row = await db
          .collection("website_request_inbox")
          .findOne({ _id: bookingId }, { session });
        await queueMoveNotice(session, row, command, "rejected", now());
        await receipts.insertOne(
          { _id: id, signature, outcome, at: now() },
          { session },
        );
        return outcome;
      });
    }
  }
  const requestFields = [
    "patientId",
    "patientRevision",
    "date",
    "scopeId",
    "sourceSessionId",
  ];
  function assistantConfirmed(token, filter, includeDate = false) {
    return run(token, false, async (session, context, authority) => {
      const scopeIds = authority.scopes
        .filter((scope) => canView(context, authority, scope.id))
        .map((scope) => scope.id);
      if (!scopeIds.length)
        throw fail(
          "booking_forbidden",
          "Administrator authority or an assigned Clinic is required.",
          403,
        );
      const limit = 12;
      const fields = {
        patientName: 1,
        professionalName: 1,
        startTime: 1,
        endTime: 1,
        ...(includeDate ? { date: 1 } : {}),
      };
      const found = await bookings
        .find(
          { ...filter, status: "confirmed", scopeId: { $in: scopeIds } },
          { session, projection: { _id: 0, ...fields } },
        )
        .sort({ date: 1, startTime: 1, ordinal: 1 })
        .limit(limit + 1)
        .maxTimeMS(2000)
        .toArray();
      return {
        rows: found
          .slice(0, limit)
          .map(
            ({ patientName, professionalName, startTime, endTime, date }) => ({
              patientName,
              professionalName,
              startTime,
              endTime,
              ...(includeDate ? { date } : {}),
            }),
          ),
        hasMore: found.length > limit,
      };
    });
  }
  return {
    processPatientReschedule,
    listConfirmedForDate: (token, requestedDate) =>
      assistantConfirmed(token, { date: dateOnly(requestedDate) }),
    listConfirmedStarting(token, { start, end }) {
      // Booking slots have minute precision. Round up both bounds to keep the end exclusive.
      const minute = (at) =>
        beirutClock(new Date(Math.ceil(+at / 60_000) * 60_000));
      const first = minute(start),
        last = minute(end);
      const filter =
        first.date === last.date
          ? {
              date: first.date,
              startTime: { $gte: first.time, $lt: last.time },
            }
          : {
              $or: [
                { date: first.date, startTime: { $gte: first.time } },
                { date: { $gt: first.date, $lt: last.date } },
                { date: last.date, startTime: { $lt: last.time } },
              ],
            };
      return assistantConfirmed(token, filter, true);
    },
    affected: (token, input) =>
      run(token, false, async (session, context, a) => {
        allowFields(input, ["cursor"]);
        const scopeIds = a.scopes
          .filter((s) => canView(context, a, s.id))
          .map((s) => s.id);
        if (!scopeIds.length)
          throw fail(
            "booking_forbidden",
            "Clinic schedule authority or an explicit clinic assignment is required.",
            403,
          );
        let cursor;
        if (input.cursor !== undefined) {
          if (
            typeof input.cursor !== "string" ||
            !/^\d{4}-\d{2}-\d{2}:B-\d{8,16}$/.test(input.cursor)
          )
            throw fail("booking_input", "Reload affected bookings.", 400);
          cursor = {
            date: input.cursor.slice(0, 10),
            number: input.cursor.slice(11),
          };
        }
        const found = await bookings
          .find(
            {
              status: "confirmed",
              scopeId: { $in: scopeIds },
              ...(cursor
                ? {
                    $or: [
                      { date: { $gt: cursor.date } },
                      {
                        date: cursor.date,
                        ordinal: { $gt: Number(cursor.number.slice(2)) },
                      },
                    ],
                  }
                : {}),
            },
            { session },
          )
          .sort({ date: 1, ordinal: 1 })
          .limit(51)
          .maxTimeMS(2000)
          .toArray();
        return {
          bookings: found.slice(0, 50).map((b) => ({
            ...dto(b),
            canCancel: canBook(context, a, b.scopeId),
          })),
          nextCursor:
            found.length > 50
              ? `${found[49].date}:${found[49].bookingNumber}`
              : null,
        };
      }),
    sessions: (token, input) =>
      run(token, false, async (session, context, a, at) => {
        allowFields(input, ["date"]);
        const date = dateOnly(input.date);
        if (date < beirutClock(at).date)
          throw fail("booking_ended", "Choose today or a future date.");
        const scopes = a.scopes.filter(
          (s) => s.kind === "clinic" && canView(context, a, s.id),
        );
        if (!scopes.length)
          throw fail(
            "booking_forbidden",
            "An explicit clinic assignment or Admin authority is required.",
            403,
          );
        const sessions = [];
        for (const s of resolveBookingSessions(a.events, a, date).filter((v) =>
          scopes.some((scope) => scope.id === v.scopeId),
        )) {
          if (
            date === beirutClock(at).date &&
            s.endTime <= beirutClock(at).time
          )
            continue;
          sessions.push({
            ...(await availability(s, session)),
            canBook: canBook(context, a, s.scopeId),
          });
        }
        return {
          date,
          sessions,
          scopes: scopes.map((s) => ({
            id: s.id,
            name: s.name,
            canBook: canBook(context, a, s.id),
          })),
        };
      }),
    review: (token, input) =>
      run(token, false, async (session, context, a, at) => {
        allowFields(input, requestFields);
        authorize(context, a, input.scopeId);
        const p = await patient(input, session),
          s = selected(a, input, at);
        return {
          session: await availability(s, session),
          patient: {
            id: p._id,
            patientNumber: p.patientNumber,
            revision: p.revision,
            firstName: p.firstName,
            fatherName: p.fatherName,
            lastName: p.lastName,
          },
          overlaps: await overlaps(p, s, session),
        };
      }),
    confirm: (token, input) =>
      run(token, true, async (session, context, a, at) => {
        allowFields(input, [
          ...requestFields,
          "sessionVersion",
          "idempotencyKey",
          "noticeLanguage",
        ]);
        authorize(context, a, input.scopeId);
        uuid(input.idempotencyKey);
        if (
          typeof input.sessionVersion !== "string" ||
          !/^[\da-f]{64}$/.test(input.sessionVersion)
        )
          throw fail(
            "booking_input",
            "Review the selected session before confirming.",
            400,
          );
        const meaningful = Object.fromEntries(
          [
            ...requestFields,
            "sessionVersion",
            ...(input.noticeLanguage !== undefined ? ["noticeLanguage"] : []),
          ].map((k) => [k, input[k]]),
        );
        const requestDigest = bookingDigest(meaningful);
        const prior = await bookings.findOne(
          {
            actorId: context.account._id,
            idempotencyKey: input.idempotencyKey,
          },
          { session },
        );
        if (prior) {
          if (prior.requestDigest !== requestDigest)
            throw fail(
              "booking_idempotency",
              "This confirmation key was used for different booking details. Start a new review.",
            );
          return { booking: dto(prior), replayed: true };
        }
        const p = await patient(input, session),
          s = selected(a, input, at);
        if (input.sessionVersion !== s.version)
          throw fail(
            "booking_stale",
            "The session or patient limit changed. Review availability again.",
          );
        const b = await admit(session, context, p, s, input, at, requestDigest);
        return { booking: dto(b), overlaps: await overlaps(p, s, session) };
      }),
    // Upcoming confirmed bookings this person may change, by name or number.
    upcoming: (token, input) =>
      run(token, false, async (session, context, a, at) => {
        allowFields(input, ["query"]);
        const scopeIds = a.scopes
          .filter((s) => s.kind === "clinic" && canBook(context, a, s.id))
          .map((s) => s.id);
        if (!scopeIds.length)
          throw fail(
            "booking_forbidden",
            "An explicit clinic assignment or Admin authority is required.",
            403,
          );
        const query = typeof input.query === "string" ? input.query.trim() : "";
        if (query.length < 2 || query.length > 80)
          throw fail(
            "booking_input",
            "Enter a patient name, patient number or booking number.",
            400,
          );
        const number = query.toUpperCase();
        const match = /^B-\d{8,16}$/.test(number)
          ? { bookingNumber: number }
          : /^P-\d{8,16}$/.test(number)
            ? { patientNumber: number }
            : {
                $and: query.split(/\s+/).map((word) => ({
                  patientName: {
                    $regex: word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
                    $options: "i",
                  },
                })),
              };
        const clock = beirutClock(at);
        const found = await bookings
          .find(
            {
              ...match,
              status: "confirmed",
              scopeId: { $in: scopeIds },
              date: { $gte: clock.date },
            },
            { session },
          )
          .sort({ date: 1, ordinal: 1 })
          .limit(21)
          .maxTimeMS(2000)
          .toArray();
        const live = found.filter(
          (b) => b.date > clock.date || b.endTime > clock.time,
        );
        return {
          bookings: live
            .slice(0, 20)
            .map((booking) => datedBooking(booking, a)),
          more: found.length > 20,
        };
      }),
    // One transaction: if the new session cannot be confirmed, nothing changes.
    reschedule: (token, input, initiatedIn = "staff_app") =>
      run(token, true, async (session, context, a, at) => {
        allowFields(input, [
          "bookingId",
          "date",
          "scopeId",
          "sourceSessionId",
          "sessionVersion",
          "idempotencyKey",
          "publicReason",
          "noticeLanguage",
        ]);
        if (
          initiatedIn === "staff_ai" &&
          !/^[\da-f]{64}$/.test(input.sessionVersion ?? "")
        )
          throw fail(
            "booking_input",
            "Review the selected session before confirming.",
            400,
          );
        authorize(context, a, input.scopeId);
        uuid(input.idempotencyKey);
        const old = await bookings.findOne(
          { _id: uuid(input.bookingId) },
          { session },
        );
        if (!old) throw fail("booking_missing", "Booking not found.", 404);
        authorize(context, a, old.scopeId);
        const requestDigest = bookingDigest(
          Object.fromEntries(
            [
              "bookingId",
              "date",
              "scopeId",
              "sourceSessionId",
              "sessionVersion",
            ].map((k) => [k, input[k]]),
          ),
        );
        const prior = await bookings.findOne(
          {
            actorId: context.account._id,
            idempotencyKey: input.idempotencyKey,
          },
          { session },
        );
        if (prior) {
          if (prior.requestDigest !== requestDigest)
            throw fail(
              "booking_idempotency",
              "This confirmation key was used for different booking details. Start a new review.",
            );
          return { booking: dto(prior), previous: dto(old), replayed: true };
        }
        if (old.status !== "confirmed")
          throw fail(
            "booking_stale",
            "This booking is no longer active. Search for it again.",
          );
        assertCancellable(old, at);
        const p = await db
          .collection("patients")
          .findOne({ _id: old.patientId }, { session });
        if (!p)
          throw fail("patient_missing", "Select an existing patient.", 404);
        const s = selected(a, input, at);
        const specialty = bookingSpecialty(old, a);
        if (
          s.professionalId !== old.professionalId &&
          (!specialty || specialty !== s.specialty)
        )
          throw fail(
            "booking_specialty",
            "Choose a clinician in the same specialty.",
          );
        if (s.id === old.datedSessionId)
          throw fail("booking_input", "Choose a different session.", 400);
        if (input.sessionVersion !== s.version)
          throw fail(
            "booking_stale",
            "The session or patient limit changed. Review availability again.",
          );
        const b = await admit(
          session,
          context,
          p,
          s,
          input,
          at,
          requestDigest,
          old,
        );
        await release(
          session,
          context,
          old,
          `Rescheduled to ${s.date} ${s.startTime}`,
          input,
          at,
          false,
          true,
        );
        await afterWrite?.(session, context, b, "rescheduled", at, input, old);
        await recordMove(session, context, old, b, at, initiatedIn);
        return { booking: dto(b), previous: dto(old) };
      }),
    list: (token, input) =>
      run(token, false, async (session, context, a) => {
        allowFields(input, ["date", "scopeId", "cursor", "bookingId"]);
        const date = dateOnly(input.date),
          scopeId = identifier(input.scopeId);
        authorize(context, a, scopeId, true);
        if (
          input.cursor !== undefined &&
          (typeof input.cursor !== "string" ||
            !/^B-\d{8,16}$/.test(input.cursor))
        )
          throw fail("booking_input", "Reload the booking list.", 400);
        const found = await bookings
          .find(
            {
              date,
              scopeId,
              ...(input.bookingId ? { _id: uuid(input.bookingId) } : {}),
              ...(input.cursor
                ? { ordinal: { $gt: Number(input.cursor.slice(2)) } }
                : {}),
            },
            { session },
          )
          .sort({ ordinal: 1 })
          .limit(51)
          .maxTimeMS(2000)
          .toArray();
        return {
          bookings: found
            .slice(0, 50)
            .map((booking) => datedBooking(booking, a)),
          nextCursor: found.length > 50 ? found[49].bookingNumber : null,
          canCancel: canBook(context, a, scopeId),
        };
      }),
    cancel: (token, input) =>
      run(token, true, async (session, context, a, at) => {
        allowFields(input, ["bookingId", "reason", "publicReason"]);
        const b = await bookings.findOne(
          { _id: uuid(input.bookingId) },
          { session },
        );
        if (!b) throw fail("booking_missing", "Booking not found.", 404);
        authorize(context, a, b.scopeId);
        if (
          typeof input.reason !== "string" ||
          !input.reason.trim() ||
          input.reason.trim().length > 240
        )
          throw fail(
            "booking_input",
            "Enter a short cancellation reason (up to 240 characters).",
            400,
          );
        if (b.status === "cancelled")
          return { booking: dto(b), replayed: true };
        assertCancellable(b, at);
        await release(session, context, b, input.reason.trim(), input, at);
        return { booking: dto(b) };
      }),
  };
}
