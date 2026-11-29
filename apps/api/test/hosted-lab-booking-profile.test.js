import assert from "node:assert/strict";
import test from "node:test";
import { createHostedLab } from "../src/hosted-lab.js";

const requestId = "a".repeat(64);
const accountId = "00000000-0000-4000-8000-000000000001";
const profileId = "00000000-0000-4000-8000-000000000002";
const child = {
  id: profileId,
  relationship: "child",
  firstName: "Mira",
  fatherName: "Example",
  lastName: "Fixture",
  motherFirstName: "Aline",
  dateOfBirth: "2016-04-08",
  gender: "female",
};
const owner = { accountId, profileId };
const account = {
  _id: accountId,
  emailVerifiedAt: new Date(),
  verifiedWhatsAppPhone: "+12025550144",
  email: "fictional@example.invalid",
  profiles: [child],
};
const fixture = ({ request = { owner }, person = account } = {}) =>
  createHostedLab({
    key: Buffer.alloc(32, 7),
    db: {
      collection: (name) => ({
        findOne: async ({ _id }) => {
          if (name === "website_requests" && _id === requestId) return request;
          if (name === "patient_accounts" && _id === accountId) return person;
          return null;
        },
      }),
    },
  });

test("Staff resolves the exact verified profile attached to the request", async () => {
  const result = await fixture().staff({
    action: "booking-profile",
    requestId,
  });
  assert.deepEqual(result, {
    profile: {
      accountId,
      profileId,
      patient: {
        firstName: child.firstName,
        fatherName: child.fatherName,
        lastName: child.lastName,
        motherFirstName: child.motherFirstName,
        dateOfBirth: child.dateOfBirth,
        gender: child.gender,
        phone: account.verifiedWhatsAppPhone,
      },
    },
  });
  assert.doesNotMatch(JSON.stringify(result), /example.invalid|relationship/);
});

test("guest ownership is explicitly absent and a missing or revoked profile is denied", async () => {
  const input = { action: "booking-profile", requestId };
  assert.deepEqual(await fixture({ request: {} }).staff(input), {
    profile: null,
  });
  for (const settings of [
    { request: null },
    { person: { ...account, profiles: [] } },
    { person: { ...account, verifiedWhatsAppPhone: null } },
  ])
    await assert.rejects(fixture(settings).staff(input), { status: 404 });
});

test("the integration cannot supply a different profile identifier", async () => {
  await assert.rejects(
    fixture().staff({ action: "booking-profile", requestId, profileId }),
  );
});
