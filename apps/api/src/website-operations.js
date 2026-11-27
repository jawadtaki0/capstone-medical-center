import { verifyOperationsAccess } from "../../../shared/operations-access.mjs";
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
      } = await read();
      return res.json({
        queue: { count, oldest, staff, durationMs },
        totals,
        recent,
      });
    } catch {
      return res.status(503).json({ error: "operations_unavailable" });
    }
  };
}
