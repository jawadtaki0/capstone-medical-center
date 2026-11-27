import { verifyOperationsAccess } from "../../../shared/operations-access.mjs";
const outcomes = new Set(["committed", "rejected", "cancelled"]);

export function websiteOperationsHandler(enrollment, read, clock = Date.now) {
  return async (req, res) => {
    const access =
      req.headers.authorization?.startsWith("Bearer ") &&
      req.headers.authorization.slice(7);
    if (!verifyOperationsAccess(access, enrollment, clock()))
      return res.status(403).json({ error: "administrator_required" });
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
      } = await read();
      return res.json({
        queue: { count, oldest, staff, durationMs },
        totals: totals
          .filter(({ status }) => outcomes.has(status))
          .map(({ status, count }) => ({ status, count })),
        recent: recent
          .filter(({ status }) => outcomes.has(status))
          .map(({ status, completedAt }) => ({ status, completedAt })),
        trend: trend.map(({ date, count }) => ({ date, count })),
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
