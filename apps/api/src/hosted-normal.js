import { websiteOperationsHandler } from "./website-operations.js";
import {
  operationsAnalytics,
  readOperationEvents,
} from "./operations-analytics.js";
import {
  bookingEmailFailures,
  createBookingEmailRetry,
  readBookingRetryToken,
} from "./booking-email-retry.js";
import { MongoClient } from "mongodb";
import { isIP } from "node:net";
import { createHmac } from "node:crypto";
import { createHostedLab } from "./hosted-lab.js";
import {
  patientIngressHeader,
  readPatientIngress,
  validPatientIngressSecret,
} from "../../../shared/patient-ingress.mjs";
import { createHostedRuntime, createHostedApp } from "./hosted-review.js";
import { createPublicationReceiver } from "./publication-receiver.js";
import { createRescheduleBinding } from "./reschedule-binding.js";
import { createPublicIntake } from "./website-requests.js";
import {
  ensurePatientAccountIndexes,
  patientAccountRouter,
} from "./patient-accounts.js";
import { validateHostedNormalConfig } from "../../../shared/hosted-normal-config.mjs";

export const CEDAR_LINK_ORIGIN = "https://cmc-cedar.site";

export function loadHostedNormalEnvironment(e = process.env) {
  const c = validateHostedNormalConfig({
    mode: "normal-hosted",
    capstoneDemo: e.CEDAR_NORMAL_CAPSTONE_DEMO === "true",
    apiOrigin: e.CEDAR_NORMAL_API_ORIGIN,
    publicBase: e.CEDAR_NORMAL_PUBLIC_ORIGIN,
    publicDatabase: e.CEDAR_NORMAL_DATABASE,
    publicSrvHost: e.CEDAR_NORMAL_ATLAS_SRV_HOST,
    streamId: e.CEDAR_NORMAL_STREAM_ID,
  });
  const token = e.CEDAR_NORMAL_PUBLICATION_TOKEN,
    credential = e.CEDAR_NORMAL_REQUEST_CREDENTIAL,
    key = e.CEDAR_NORMAL_REQUEST_KEY,
    uri = e.CEDAR_NORMAL_MONGODB_URI;
  if (
    ![token, credential, key].every(
      (v) => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v),
    ) ||
    new Set([token, credential, key]).size !== 3 ||
    typeof e.CEDAR_NORMAL_CENTER_CONTACT !== "string" ||
    !e.CEDAR_NORMAL_CENTER_CONTACT.trim() ||
    e.CEDAR_NORMAL_CENTER_CONTACT.length > 120
  )
    throw Error("Dedicated normal hosted secrets required.");
  let u;
  try {
    u = new URL(uri);
  } catch {
    throw Error("Invalid protected Atlas target.");
  }
  if (
    u.protocol !== "mongodb+srv:" ||
    u.hostname !== c.publicSrvHost ||
    !u.username ||
    !u.password ||
    u.port ||
    u.hash ||
    !["", "/", "/medical-center-dev"].includes(u.pathname)
  )
    throw Error("Invalid protected Atlas target.");
  for (const [name, value] of u.searchParams) {
    const k = name.toLowerCase(),
      v = value.toLowerCase();
    if (
      (["tls", "ssl"].includes(k) && v !== "true") ||
      ([
        "tlsinsecure",
        "tlsallowinvalidcertificates",
        "tlsallowinvalidhostnames",
      ].includes(k) &&
        v !== "false")
    )
      throw Error("Strict TLS is required.");
  }
  const cutoff = e.CEDAR_PATIENT_CANCEL_CUTOFF_MINUTES ?? "120";
  if (!/^\d{1,5}$/u.test(cutoff))
    throw Error("Invalid patient cancellation cutoff.");
  return {
    ...c,
    uri,
    cancellationCutoffMinutes: Number(cutoff),
    publicationToken: token,
    requestCredential: credential,
    key: Buffer.from(key, "base64url"),
    contact: e.CEDAR_NORMAL_CENTER_CONTACT.trim(),
  };
}

export function createNormalSource(e, c) {
  if (e.CEDAR_NORMAL_TRUSTED_PROXY !== "render-cloudflare-client")
    throw Error("Explicit Render source policy required.");
  const relaySecret = e.CEDAR_PATIENT_INGRESS_SECRET;
  if (relaySecret && !validPatientIngressSecret(relaySecret))
    throw Error("Invalid patient ingress configuration.");
  return (request) => {
    const relay = request.get(patientIngressHeader);
    const direct = request.get("CF-Connecting-IP");
    const path = request.originalUrl?.split("?")[0];
    const ip =
      relay === undefined
        ? direct
        : request.method === "POST" && path?.startsWith("/api/patient-account/")
          ? readPatientIngress(relaySecret, path, relay)
          : null;
    if (
      request.get("Host") !== new URL(c.apiOrigin).host ||
      typeof ip !== "string" ||
      ip !== ip.trim() ||
      !isIP(ip)
    )
      throw Error("Hosted source unavailable.");
    return ip.toLowerCase();
  };
}

export function createHostedNormalApplication({
  config,
  sourceReader,
  makeClient,
  patientAccountDelivery,
  labReportDelivery,
  phoneKey,
  rescheduleEnabled = false,
  operationsEnrollment,
} = {}) {
  validateHostedNormalConfig(config);
  const accountsEnabled =
    patientAccountDelivery !== undefined || phoneKey !== undefined;
  if (
    accountsEnabled &&
    (typeof patientAccountDelivery !== "function" ||
      !Buffer.isBuffer(phoneKey) ||
      phoneKey.length !== 32 ||
      phoneKey.equals(config.key))
  )
    throw Error(
      "Hosted patient accounts require dedicated delivery and phone-code configuration.",
    );
  const runtime = createHostedRuntime({
    config,
    validateConfig: validateHostedNormalConfig,
    makeClient:
      makeClient ??
      (() =>
        new MongoClient(config.uri, {
          tls: true,
          tlsAllowInvalidCertificates: false,
          tlsAllowInvalidHostnames: false,
          maxPoolSize: 5,
          minPoolSize: 0,
          maxConnecting: 2,
          maxIdleTimeMS: 30000,
          serverSelectionTimeoutMS: 5000,
          connectTimeoutMS: 5000,
          socketTimeoutMS: 10000,
          timeoutMS: 10000,
          appName: "cedar-public-capstone",
        })),
    bind: async ({ db, client }) => {
      const receiver = await createPublicationReceiver({
        db,
        client,
        token: config.publicationToken,
        streamId: config.streamId,
        demoMode: true,
        environment: config,
      });
      const reschedule = rescheduleEnabled
        ? await createRescheduleBinding(db, client, {
            deliver: patientAccountDelivery,
            contact: config.contact,
          })
        : {};
      const intake = createPublicIntake({
        db,
        client,
        key: config.key,
        localReviewOnly: false,
        cancellationContact: config.contact,
        cancellationCutoffMinutes: config.cancellationCutoffMinutes,
        deliverCancellationEmail: patientAccountDelivery,
        ...reschedule,
        sessionReader: (date) => receiver.requestSessions(date),
        professionalReader: (date) => receiver.requestProfessionals(date),
        upcomingReader: (input) => receiver.requestUpcoming(input),
      });
      void intake.recoverPendingCancellationEmail().catch(() => {});
      let patientAccounts;
      if (accountsEnabled) {
        await ensurePatientAccountIndexes(db);
        patientAccounts = patientAccountRouter({
          db,
          client,
          intake,
          phoneKey,
          sourceReader,
          publicOrigin: config.publicBase,
          linkOrigin: CEDAR_LINK_ORIGIN,
          deliver: patientAccountDelivery,
          familyAccess: createHostedLab({
            db,
            deliverReportNotice: labReportDelivery,
            signInUrl: new URL("/account", CEDAR_LINK_ORIGIN).href,
            key: createHmac("sha256", config.key)
              .update("cedar-hosted-lab-v1")
              .digest(),
          }),
        });
      }
      return {
        db,
        receiver,
        intake,
        patientAccounts,
        rescheduleDispatcher: reschedule.rescheduleDispatcher,
        bookingEmailRetry: createBookingEmailRetry({
          db,
          client,
          sendMove: reschedule.sendRescheduleOutcome,
          sendCancellation:
            patientAccountDelivery && intake.sendPatientCancellationEmail,
        }),
      };
    },
  });
  const application = createHostedApp({
    config,
    clientOrigin: [config.publicBase, CEDAR_LINK_ORIGIN],
    runtime,
    sourceReader,
    accountsEnabled,
    operations:
      operationsEnrollment &&
      ((current) =>
        websiteOperationsHandler(
          operationsEnrollment,
          async (range) => {
            const binding = current();
            const status = await binding.rescheduleDispatcher.status();
            const jobs = binding.db.collection("reschedule_requests");
            const now = new Date();
            const analytics = operationsAnalytics(
              await readOperationEvents(binding.db, range, now),
              range,
              now,
              status.staff,
            );
            const window = new Date(Date.now() - 7 * 86400000);
            const totals = await jobs
              .aggregate([
                {
                  $match: {
                    completedAt: { $gte: window },
                    status: { $in: ["committed", "rejected", "cancelled"] },
                  },
                },
                { $group: { _id: "$status", count: { $sum: 1 } } },
                { $project: { _id: 0, status: "$_id", count: 1 } },
              ])
              .toArray();
            const recent = await jobs
              .find(
                { completedAt: { $exists: true } },
                { projection: { _id: 0, status: 1, completedAt: 1 } },
              )
              .sort({ completedAt: -1 })
              .limit(20)
              .toArray();
            const hourAgo = new Date(Date.now() - 3600_000);
            const [lastSuccessful, activityTrend, ...mail] = await Promise.all([
              jobs.findOne(
                { staffOutcome: true },
                { sort: { completedAt: -1 }, projection: { completedAt: 1 } },
              ),
              jobs
                .aggregate([
                  { $match: { completedAt: { $gte: window } } },
                  {
                    $group: {
                      _id: {
                        $dateToString: {
                          date: "$completedAt",
                          format: "%Y-%m-%d",
                          timezone: "Asia/Beirut",
                        },
                      },
                      count: { $sum: 1 },
                    },
                  },
                  { $sort: { _id: 1 } },
                  { $project: { _id: 0, date: "$_id", count: 1 } },
                ])
                .toArray(),
              ...[
                [jobs, "emailState", "emailCompletedAt"],
                [
                  binding.db.collection("website_requests"),
                  "cancellationEmailState",
                  "cancellationEmailCompletedAt",
                ],
                [
                  binding.db.collection("hosted_lab_reports"),
                  "emailStatus",
                  "emailCompletedAt",
                ],
              ].map(async ([collection, stateField, dateField]) => {
                const count = await collection.countDocuments({
                  [stateField]: "failed",
                  [dateField]: { $gte: hourAgo },
                });
                if (count) return count;
                return (await collection.findOne(
                  { [stateField]: { $in: ["sent", "failed"] } },
                  { projection: { _id: 1 } },
                ))
                  ? 0
                  : null;
              }),
            ]);
            return {
              ...status,
              totals,
              recent,
              trend: activityTrend,
              analytics,
              failedEmails: await bookingEmailFailures(binding.db, config.key),
              lastSuccessfulAt: lastSuccessful?.completedAt,
              emailFailures: mail.some((value) => value !== null)
                ? mail.reduce((sum, count) => sum + (count ?? 0), 0)
                : null,
            };
          },
          Date.now,
          async (token, actor) => {
            const attempt = readBookingRetryToken(config.key, token);
            return attempt && current().bookingEmailRetry(attempt, actor);
          },
        )),
    validateConfig: validateHostedNormalConfig,
    failureMessage:
      "The capstone server may be waking or temporarily unavailable. Please retry; no booking is confirmed.",
  });
  return {
    ...application,
    async rescheduleDispatcher() {
      const { rescheduleDispatcher } = await runtime.ready();
      if (!rescheduleDispatcher) throw Error("Reschedule bridge unavailable");
      return rescheduleDispatcher;
    },
  };
}
