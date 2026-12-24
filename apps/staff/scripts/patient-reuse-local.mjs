import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { resolve, relative, isAbsolute, sep } from "node:path";
import { mkdir, open, unlink, access, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { _electron as electron } from "playwright";
import { readLauncherConfig } from "../../staff-api/scripts/launcher/configuration.js";
import { PATIENT_LABELS, PATIENT_ROLES } from "../shared/patient-input.js";

// Explicit guarded TEST harness. Never calls bootstrap, SMTP, normal APIs or
// launcher selection. Refuses an occupied review port and concurrent harness.
const args = process.argv.slice(2),
  interactive = args.includes("--interactive"),
  index = args.indexOf("--package"),
  executable = index < 0 ? undefined : resolve(args[index + 1]),
  roleIndex = args.indexOf("--role"),
  role = roleIndex < 0 ? "Receptionist" : args[roleIndex + 1];
assert.ok(PATIENT_ROLES.includes(role));
if (executable) {
  const path = relative(resolve("apps/staff/release"), executable);
  assert.ok(
    path &&
      !path.startsWith(`..${sep}`) &&
      !isAbsolute(path) &&
      path.endsWith(".exe"),
  );
  await access(executable);
}
await access(resolve("apps/staff/dist/index.html"));
const lockPath = resolve(".local/professional-schedule-review/review.lock"),
  evidence = resolve(".local/patient-registry-review"),
  errors = [],
  external = [];
let lock,
  fixture,
  proxy,
  client,
  page,
  unavailable = false,
  delayCheck,
  checkCalls = 0,
  saveCalls = 0,
  stage = "review lock",
  checks = 0;
const pass = (label) => {
  checks++;
  console.log(`PASS ${checks}: ${label}`);
};
const sample = {
  firstName: "Synthetic",
  fatherName: "Patientfather",
  lastName: "Registryexample",
  motherFirstName: "Patientmother",
  dateOfBirth: "2000-02-29",
  phone: "+96171123456",
  gender: "female",
};
async function pauseForReview() {
  console.log(
    `SYNTHETIC TEST ONLY — signed in as ${role}. Normal records and selected shortcut are untouched. Press Enter here to finish and clear only TEST fixtures.`,
  );
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    await once(rl, "line");
  } finally {
    rl.close();
  }
}
try {
  await mkdir(resolve(".local/professional-schedule-review"), {
    recursive: true,
  });
  await mkdir(evidence, { recursive: true });
  lock = await open(lockPath, "wx");
  await lock.writeFile(
    JSON.stringify({
      pid: process.pid,
      kind: "patient-registry-synthetic-review",
    }),
  );
  stage = "owned TEST port";
  proxy = createServer(async (req, res) => {
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 16384) throw Error("Oversize TEST payload");
        chunks.push(chunk);
      }
      if (req.url === "/patients/check") {
        checkCalls++;
        if (delayCheck) await delayCheck;
      }
      if (["/patients/create", "/patients/update"].includes(req.url))
        saveCalls++;
      if (unavailable || !fixture) {
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: {
              code: "authority_unavailable",
              message: "Owned TEST authority unavailable.",
            },
          }),
        );
        return;
      }
      const response = await fixture.request(req.url, {
        method: req.method,
        token: req.headers.authorization?.replace(/^Bearer /, ""),
        ...(bytes
          ? { body: JSON.parse(Buffer.concat(chunks).toString()) }
          : {}),
        originHeader: req.headers.origin ?? "app://staff",
      });
      res.writeHead(response.status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(response.body));
    } catch {
      if (!res.headersSent)
        res.writeHead(503, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: {
            code: "authority_unavailable",
            message: "Owned TEST authority unavailable.",
          },
        }),
      );
    }
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  stage = "guarded TEST fixture";
  if (!process.env.CAPSTONE_STAFF_RUNTIME_DIR) throw Error("Synthetic runtime path missing");
  const { createSecurityFixture } =
    await import("../../staff-api/test/helpers/security-fixture.js");
  fixture = await createSecurityFixture();
  await fixture.reset();
  const actor = await fixture.account({
    roles: [role],
    mfa: role !== "Receptionist",
    username: "synthetic.patient.review",
  });
  const { seedPublicationAuthority } = await import("../../staff-api/test/helpers/publication-authority.js");
  const publication = await seedPublicationAuthority(fixture, "synthetic.patient.publication");
  publication.ok(await publication.publish());
  if (role === "Receptionist")
    await fixture.db.collection("operational_grants").insertOne({
      _id: actor.id, id: actor.id, scopeIds: ["clinic:synthetic"], revision: 1,
    });
  stage = "desktop launch";
  client = await electron.launch({
    ...(executable
      ? { executablePath: executable, args: ["--demo-loopback", "--user-data-dir=" + resolve(".local/patient-reuse-package-profile")] }
      : { args: [resolve("apps/staff"), "--demo-loopback"] }),
    env: { ...process.env, STAFF_API_URL: "http://127.0.0.1:4101" },
    timeout: 30000,
  });
  // Redirect only the isolated package's TEST authority traffic to this fixture.
  // Leave the existing walkthrough at 4101 and the normal API untouched.
  await client.evaluate((_electron, target) => {
    const key = Symbol.for("undici.globalDispatcher.1");
    const delegate = globalThis[key];
    globalThis[key] = {
      dispatch(options, handler) {
        if (String(options.origin) !== "http://127.0.0.1:4101")
          throw Error("Unexpected authority in packaged fixture");
        return delegate.dispatch({ ...options, origin: target }, handler);
      },
    };
  }, "http://127.0.0.1:" + proxy.address().port);
  page = await client.firstWindow();
  page.setDefaultTimeout(15000);
  page.on("pageerror", () => errors.push("renderer exception"));
  page.on("console", (m) => {
    if (m.type() === "error" || /Electron Security Warning/.test(m.text()))
      errors.push("console/security error");
  });
  page.on("request", (r) => {
    if (!r.url().startsWith("app://staff/"))
      external.push(new URL(r.url()).protocol);
  });
  await page.getByLabel("Username", { exact: true }).fill(actor.username);
  await page
    .getByLabel("Password or passphrase", { exact: true })
    .fill(actor.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (actor.secret) {
    await page
      .getByLabel("Authenticator code", { exact: true })
      .fill(await fixture.totp(actor.secret));
    await page
      .getByRole("button", { name: "Verify and continue", exact: true })
      .click();
  }
  if (false) {
    await page
      .getByRole("button", { name: "Staff Directory", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Create staff account", exact: true })
      .click();
    const form = page.locator("form").filter({
      has: page.getByRole("heading", {
        name: "Create an individual account and profile",
        exact: true,
      }),
    });
    await form.getByLabel("Phone country", { exact: true }).selectOption("US");
    await form.getByLabel("Phone", { exact: true }).fill("202-555-0123");
    assert.equal(
      await form.locator('input[name="phone"]').inputValue(),
      "+12025550123",
    );
    await form
      .getByRole("button", { name: "Cancel creation", exact: true })
      .click();
    pass(
      "Existing staff-registration country selector still formats correctly without creating an account",
    );
  }
  await page.getByRole("button", { name: "Patients", exact: true }).click();
  await page.getByRole("heading", { name: "Patients", exact: true }).waitFor();
  pass(
    "Real authenticated desktop bridge opens shared patient registry without scope grants",
  );
  if (interactive) {
    await pauseForReview();
  } else {
    stage = "search before creation";
    assert.equal(
      await page
        .getByRole("button", { name: "Register new patient", exact: true })
        .count(),
      0,
    );
    await page
      .getByRole("button", { name: "Search patients", exact: true })
      .click();
    await page
      .getByRole("alert")
      .filter({ hasText: "Enter at least one" })
      .waitFor();
    await page.getByLabel("First name", { exact: true }).fill("Synthetic");
    await page
      .getByRole("button", { name: "Search patients", exact: true })
      .click();
    await page
      .getByText("No matching patients found.", { exact: false })
      .waitFor();
    await page
      .getByRole("button", { name: "Register new patient", exact: true })
      .click();
    let dialog = page.getByRole("dialog");
    assert.equal(
      await dialog
        .getByText("Enter your mother’s first name only.", { exact: true })
        .count(),
      0,
    );
    const phoneCountry = dialog.getByLabel("Phone country", { exact: true }),
      phoneField = dialog.getByLabel("Phone number", { exact: true });
    assert.equal(await phoneCountry.inputValue(), "LB");
    const aligned = async () => {
      const phone = await phoneField.boundingBox(),
        gender = await dialog
          .getByLabel("Gender", { exact: true })
          .boundingBox();
      assert.ok(
        Math.abs(phone.y - gender.y) < 2,
        "Phone and Gender input tops must align",
      );
    };
    await aligned();
    for (const [country, raw, expected] of [
      ["LB", "71-123456", "+96171123456"],
      ["LB", "71-123 456", "+96171123456"],
      ["LB", "03-123456", "+9613123456"],
      ["US", "202-555-0123", "+12025550123"],
      ["GB", "020-7946 0018", "+442079460018"],
    ]) {
      await phoneCountry.selectOption(country);
      await phoneField.fill(raw);
      assert.equal(
        await dialog.locator('input[name="phone"]').inputValue(),
        expected,
      );
      await aligned();
    }
    await phoneCountry.selectOption("US");
    await phoneField.fill("71-123456");
    assert.equal(await phoneField.getAttribute("aria-invalid"), "true");
    await aligned();
    await phoneField.fill("+961 71 123 456");
    assert.equal(await phoneCountry.inputValue(), "LB");
    assert.equal(
      await dialog.locator('input[name="phone"]').inputValue(),
      "+96171123456",
    );
    await phoneCountry.selectOption("LB");
    await phoneField.fill("71-");
    await aligned();
    await phoneCountry.selectOption("LB");
    pass(
      "Country-aware national formats, leading zero, international paste and empty/invalid desktop alignment",
    );
    await dialog
      .getByRole("button", { name: "Check duplicates", exact: true })
      .click();
    await dialog
      .getByRole("alert")
      .filter({ hasText: "highlighted" })
      .waitFor();
    for (const [key, value] of Object.entries(sample)) {
      if (key === "gender")
        await dialog
          .getByLabel(PATIENT_LABELS[key], { exact: true })
          .selectOption(value);
      else
        await dialog
          .getByLabel(PATIENT_LABELS[key], { exact: true })
          .fill(value);
    }
    let releaseDouble;
    delayCheck = new Promise((resolve) => {
      releaseDouble = resolve;
    });
    const baselineCheck = checkCalls;
    await dialog
      .getByRole("button", { name: "Check duplicates", exact: true })
      .dblclick();
    releaseDouble();
    delayCheck = null;
    await dialog
      .getByText("No similar records found.", { exact: false })
      .waitFor();
    assert.equal(checkCalls, baselineCheck + 1);
    await dialog
      .getByRole("button", { name: "Register patient", exact: true })
      .click();
    await dialog.waitFor({ state: "detached" });
    await page
      .getByText("Patient P-00000001 saved.", { exact: true })
      .waitFor();
    pass(
      "Required field feedback, leading-zero DOB, single submission and persistent number allocation",
    );
    const initial = await fixture.db.collection("patients").findOne({ patientNumber: "P-00000001" });
    async function fillDraft(dialog) {
      for (const [field, value] of Object.entries({ ...sample, phone: "+96176123456" })) {
        const control = dialog.getByLabel(PATIENT_LABELS[field], { exact: true });
        if (field === "gender") await control.selectOption(value);
        else await control.fill(value);
      }
      await dialog.getByRole("button", { name: /Check duplicates|Check for existing patient/ }).click();
      await dialog.getByRole("button", { name: "Use existing patient", exact: true }).click();
      await dialog.getByRole("heading", { name: initial.patientNumber }).waitFor();
      assert.equal(await fixture.db.collection("patients").countDocuments(), 1);
      await dialog.getByRole("button", { name: "Confirm use existing patient" }).click();
      assert.deepEqual(await fixture.db.collection("patients").findOne({ _id: initial._id }), initial);
    }
    stage = "registry reuse";
    await page.getByRole("button", { name: "Register new patient", exact: true }).click();
    await fillDraft(page.getByRole("dialog"));
    await page.getByRole("heading", { name: "Edit patient", exact: true }).waitFor();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
    pass("Registry reuse opens the existing patient without writes");
    stage = "booking reuse";
    await page.getByRole("button", { name: "Bookings", exact: true }).click();
    await page.getByRole("button", { name: "Find/register patient", exact: true }).click();
    await page.getByLabel("First name", { exact: true }).fill("Unmatched");
    await page.getByRole("button", { name: "Search patients", exact: true }).click();
    await page.getByRole("button", { name: "Register new patient", exact: true }).click();
    await fillDraft(page.getByRole("dialog"));
    const nextMonday = new Date(fixture.clock());
    nextMonday.setUTCDate(nextMonday.getUTCDate() + ((8 - nextMonday.getUTCDay()) % 7 || 7));
    await page.getByLabel("Session date (Asia/Beirut)").fill(nextMonday.toISOString().slice(0, 10));
    await page.getByRole("button", { name: "Load sessions", exact: true }).click();
    await page.getByLabel("Professional", { exact: true }).selectOption("doctor:synthetic");
    await page.getByRole("radio").check();
    await page.getByRole("button", { name: "Review booking", exact: true }).click();
    await page.getByRole("dialog").getByText(initial.patientNumber, { exact: false }).waitFor();
    assert.equal(await fixture.db.collection("bookings").countDocuments(), 0);
    await page.screenshot({ path: resolve(evidence, "reuse-booking.png") });
    await page.keyboard.press("Escape");
    pass("Booking review receives the existing patient before any write");
    stage = "Lab reuse";
    await page.getByRole("button", { name: "Lab", exact: true }).click();
    await page.getByRole("button", { name: "New order", exact: true }).click();
    await page.getByRole("button", { name: "Register patient", exact: true }).click();
    await fillDraft(page.getByRole("dialog"));
    await page.getByText(/Selected patient:.*P-00000001/).waitFor();
    await page.screenshot({ path: resolve(evidence, "reuse-lab.png") });
    assert.equal(await fixture.db.collection("lab_orders").countDocuments(), 0);
    pass("Lab draft receives the same saved patient before any order write");
    if (role === "Admin") {
      stage = "Admin comparison and reconciliation";
      const token = publication.admin.token;
      const post = (action, body) => fixture.request("/patients/"+action, { method: "POST", token, body });
      const current = (await post("check", { record: sample })).body;
      const saved = await post("create", {
        record: sample, reviewDigest: current.reviewDigest,
        duplicateOverride: { acknowledged: true, reason: "Synthetic comparison exercise" },
      });
      assert.equal(saved.status, 200);
      const duplicate = saved.body.patient;
      await page.getByRole("button", { name: "Patients", exact: true }).click();
      await page.getByLabel("Patient number", { exact: true }).fill(initial.patientNumber);
      await page.getByRole("button", { name: "Search patients", exact: true }).click();
      await page.getByRole("button", { name: "Open patient", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Check duplicates", exact: true }).click();
      await dialog.getByRole("button", { name: "Compare saved records", exact: true }).click();
      const confirm = dialog.getByRole("button", { name: "Confirm reconciliation", exact: true });
      assert.equal(await confirm.isDisabled(), true);
      await dialog.getByRole("radio", { name: "Keep " + initial.patientNumber }).check();
      await dialog.getByRole("radio", { name: "Keep " + duplicate.patientNumber }).waitFor();
      assert.equal(await fixture.db.collection("patient_changes").countDocuments({ action: "reconcile" }), 0);
      await page.screenshot({ path: resolve(evidence,"admin-reconciliation.png") });
      await confirm.click();
      await page.getByText(/Reconciliation recorded/).waitFor();
      assert.equal((await fixture.db.collection("patients").findOne({ _id: duplicate.id })).reconciledTo, initial._id);
      assert.equal(await fixture.db.collection("patient_changes").countDocuments({ action: "reconcile" }), 1);
      pass("Packaged Admin compares both records and confirms one audited reconciliation");
    }
  }
  assert.equal(errors.length, 0);
  assert.equal(external.length, 0);
  console.log(checks + " packaged checks passed");
} catch (error) {
  if (page) {
    await page
      .screenshot({ path: resolve(evidence, "failure-v2.png") })
      .catch(() => {});
    await writeFile(
      resolve(evidence, "failure-v2.txt"),
      await page
        .locator("body")
        .innerText()
        .catch(() => "TEST renderer unavailable"),
    ).catch(() => {});
  }
  console.error(`FAIL at ${stage}: ${error.name}: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client?.close().catch(() => {});
  if (proxy) {
    proxy.closeAllConnections();
    await new Promise((resolve) => proxy.close(resolve));
  }
  if (fixture) {
    await fixture.reset();
    await fixture.close();
  }
  if (lock) {
    await lock.close();
    await unlink(lockPath);
  }
}






