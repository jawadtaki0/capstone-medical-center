import { beirutToday } from "./scheduleDate.js";

export function validSchedule(schedule, date) {
  return (
    schedule?.timeZone === "Asia/Beirut" &&
    schedule.date === date &&
    ["published", "unpublished"].includes(schedule.publicationStatus) &&
    Array.isArray(schedule.doctorSessions) &&
    Array.isArray(schedule.specialistSessions) &&
    Array.isArray(schedule.otherServices)
  );
}

export function publishedScheduleCopy(
  copy,
  date = beirutToday(),
  now = Date.now(),
) {
  const captured = Date.parse(copy?.capturedAt);
  const schedule = copy?.days?.[date];
  if (
    !Number.isFinite(captured) ||
    captured > now ||
    now - captured > 7 * 24 * 60 * 60_000 ||
    schedule?.publicationStatus !== "published" ||
    !validSchedule(schedule, date)
  )
    return null;
  return { schedule, capturedAt: copy.capturedAt };
}
