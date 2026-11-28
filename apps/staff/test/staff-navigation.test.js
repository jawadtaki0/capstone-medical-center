import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const nav = () => import("../src/lib/staffNavigation.js");
const capability = async () =>
  (await import("../../staff-api/src/app.js")).hasStaffLab;
const sections = (groups) =>
  Object.fromEntries(groups.map(({ id, links }) => [id, links]));

const clinic = {
  requests: true,
  patients: true,
  bookingView: true,
  queue: true,
  operations: true,
  professionals: true,
  schedules: true,
};
const lab = { lab: true, patients: true, operations: true, serviceHours: true };
const frontDesk = { ...clinic, professionals: false, lab: true };

for (const [name, roles, caps, expected] of [
  [
    "Admin",
    ["Admin"],
    { ...clinic, ...lab, directory: true, centerSettings: true },
    {
      clinic: [
        "requests",
        "patients",
        "bookings",
        "queue",
        "professionals",
        "schedule",
      ],
      lab: ["lab"],
      administration: ["directory", "website-updates", "registry"],
    },
  ],
  [
    "Receptionist",
    ["Receptionist"],
    frontDesk,
    {
      frontDesk: ["requests", "patients", "bookings", "queue", "schedule"],
      lab: ["lab"],
    },
  ],
  [
    "Clinic Admin",
    ["Clinic Admin"],
    clinic,
    {
      clinic: [
        "requests",
        "patients",
        "bookings",
        "queue",
        "professionals",
        "schedule",
        "website-updates",
      ],
    },
  ],
  ["Lab Admin", ["Lab Admin"], lab, { lab: ["lab", "patients", "schedule"] }],
  [
    "mixed Clinic and Lab",
    ["Clinic Admin", "Lab Admin"],
    { ...clinic, ...lab },
    {
      clinic: [
        "requests",
        "patients",
        "bookings",
        "queue",
        "professionals",
        "schedule",
        "website-updates",
      ],
      lab: ["lab"],
    },
  ],
  [
    "unassigned Clinic Admin",
    ["Clinic Admin"],
    { patients: true },
    { clinic: ["patients"] },
  ],
  [
    "unassigned Receptionist",
    ["Receptionist"],
    { lab: true, patients: true },
    {
      frontDesk: ["patients"],
      lab: ["lab"],
    },
  ],
]) {
  test(
    name + " gets each authorized link once in the applicable group",
    async () => {
      const { staffNavigation } = await nav();
      assert.deepEqual(sections(staffNavigation(roles, caps)), expected);
    },
  );
}

test("operational links respect capability loss even if the account has an allowed role", async () => {
  const { staffNavigation } = await nav();
  assert.deepEqual(staffNavigation(["Admin"], {}), []);
});

test("production local Lab is available independently of hosting and remains loopback restricted", async () => {
  const hasStaffLab = await capability();
  assert.equal(
    hasStaffLab({ demoMode: true, database: "capstone_staff_dev" }),
    true,
  );
  assert.equal(
    hasStaffLab({ demoMode: false, database: "capstone_staff_dev" }),
    false,
  );
  assert.equal(hasStaffLab({ demoMode: true, database: "unrelated" }), false);
  assert.equal(
    hasStaffLab({
      demoMode: true,
      database: "capstone_staff_test",
      testReview: false,
    }),
    false,
  );
  assert.equal(
    hasStaffLab({
      demoMode: true,
      database: "capstone_staff_test",
      testReview: true,
    }),
    true,
  );
});

test("workspace mounts one shared sidebar for Activity and other screens", async () => {
  const workspace = await readFile(
    new URL("../src/components/Workspace.jsx", import.meta.url),
    "utf8",
  );
  const activity = await readFile(
    new URL("../src/features/activity/ActivityPage.jsx", import.meta.url),
    "utf8",
  );
  assert.equal(workspace.match(/<StaffSidebar\b/g)?.length, 1);
  assert.doesNotMatch(workspace, /if \(view === "activity"\)\s*return/);
  assert.doesNotMatch(activity, /<nav\b/);
  assert.match(workspace, /labAllowed = capabilities\.lab === true/);
});

test("Reception keeps read-only assigned schedules without schedule edit permission", async () => {
  const { staffNavigation } = await nav();
  assert.deepEqual(
    sections(
      staffNavigation(["Receptionist"], { ...frontDesk, schedules: false }),
    ),
    {
      frontDesk: ["requests", "patients", "bookings", "queue", "schedule"],
      lab: ["lab"],
    },
  );
});
