import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const lifetime = 5 * 60_000;
const sign = (content, { installation, key }) =>
  createHmac("sha256", key)
    .update(
      JSON.stringify(["cedar-website-operations-v1", installation, content]),
    )
    .digest("base64url");

export function issueOperationsAccess(
  roles,
  enrollment,
  now = Date.now(),
  actor,
) {
  if (!roles.includes("Admin"))
    throw Object.assign(Error("Administrator access required."), {
      code: "permission_denied",
      status: 403,
    });
  if (!enrollment)
    throw Object.assign(Error("Website Operations access is not configured."), {
      code: "operations_unavailable",
      status: 503,
    });
  const claim =
    actor && /^(?:(?:account|synthetic):)?[\da-f-]{36}$/iu.test(actor)
      ? "." + actor
      : "";
  const body =
    now + lifetime + "." + randomBytes(18).toString("base64url") + claim;
  return body + "." + sign(body, enrollment);
}
export function operationsAccessClaim(token, enrollment, now = Date.now()) {
  if (!enrollment || typeof token !== "string") return null;
  const fields =
    /^(\d{13})\.([A-Za-z0-9_-]{24})(?:\.((?:(?:account|synthetic):)?[a-f\d-]{36}))?\.([A-Za-z0-9_-]{43})$/iu.exec(
      token,
    );
  if (!fields || +fields[1] <= now || +fields[1] > now + lifetime) return null;
  const body = token.slice(0, token.lastIndexOf("."));
  return timingSafeEqual(
    Buffer.from(fields[4]),
    Buffer.from(sign(body, enrollment)),
  )
    ? { actor: fields[3] ?? null }
    : null;
}
export const verifyOperationsAccess = (...args) =>
  Boolean(operationsAccessClaim(...args));
