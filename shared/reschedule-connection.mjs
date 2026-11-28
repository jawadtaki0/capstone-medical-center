import { createHmac } from "node:crypto";

export const rescheduleSocketPath = "/integration/reschedules";
export const heartbeatMs = 15_000;

export function signRescheduleChallenge(key, installation, nonce) {
  return createHmac("sha256", key)
    .update(JSON.stringify(["cedar-reschedule-v1", installation, nonce]))
    .digest("base64url");
}

export function rescheduleEnrollment(env) {
  const {
    CEDAR_RESCHEDULE_INSTALLATION: installation,
    CEDAR_RESCHEDULE_BRIDGE_KEY: encoded,
  } = env;
  if (installation === undefined && encoded === undefined) return null;
  if (
    !/^[a-z0-9-]{1,64}$/.test(installation ?? "") ||
    !/^[A-Za-z0-9_-]{43}$/.test(encoded ?? "")
  )
    throw Error("Invalid reschedule enrollment.");
  const key = Buffer.from(encoded, "base64url");
  if (key.toString("base64url") !== encoded)
    throw Error("Invalid reschedule enrollment.");
  return { installation, key };
}
