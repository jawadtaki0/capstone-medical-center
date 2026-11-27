import { operationsAccessClaim } from "../../../shared/operations-access.mjs";
const outcomes = new Set(["committed", "rejected", "cancelled"]);

export function websiteOperationsHandler(
  enrollment,
  read,
  clock = Date.now,
  retry,
) {
  return async (req, res) => {
    const access =
      req.headers.authorization?.startsWith("Bearer ") &&
      req.headers.authorization.slice(7);
    const admin = operationsAccessClaim(access, enrollment, clock());
    if (!admin)
      return res.status(403).json({ error: "administrator_required" });
    if (req.method === "POST") {
      if (!admin.actor || !retry)
        return res.status(403).json({ error: "administrator_required" });
      if (
        !req.body ||
        Object.keys(req.body).length !== 1 ||
        typeof req.body.retry !== "string"
      )
        return res.status(400).json({ error: "invalid_retry" });
      try {
        return (await retry(req.body.retry, admin.actor))
          ? res.status(202).json({ queued: true })
          : res.status(409).json({ error: "delivery_not_retryable" });
      } catch {
        return res.status(503).json({ error: "operations_unavailable" });
      }
    }
    const range = Number(req.query?.range ?? 7);
    if (![7, 14, 30].includes(range))
      return res.status(400).json({ error: "invalid_range" });
    try {
      const {
        count,
        oldest,
        staff,
        durationMs,
        totals = [],
        recent = [],
        emailFailures,
        lastSuccessfulAt,
        trend = [],
        analytics,
        failedEmails = [],
      } = await read(range);
      return res.json({
        queue: { count, oldest, staff, durationMs },
        totals: totals
          .filter(({ status }) => outcomes.has(status))
          .map(({ status, count }) => ({ status, count })),
        recent: recent
          .filter(({ status }) => outcomes.has(status))
          .map(({ status, completedAt }) => ({ status, completedAt })),
        trend: trend.map(({ date, count }) => ({ date, count })),
        ...(analytics && { analytics }),
        failedEmails: failedEmails.map(
          ({ at, template, state, retry, recipientMasked }) => ({
            at,
            template,
            state,
            ...(recipientMasked && { recipientMasked }),
            ...(retry && { retry }),
          }),
        ),
        health: {
          email:
            emailFailures == null
              ? "unknown"
              : emailFailures > 2
                ? "alert"
                : "observed",
          staffSync:
            oldest &&
            clock() -
              Math.max(
                +new Date(oldest),
                lastSuccessfulAt ? +new Date(lastSuccessfulAt) : 0,
              ) >
              600_000
              ? "delayed"
              : lastSuccessfulAt
                ? "observed"
                : "unknown",
        },
      });
    } catch {
      return res.status(503).json({ error: "operations_unavailable" });
    }
  };
}
