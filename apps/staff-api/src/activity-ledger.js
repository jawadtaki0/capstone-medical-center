import { createHash } from "node:crypto";

export const activityPrivileges = (db) => [
  { resource: { db, collection: "events" }, actions: ["find", "insert"] },
];
const checksum = ({
  _id,
  type,
  recordId,
  action,
  source,
  at,
  actor,
  confirmedBy,
}) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        _id,
        type,
        recordId,
        action,
        source,
        at,
        actor,
        confirmedBy,
      ]),
    )
    .digest("hex");

export function verifyActivity(event) {
  return typeof event?.digest === "string" && event.digest === checksum(event);
}
export async function appendActivity(
  db,
  session,
  { id, type, recordId, action, source, at, actor, confirmedBy },
) {
  if (source === "staff_ai" && (!confirmedBy || confirmedBy !== actor))
    throw Error("Staff AI activity requires its authenticated confirmer");
  const row = {
    _id: id,
    type,
    recordId,
    action,
    source,
    at,
    actor: actor ?? null,
    confirmedBy: confirmedBy ?? null,
  };
  await db
    .collection("activity_events")
    .insertOne({ ...row, digest: checksum(row) }, { session });
}

export function withActivityLedger(db, ledgerDb) {
  return new Proxy(db, {
    get(target, property) {
      if (property === "activityStorageProtected") return Boolean(ledgerDb);
      if (property === "collection")
        return (name, options) =>
          name === "activity_events" && ledgerDb
            ? ledgerDb.collection("events", options)
            : target.collection(name, options);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
