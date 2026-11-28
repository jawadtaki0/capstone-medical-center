import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { dpapi, protectDirectory, runtimeDirectory } from "./local-security.js";
import { rescheduleEnrollment } from "../../../shared/reschedule-connection.mjs";

const filename = "reschedule-bridge.dpapi";

function validate(draft) {
  if (
    !draft ||
    Object.keys(draft).length !== 2 ||
    !Object.hasOwn(draft, "CEDAR_RESCHEDULE_INSTALLATION") ||
    !Object.hasOwn(draft, "CEDAR_RESCHEDULE_BRIDGE_KEY")
  )
    throw Error("Invalid Staff bridge enrollment.");
  return rescheduleEnrollment(draft);
}

export async function loadStaffRescheduleEnrollment({
  directory = runtimeDirectory,
  unwrap = dpapi,
} = {}) {
  let bytes;
  try {
    bytes = await readFile(join(directory, filename));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw Error("Staff bridge enrollment unavailable.");
  }
  const plain = await unwrap(bytes, "Unprotect");
  try {
    return validate(JSON.parse(plain.toString()));
  } finally {
    plain.fill(0);
  }
}

export async function provisionStaffRescheduleEnrollment(
  draft,
  {
    directory = runtimeDirectory,
    confirmed = false,
    wrap = dpapi,
    protect = protectDirectory,
  } = {},
) {
  if (!confirmed)
    throw Error("Explicit Staff bridge enrollment approval is required.");
  validate(draft);
  await protect(directory);
  const plain = Buffer.from(JSON.stringify(draft));
  try {
    await writeFile(join(directory, filename), await wrap(plain, "Protect"), {
      flag: "wx",
      mode: 0o600,
    });
  } finally {
    plain.fill(0);
  }
}
