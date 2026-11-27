export function activityHandoff(value) {
  if (typeof value !== "string") return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    url.protocol !== "cedar-staff:" ||
    url.host !== "activity" ||
    url.pathname ||
    url.hash ||
    url.username ||
    url.password ||
    [...url.searchParams.keys()].length !== 3 ||
    url.searchParams.get("src") !== "web"
  )
    return null;
  const action = url.searchParams.get("action");
  const range = url.searchParams.get("range");
  if (
    !["created", "cancelled", "rescheduled"].includes(action) ||
    !["today", "7d", "14d", "30d"].includes(range)
  )
    return null;
  return { source: "website", action, range };
}

export function activityLink(action, range) {
  const url =
    "cedar-staff://activity?" +
    new URLSearchParams({ src: "web", action, range });
  return activityHandoff(url) ? url : null;
}

export function acceptActivityLink(args) {
  for (const arg of args) {
    const filters = activityHandoff(arg);
    if (filters) return activityLink(filters.action, filters.range);
  }
  return null;
}
