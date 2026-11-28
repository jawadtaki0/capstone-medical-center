import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import argon2 from "argon2";
import { generate, generateSecret } from "otplib";
import { createApp } from "../../src/app.js";
import { connectStaffDatabase, ensureIndexes } from "../../src/db.js";
import { createVault } from "../../src/local-security.js";
import { OPERATIONAL_COLLECTIONS } from "../../src/operations.js";

export const TEST_DATABASE = "capstone_staff_test";
export const STAFF_COLLECTIONS = Object.freeze([
  "lab_catalogue",
  "lab_orders",
  "lab_reports",
  "hosted_lab_profiles",
  "hosted_lab_reports",
  "family_access_groups",
  "patient_accounts",
  "patient_account_signups",
  "patient_account_limits",
  "queue_state",
  "queue_changes",
  "queue_receipts",
  "operational_feed_views",
  "website_request_inbox",
  "website_request_sync",
  "website_request_events",
  "website_request_notices",
  "website_request_audit",
  "website_request_counters",
  "website_requests",
  "website_request_state",
  "bookings",
  "booking_limits",
  "booking_state",
  "booking_changes",
  "assistant_chats",
  "patients",
  "patient_registry_state",
  "patient_changes",
  ...Object.values(OPERATIONAL_COLLECTIONS),
  "public_publication_outbox",
  "public_accepted_publications",
  "public_publication_state",
  "public_data_authority",
  "operational_imports",
  "doctor_profiles",
  "specialist_profiles",
  "weekly_schedules",
  "schedule_date_changes",
  "schedule_seed_runs",
  "installation_state",
  "accounts",
  "staff_profiles",
  "auth_challenges",
  "staff_sessions",
  "auth_throttles",
  "security_events",
  "activity_events",
  "account_setup_codes",
  "staff_management_state",
  "staff_role_migrations",
  "contact_requests",
  "contact_counters",
  "contact_delivery_budgets",
  "password_change_counters",
  "staff_password_history",
  "staff_recovery_requests",
  "staff_recovery_counters",
  "staff_recovery_cases",
  "staff_emergency_state",
]);

export function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function assertIsolatedTestTarget({ db, config, client }) {
  const hosts = client?.options?.hosts ?? [];
  if (
    db?.databaseName !== TEST_DATABASE ||
    config?.database !== TEST_DATABASE ||
    config.host !== "127.0.0.1" ||
    config.port !== 27018 ||
    config.replicaSet !== "capstoneStaffDev" ||
    hosts.length !== 1 ||
    hosts[0].host !== "127.0.0.1" ||
    hosts[0].port !== 27018
  ) {
    throw new Error(
      "Security fixtures may access only the isolated loopback staff-test database.",
    );
  }
}

export function syntheticProfile(overrides = {}) {
  return {
    firstName: "Synthetic",
    lastName: "Staff",
    fatherName: "Synthetic Father",
    motherName: "Synthetic Mother",
    dateOfBirth: "1990-01-15",
    address: "Synthetic local test address",
    phone: "+96171123456",
    email: `synthetic-${randomUUID()}@example.invalid`,
    departments: ["Administration"],
    employmentStartDate: "2026-10-02",
    qualification: {
      type: "university",
      title: "Synthetic relevant degree",
      institution: "Synthetic institution",
    },
    ...overrides,
  };
}

export function syntheticPassword() {
  return `Synthetic only ${randomBytes(24).toString("base64url")}`;
}

export async function createSecurityFixture({
  contactDelivery,
  requestIntegration,
  publicationDeliveryConfigured = false,
  hostedReview = false,
  collectionPrefix,
  reviewPort,
} = {}) {
  if (typeof hostedReview !== "boolean")
    throw new Error("Hosted review fixture selection must be explicit.");
  const collections = [...STAFF_COLLECTIONS];
  if (/^(?:lab|closeout)_review_/.test(collectionPrefix ?? ""))
    collections.push("patient_account_access_audit");
  if (collectionPrefix?.startsWith("closeout_review_"))
    collections.push("reschedule_requests", "reschedule_receipts");
  async function connectFixture() {
    const next = await connectStaffDatabase({
      database: TEST_DATABASE,
      demoMode: true,
      initializeIndexes: !hostedReview && !collectionPrefix,
    });
    try {
      assertIsolatedTestTarget(next);
      if (collectionPrefix) {
        if (
          !/^(?:patient_phone|lab|closeout)_review_[a-f0-9]{32}_$/.test(
            collectionPrefix,
          ) ||
          hostedReview
        )
          throw Error("Invalid isolated review collection prefix.");
        const scoped = {
          ...next,
          db: {
            databaseName: next.db.databaseName,
            command: (...args) => next.db.command(...args),
            collection(name) {
              assertIsolatedTestTarget(next);
              if (!collections.includes(name))
                throw Error("Unrecognized staff fixture collection.");
              return next.db.collection(collectionPrefix + name);
            },
          },
        };
        await ensureIndexes(scoped.db);
        return scoped;
      }
      if (!hostedReview) return next;
      const { createHostedReviewDatabase } = await import(
        "./hosted-review-db.js"
      );
      const scoped = { ...next, db: createHostedReviewDatabase(next) };
      await ensureIndexes(scoped.db);
      return scoped;
    } catch (error) {
      await next.client.close();
      throw error;
    }
  }
  let connection = await connectFixture();
  let vault = createVault(connection.config.key);
  let server, app;
  let origin;
  let failAuditWrites = false;
  // Start each test at the current TOTP boundary. Advance only this fake clock
  // so expiry is enforced by the API while Mongo's real-time TTL stays behind.
  let milliseconds = Math.floor(Date.now() / 30000) * 30000;
  const clock = () => new Date(milliseconds);

  async function stopHttp() {
    if (!server) return;
    const current = server;
    server = undefined;
    await new Promise((resolve, reject) =>
      current.close((error) => (error ? reject(error) : resolve())),
    );
  }

  async function startHttp() {
    const dbForApp = failAuditWrites
      ? {
          databaseName: connection.db.databaseName,
          command: (...args) => connection.db.command(...args),
          collection(name) {
            const target = connection.db.collection(name);
            if (name !== "security_events") return target;
            return new Proxy(target, {
              get(collection, property) {
                if (property === "insertOne")
                  return async () => {
                    throw new Error("Synthetic audit write failure");
                  };
                const value = Reflect.get(collection, property);
                return typeof value === "function"
                  ? value.bind(collection)
                  : value;
              },
            });
          },
        }
      : connection.db;
    app = createApp({
      db: dbForApp,
      client: connection.client,
      vault,
      clock,
      demoMode: true,
      contactDelivery,
      requestIntegration,
      publicationDeliveryConfigured,
    });
    if (reviewPort !== undefined && (!collectionPrefix || reviewPort !== 4101))
      throw Error(
        "Fixed staff review port requires an isolated phone fixture.",
      );
    server = app.listen(reviewPort ?? 0, "127.0.0.1");
    await once(server, "listening");
    origin = `http://127.0.0.1:${server.address().port}`;
  }

  return {
    get client() {
      return connection.client;
    },
    get origin() {
      return origin;
    },
    get db() {
      return connection.db;
    },
    get vault() {
      return vault;
    },
    clock,
    advance(millisecondsToAdd) {
      milliseconds += millisecondsToAdd;
    },
    stopServer: stopHttp,
    reconcileQueue: () => app.locals.reconcileQueue(),
    async reset() {
      await stopHttp();
      assertIsolatedTestTarget(connection); // Rechecked immediately before cleanup.
      for (const name of collections)
        await connection.db.collection(name).deleteMany({});
      await connection.db.collection("staff_management_state").insertOne({
        _id: "staff-controls",
        revision: 0,
        createdAt: clock(),
        rolePolicy: "four-roles-v1",
      });
      milliseconds = Math.floor(Date.now() / 30000) * 30000;
      failAuditWrites = false;
      await startHttp();
    },
    async restart({ reconnect = false, failAudit = false } = {}) {
      await stopHttp();
      failAuditWrites = failAudit;
      if (reconnect) {
        await connection.client.close();
        vault.destroy();
        connection = await connectFixture();
        vault = createVault(connection.config.key);
      }
      await startHttp();
    },
    async close() {
      await stopHttp();
      if (collectionPrefix)
        for (const name of collections)
          await connection.db
            .collection(name)
            .drop()
            .catch((error) => {
              if (error.code !== 26) throw error;
            });
      await connection.client.close();
      vault.destroy();
    },
    async request(
      path,
      {
        method = "GET",
        body,
        token,
        originHeader = "app://staff",
        headers = {},
      } = {},
    ) {
      const requestHeaders = { Origin: originHeader, ...headers };
      if (body !== undefined && !Object.hasOwn(requestHeaders, "Content-Type"))
        requestHeaders["Content-Type"] = "application/json";
      if (token) requestHeaders.Authorization = `Bearer ${token}`;
      const response = await fetch(`${origin}${path}`, {
        method,
        headers: requestHeaders,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(
          path === "/lab" && body?.action === "preview-report" ? 30000 : 15000,
        ),
      });
      return {
        status: response.status,
        body: await response.json(),
        headers: response.headers,
      };
    },
    async issueSetup({ expiresIn = 30 * 60 * 1000 } = {}) {
      const code = randomBytes(32).toString("base64url");
      await connection.db.collection("installation_state").insertOne({
        _id: "first-admin",
        status: "issued",
        codeHash: digest(code),
        issuedAt: clock(),
        expiresAt: new Date(milliseconds + expiresIn),
        attempts: 0,
      });
      return code;
    },
    async account({
      roles = ["Receptionist"],
      status = "active",
      username,
      mfa = false,
      departments = ["Clinic"],
      backupAcknowledged = true,
      version = 1,
    } = {}) {
      // These records exist solely behind the test-target guard; there is no
      // fixture HTTP endpoint, fixed production user, or default password.
      const id = `synthetic:${randomUUID()}`;
      const assignedUsername =
        username ?? `synthetic.${randomBytes(6).toString("hex")}`;
      const password = syntheticPassword();
      const passwordHash = await argon2.hash(password, {
        type: argon2.argon2id,
        memoryCost: 19456,
        timeCost: 2,
        parallelism: 1,
      });
      const secret = mfa ? generateSecret() : null;
      const backupCodes = mfa
        ? Array.from({ length: 10 }, () => randomBytes(16).toString("hex"))
        : [];
      const account = {
        _id: id,
        username: assignedUsername,
        roles,
        status,
        version,
        passwordHash,
        createdAt: clock(),
        mfa: {
          enabled: mfa,
          version: 1,
          backupAcknowledged,
          ...(mfa
            ? {
                secretCipher: vault.encrypt(secret),
                lastAcceptedStep: Math.floor(milliseconds / 30000) - 2,
              }
            : {}),
          backupCodes: backupCodes.map((code) => ({
            digest: digest(code),
            usedAt: null,
          })),
        },
      };
      await connection.db.collection("accounts").insertOne(account);
      await connection.db.collection("staff_profiles").insertOne({
        _id: `synthetic-profile:${randomUUID()}`,
        accountId: id,
        ...syntheticProfile({ departments }),
        emailVerified: false,
      });
      return { id, username: assignedUsername, password, secret, backupCodes };
    },
    async totp(secret, offset = 0) {
      return generate({
        secret,
        epoch: Math.floor((milliseconds + offset) / 1000),
        period: 30,
        digits: 6,
      });
    },
  };
}
