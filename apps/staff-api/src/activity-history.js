import { verifyActivity } from "./activity-ledger.js";
export function activityScope(roles, grants) {
  const admin = roles.includes("Admin");
  return {
    admin,
    clinics: roles.some((role) =>
      ["Receptionist", "Clinic Admin"].includes(role),
    )
      ? grants.filter((id) => id.startsWith("clinic:"))
      : [],
    lab: admin || roles.includes("Lab Admin"),
  };
}

function row(entry) {
  return [
    entry.recordId,
    entry.type,
    entry.action,
    entry.source,
    entry.actor,
    entry.at,
  ];
}
export function activityCsv(items) {
  const encode = (value) => {
    const text = String(value ?? "");
    return (
      '"' +
      (/^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(text) ? "'" : "") +
      text.replaceAll('"', '""') +
      '"'
    );
  };
  return [
    [
      "Record",
      "Type",
      "Action",
      "Source",
      "Actor",
      "Beirut activity (UTC timestamp)",
    ],
    ...items.map(row),
  ]
    .map((cells) => cells.map(encode).join(","))
    .join("\r\n");
}

export async function readActivity(db, session, account, input) {
  const { recordId, query = "", source, action, range } = input;
  const grant = await db
    .collection("operational_grants")
    .findOne({ _id: account._id }, { session });
  const scope = activityScope(account.roles, grant?.scopeIds ?? []);
  const filter = scope.admin ? {} : { scopeId: { $in: scope.clinics } };
  const bookings = await db
    .collection("bookings")
    .find(
      { ...filter, ...(recordId ? { _id: recordId } : {}) },
      {
        session,
        projection: { bookingNumber: 1, patientName: 1, date: 1, scopeId: 1 },
      },
    )
    .sort({ ordinal: -1 })
    .limit(100)
    .toArray();
  const byId = new Map(bookings.map((booking) => [booking._id, booking]));
  const changes = await db
    .collection("booking_changes")
    .find(
      { bookingId: { $in: [...byId.keys()] } },
      {
        session,
        projection: {
          bookingId: 1,
          actorId: 1,
          confirmedBy: 1,
          action: 1,
          source: 1,
          occurredAt: 1,
          previous: 1,
          current: 1,
        },
      },
    )
    .sort({ occurredAt: -1 })
    .limit(250)
    .toArray();
  const mask = (name) =>
    name
      ?.split(/\s+/)
      .map((word) => word.slice(0, 1) + "•••••")
      .join(" ");
  const items = changes.map((entry) => {
    const booking = byId.get(entry.bookingId);
    const slot = (value) =>
      value &&
      [value.date, value.startTime, value.endTime, value.professionalName].join(
        " · ",
      );
    return {
      id: entry._id,
      recordId: entry.bookingId,
      reference: booking.bookingNumber,
      type: "booking",
      patientDisplay: scope.admin
        ? mask(booking.patientName)
        : booking.patientName,
      actor: entry.actorId,
      ...(entry.confirmedBy ? { confirmedBy: entry.confirmedBy } : {}),
      action: entry.action,
      source: entry.source ?? (entry.actorId ? "staff_app" : "system"),
      at: entry.occurredAt,
      target: {
        view: "bookings",
        recordId: entry.bookingId,
        date: booking.date,
        scopeId: booking.scopeId,
      },
      before: slot(entry.previous),
      after: slot(entry.current),
    };
  });
  if ((!source || source === "website") && (!action || action === "created")) {
    const requests = await db
      .collection("website_request_inbox")
      .find(
        {
          ...filter,
          source: { $ne: "phone" },
          purgedAt: { $exists: false },
          ...(recordId && { _id: recordId }),
        },
        {
          session,
          projection: {
            createdAt: 1,
            reference: 1,
            "patient.firstName": 1,
            "patient.lastName": 1,
          },
        },
      )
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();
    for (const request of requests) {
      const name = [request.patient?.firstName, request.patient?.lastName]
        .filter(Boolean)
        .join(" ");
      items.push({
        id: "website:" + request._id,
        recordId: request._id,
        reference: request.reference,
        type: "booking",
        patientDisplay: scope.admin ? mask(name) : name,
        actor: null,
        action: "created",
        source: "website",
        at: request.createdAt,
        target: { view: "requests", requestId: request._id },
      });
    }
  }
  if (scope.lab) {
    const orders = await db
      .collection("lab_orders")
      .find(recordId ? { _id: recordId } : {}, {
        session,
        projection: { history: 1, patientName: 1 },
      })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();
    for (const order of orders)
      for (const [index, event] of (order.history ?? []).entries()) {
        if (!event.at || !event.action) continue;
        items.push({
          id: order._id + ":" + index,
          recordId: order._id,
          reference: "LAB-" + order._id,
          type: "lab_order",
          patientDisplay: scope.admin
            ? mask(order.patientName)
            : order.patientName,
          actor: event.actor ?? null,
          action: event.action,
          source: event.actor ? "staff_app" : "system",
          at: event.at,
          target: { view: "lab", recordId: order._id },
        });
      }
  }
  const actorIds = [
    ...new Set(
      items
        .flatMap(({ actor, confirmedBy }) => [actor, confirmedBy])
        .filter(Boolean),
    ),
  ];
  if (actorIds.length) {
    const staff = await db
      .collection("staff_profiles")
      .find(
        { accountId: { $in: actorIds } },
        { session, projection: { accountId: 1, firstName: 1, lastName: 1 } },
      )
      .toArray();
    const names = new Map(
      staff.map((p) => [
        p.accountId,
        [p.firstName, p.lastName].filter(Boolean).join(" "),
      ]),
    );
    for (const item of items) {
      if (names.has(item.actor)) item.actorName = names.get(item.actor);
      if (names.has(item.confirmedBy))
        item.confirmedByName = names.get(item.confirmedBy);
    }
  }
  const q = query.trim().toLowerCase();
  const beirutDay = (date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(date);
  const today = beirutDay(new Date());
  const duration = { "7d": 7, "14d": 14, "30d": 30 }[range];
  const since = duration
    ? new Date(Date.parse(today) - (duration - 1) * 86400000)
        .toISOString()
        .slice(0, 10)
    : null;
  return items
    .filter(
      (item) =>
        (!source || item.source === source) &&
        (!action || item.action === action) &&
        (range === "today"
          ? beirutDay(new Date(item.at)) === today
          : since
            ? beirutDay(new Date(item.at)) >= since
            : true) &&
        (!q ||
          [
            item.reference,
            item.actor,
            item.actorName,
            item.patientDisplay,
          ].some((value) =>
            String(value ?? "")
              .toLowerCase()
              .includes(q),
          )),
    )
    .sort((a, b) => +new Date(b.at) - +new Date(a.at))
    .slice(0, 100);
}

export async function auditActivityIntegrity(db, session) {
  const records = db.collection("activity_events").find({}, { session });
  let checked = 0;
  let damaged = 0;
  for await (const event of records.limit(10001)) {
    if (checked === 10000)
      return {
        checked,
        damaged,
        complete: false,
        protectedStorage: Boolean(db.activityStorageProtected),
      };
    checked++;
    if (!verifyActivity(event)) damaged++;
  }
  return {
    checked,
    damaged,
    complete: true,
    protectedStorage: Boolean(db.activityStorageProtected),
  };
}
