import { patientRescheduleMessage } from "../../../shared/patient-reschedule-message.mjs";
import { createRescheduleQueue } from "./reschedule-queue.js";
import { createRescheduleDispatcher } from "./reschedule-dispatcher.js";
import { requestTransaction } from "../../../shared/website-request-security.mjs";
import { beirutEnd } from "../../../shared/website-request-contract.mjs";

export async function createRescheduleBinding(
  db,
  client,
  { deliver, contact, clock } = {},
) {
  const rescheduleQueue = createRescheduleQueue({
    db,
    clock,
    onExpiry: sendOutcome,
    transact: (action) => requestTransaction(client, action),
    onOutcome: async (job, outcome, session) => {
      const requests = db.collection("website_requests");
      const row = await requests.findOne({ _id: job.bookingId }, { session });
      if (deliver && row?.owner) {
        outcome.emailState = "pending";
      }
      if (outcome.status !== "committed") return;
      const { appointment } = outcome;
      const { selection } = appointment;
      if (
        !/^B-\d{8,16}$/.test(appointment.bookingNumber) ||
        ["date", "scopeId", "sourceSessionId", "startTime", "endTime"].some(
          (field) => selection[field] !== job.destination[field],
        ) ||
        selection.professionalId !==
          (job.destination.professionalId ?? job.original.professionalId)
      )
        throw Error("Move outcome is inconsistent");
      const endsAt = beirutEnd(selection.date, selection.endTime);
      const applied = await requests.updateOne(
        {
          _id: job.bookingId,
          status: "confirmed",
          publicVersion: job.expectedVersion,
        },
        {
          $set: {
            selection,
            bookingReference: appointment.bookingNumber,
            endsAt,
            expiresAt: new Date(+endsAt + 30 * 86400000),
          },
          $inc: { publicVersion: 1 },
          $push: {
            events: { status: "confirmed", at: outcome.completedAt },
          },
        },
        { session },
      );
      if (applied.matchedCount !== 1)
        throw Error("Move outcome requires reconciliation");
    },
  });
  const jobs = db.collection("reschedule_requests");
  async function sendOutcome(id) {
    if (!deliver) return;
    const job = await jobs.findOneAndUpdate(
      { _id: id, emailState: "pending" },
      { $set: { emailState: "sending", emailStartedAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!job) return;
    let state = "skipped";
    try {
      const row = await db
        .collection("website_requests")
        .findOne({ _id: job.bookingId ?? job.noticeRequestId });
      if (row?.owner) {
        const account = await db.collection("patient_accounts").findOne({
          _id: row.owner.accountId,
          emailVerifiedAt: { $type: "date" },
        });
        if (
          account?.email &&
          account.profiles?.some(
            (profile) =>
              profile.id === row.owner.profileId && !profile.revokedAt,
          )
        ) {
          const { subject, text } = patientRescheduleMessage(
            { ...job, contact },
            row.language,
          );
          await deliver({
            to: account.email,
            purpose:
              job.status === "cancelled"
                ? "booking-cancellation"
                : "booking-reschedule",
            subject,
            message: text,
          });
          state = "sent";
        }
      }
    } catch (error) {
      state =
        /^http_4[0-9]{2}$/.test(error.deliveryReason ?? "") &&
        error.deliveryReason !== "http_408"
          ? "failed"
          : "unknown";
    }
    await jobs.updateOne(
      { _id: id, emailState: "sending" },
      {
        $set: { emailState: state, emailCompletedAt: new Date() },
        $unset: { emailStartedAt: "" },
      },
    );
  }
  async function recoverMail() {
    if (!deliver) return;
    const pending = await jobs
      .find({ emailState: "pending" }, { projection: { _id: 1 } })
      .sort({ completedAt: 1, _id: 1 })
      .limit(25)
      .toArray();
    for (const job of pending) await sendOutcome(job._id);
  }
  await rescheduleQueue.ensureIndexes();
  const dispatcher = createRescheduleDispatcher(
    rescheduleQueue,
    clock,
    sendOutcome,
    recoverMail,
  );
  await dispatcher.wake();
  void recoverMail().catch(() => {});
  return {
    async recordStaffMoveEmail(row, event, session) {
      if (!deliver || !row.owner) return;
      const { original = row.selection, destination } = event.move ?? {};
      await jobs.insertOne(
        {
          _id: `staff:${row._id}:${event.sequence}`,
          noticeRequestId: row._id,
          staffOutcome: true,
          status: event.move ? "committed" : "cancelled",
          initiatedBy: "staff",
          original,
          destination,
          emailState: "pending",
          completedAt: new Date(event.at),
        },
        { session },
      );
    },
    sendRescheduleOutcome: sendOutcome,
    rescheduleQueue,
    rescheduleDispatcher: dispatcher,
  };
}
