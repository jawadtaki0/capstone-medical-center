import { createHash } from "node:crypto";
import { requestFail } from "../../../shared/website-request-contract.mjs";

const active = { active: true };
const pending = ["queued", "in_flight"];
const order = { createdAt: 1, _id: 1 };

export function createRescheduleQueue({
  db,
  clock = () => new Date(),
  transact,
  onOutcome,
  onExpiry,
}) {
  const requests = db.collection("reschedule_requests");
  const connection = () => db.collection("website_request_state");
  const presenceId = "reschedule-bridge-presence";
  const digest = ({
    bookingId,
    expectedVersion,
    original,
    destination,
    channel,
  }) =>
    createHash("sha256")
      .update(
        JSON.stringify([
          bookingId,
          expectedVersion,
          original,
          destination,
          channel,
        ]),
      )
      .digest("hex");
  const publicJob = ({ _id, digest: _digest, active: _active, ...rest }) => ({
    id: _id,
    ...rest,
  });
  return {
    async ensureIndexes() {
      await requests.createIndex(
        { bookingId: 1 },
        { unique: true, partialFilterExpression: active },
      );
      await requests.createIndex({ active: 1, ...order });
      await requests.createIndex({ bookingId: 1, createdAt: -1 });
      await requests.createIndex({ status: 1, expiresAt: 1 });
    },
    async submit(input, session) {
      const { id, ...rest } = input;
      const signature = digest(rest);
      const row = {
        ...rest,
        _id: id,
        digest: signature,
        status: "queued",
        active: true,
        createdAt: clock(),
      };
      try {
        await requests.insertOne(row, { session });
      } catch (error) {
        if (session || error.code !== 11000) throw error;
        const prior = await requests.findOne({ _id: id });
        if (prior?.digest === signature) return publicJob(prior);
        if (prior)
          throw requestFail(
            "reschedule_id_conflict",
            "This request ID refers to another move.",
            409,
          );
        throw requestFail(
          "reschedule_pending",
          "A change is already pending for this booking.",
          409,
        );
      }
      return publicJob(row);
    },
    async hasPending(bookingId, session) {
      return Boolean(
        await requests.findOne(
          {
            bookingId,
            active: true,
            $or: [
              { status: "in_flight" },
              { status: "queued", expiresAt: { $gte: clock() } },
            ],
          },
          { session, projection: { _id: 1 } },
        ),
      );
    },
    async get(bookingId, id, session) {
      const row = await requests.findOne(
        { bookingId, ...(id ? { _id: id } : {}) },
        { sort: { createdAt: -1, _id: -1 }, session },
      );
      return row ? publicJob(row) : null;
    },
    async nextExpiry() {
      const first = await requests.findOne(
        { status: "queued" },
        { sort: { expiresAt: 1 }, projection: { expiresAt: 1 } },
      );
      return first?.expiresAt ?? null;
    },
    async expireQueued() {
      const cutoff = clock();
      const expired = { status: "queued", expiresAt: { $lt: cutoff } };
      const ids = await requests
        .find(expired, { projection: { _id: 1 } })
        .sort(order)
        .limit(25)
        .toArray();
      for (const { _id } of ids) {
        const apply = async (session) => {
          const row = await requests.findOne({ _id, ...expired }, { session });
          if (!row) return false;
          const fields = {
            status: "rejected",
            reason: "expired",
            active: false,
            completedAt: cutoff,
            staffNoticePending: true,
          };
          if (onOutcome) await onOutcome(row, fields, session);
          return (
            (
              await requests.updateOne(
                { _id, ...expired },
                { $set: fields },
                { session },
              )
            ).matchedCount === 1
          );
        };
        if (await (transact ? transact(apply) : apply())) await onExpiry?.(_id);
      }
    },
    async dispatchNext() {
      await this.expireQueued();
      const row = await requests.findOneAndUpdate(
        {
          $or: [
            { ...active, status: { $in: pending } },
            { staffNoticePending: true },
          ],
        },
        [
          {
            $set: {
              status: {
                $cond: ["$staffNoticePending", "rejected", "in_flight"],
              },
              dispatchedAt: clock(),
            },
          },
        ],
        { sort: order, returnDocument: "after" },
      );
      return row ? publicJob(row) : null;
    },
    async finish(outcome) {
      if (!["committed", "rejected"].includes(outcome.status))
        throw Error("Invalid move outcome");
      const apply = async (session) => {
        const options = { session };
        const current = await requests.findOne({ _id: outcome.id }, options);
        if (current?.staffNoticePending) {
          if (outcome.status !== "rejected" || outcome.reason !== "expired")
            throw Error("Invalid expiry receipt");
          await requests.updateOne(
            { _id: outcome.id, staffNoticePending: true },
            { $unset: { staffNoticePending: "" } },
            options,
          );
          return false;
        }
        if (!current || current.status !== "in_flight") return false;
        const fields = {
          status: outcome.status,
          active: false,
          completedAt: clock(),
          staffOutcome: true,
          ...(outcome.status === "committed"
            ? { appointment: outcome.appointment }
            : { reason: outcome.reason }),
        };
        if (onOutcome) await onOutcome(current, fields, session);
        return (
          (
            await requests.updateOne(
              { _id: outcome.id, status: "in_flight" },
              { $set: fields },
              options,
            )
          ).matchedCount === 1
        );
      };
      return transact ? transact(apply) : apply();
    },
    async readPresence() {
      return connection().findOne({ _id: presenceId });
    },
    async observePresence(at, offlineSince) {
      await connection().updateOne(
        { _id: presenceId },
        {
          $max: { lastObserved: at },
          $set: { offlineSince },
        },
        { upsert: true },
      );
    },
    async status() {
      await this.expireQueued();
      const oldest = await requests.findOne(active, {
        sort: order,
        projection: { createdAt: 1 },
      });
      return {
        count: await requests.countDocuments(active),
        oldest: oldest?.createdAt ?? null,
      };
    },
  };
}
