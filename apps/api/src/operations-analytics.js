const beirut = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Beirut",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});
const categories = {
  request: "requests",
  cancel: "cancellations",
  reschedule: "reschedules",
  email_failed: "emailFailures",
};
const bucket = (at) => {
  const parts = Object.fromEntries(
    beirut.formatToParts(at).map(({ type, value }) => [type, value]),
  );
  return {
    date: parts.year + "-" + parts.month + "-" + parts.day,
    hour: Number(parts.hour),
  };
};

export function operationsAnalytics(events, range, now, observation) {
  const { date: today, hour: currentHour } = bucket(now);
  const offset = (days) =>
    new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10);
  const daily = Array.from({ length: range * 2 }, (_, index) => ({
    date: offset(index + 1 - range * 2),
    requests: 0,
    cancellations: 0,
    reschedules: 0,
    emailFailures: 0,
  }));
  const days = new Map(daily.map((day) => [day.date, day]));
  const hourly = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    today: hour <= currentHour ? 0 : null,
    lastWeek: 0,
  }));
  const hourlyRequests = hourly.map((entry) => ({ ...entry }));
  const heatmap = Array.from({ length: 7 }, (_, weekday) =>
    Array.from({ length: 11 }, (_, index) => ({
      weekday,
      hour: index + 8,
      count: 0,
    })),
  ).flat();
  const reasons = new Map();
  const live = [];
  const lastWeek = offset(-7);
  for (const event of events) {
    if (
      !Object.hasOwn(categories, event.kind) ||
      !Number.isFinite(+event.at) ||
      +event.at > +now
    )
      continue;
    const { date, hour } = bucket(event.at);
    if (!days.has(date)) continue;
    days.get(date)[categories[event.kind]]++;
    if (event.kind !== "email_failed") {
      if (date === today) hourly[hour].today++;
      if (date === lastWeek) hourly[hour].lastWeek++;
      if (event.kind === "request") {
        if (date === today) hourlyRequests[hour].today++;
        if (date === lastWeek) hourlyRequests[hour].lastWeek++;
      }
      if (
        event.kind === "request" &&
        date >= offset(1 - range) &&
        hour >= 8 &&
        hour <= 18
      )
        heatmap[((new Date(date).getUTCDay() + 6) % 7) * 11 + hour - 8].count++;
      if (event.kind === "cancel" && date >= offset(1 - range)) {
        const key = [
          "patient_request",
          "doctor_unavailable",
          "duplicate",
          "schedule_clash",
        ].includes(event.reason)
          ? event.reason
          : "other";
        reasons.set(key, (reasons.get(key) ?? 0) + 1);
      }
    }
    live.push({ kind: event.kind, at: event.at });
  }
  const current = daily.slice(range);
  const kpis = Object.fromEntries(
    Object.values(categories).map((key) => [
      key,
      {
        value: current.reduce((sum, day) => sum + day[key], 0),
        previous: daily.slice(0, range).reduce((sum, day) => sum + day[key], 0),
        series: current.map((day) => day[key]),
      },
    ]),
  );
  return {
    range,
    generatedAt: now,
    kpis,
    todayKpis: Object.fromEntries(
      Object.keys(kpis).map((key) => [
        key,
        {
          value: days.get(today)[key],
          previous: days.get(lastWeek)[key],
          series: current.slice(-7).map((day) => day[key]),
        },
      ]),
    ),
    daily: current,
    hourly,
    hourlyRequests,
    heatmap,
    cancellationReasons: Array.from(reasons, ([key, count]) => ({
      key,
      count,
    })),
    recent: live.sort((a, b) => +b.at - +a.at).slice(0, 20),
    uptime: Array.from({ length: 30 }, (_, index) => ({
      date: offset(index - 29),
      state:
        index === 29
          ? ({ online: "online", offline: "offline" }[observation] ?? "unknown")
          : "unknown",
    })),
  };
}

export async function readOperationEvents(db, range, until) {
  const since = new Date(+until - (range * 2 + 1) * 86400000);
  const project = (kind, field, state = {}, reason) => [
    { $match: { ...state, [field]: { $gte: since, $lte: until } } },
    {
      $project: {
        _id: 0,
        kind: { $literal: kind },
        at: "$" + field,
        ...(reason && { reason }),
      },
    },
  ];
  const booking = db.collection("website_requests");
  const jobs = db.collection("reschedule_requests");
  const feeds = await Promise.all([
    booking.aggregate(project("request", "createdAt")).toArray(),
    booking
      .aggregate([
        { $match: { "events.at": { $gte: since, $lte: until } } },
        { $unwind: "$events" },
        ...project(
          "cancel",
          "events.at",
          { "events.status": { $in: ["cancelled", "cancelled_by_patient"] } },
          {
            $cond: [
              { $eq: ["$events.status", "cancelled_by_patient"] },
              "patient_request",
              "$events.reason",
            ],
          },
        ),
      ])
      .toArray(),
    jobs
      .aggregate(project("reschedule", "completedAt", { status: "committed" }))
      .toArray(),
    jobs
      .aggregate(
        project("email_failed", "emailCompletedAt", { emailState: "failed" }),
      )
      .toArray(),
    booking
      .aggregate(
        project("email_failed", "cancellationEmailCompletedAt", {
          cancellationEmailState: "failed",
        }),
      )
      .toArray(),
    db
      .collection("hosted_lab_reports")
      .aggregate(
        project("email_failed", "emailCompletedAt", { emailStatus: "failed" }),
      )
      .toArray(),
  ]);
  return feeds.flat();
}
