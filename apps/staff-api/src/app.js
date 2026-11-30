import express from "express";
import helmet from "helmet";
import { createAuthService } from "./auth.js";
import { createMatcher } from "./assistant/matcher.js";
import { StaffError, publicError, unavailable } from "./errors.js";

const loopback = (address) =>
  ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(address);
function bearer(request) {
  const value = request.get("Authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(value);
  if (!match)
    throw new StaffError(
      "authentication_failed",
      "Sign in again to continue.",
      401,
    );
  return match[1];
}

export function hasStaffLab({ demoMode, database, testReview }) {
  return Boolean(
    demoMode &&
      (database === "capstone_staff_dev" ||
        (database === "capstone_staff_test" && testReview)),
  );
}

export function createApp({
  db,
  client,
  vault,
  clock = () => new Date(),
  demoMode = false,
  contactDelivery,
  requestIntegration = null,
  publicationDeliveryConfigured = false,
  publicationDeliveryBlocked = false,
  assistantMatcher = createMatcher(),
  operationsEnrollment,
} = {}) {
  const app = express();
  const labEnabled = hasStaffLab({
    demoMode,
    database: db?.databaseName,
    testReview: process.env.CEDAR_LAB_REVIEW === "1",
  });
  const assistantLabEnabled =
    labEnabled &&
    (db?.databaseName === "capstone_staff_test" ||
      (requestIntegration?.mode === "normal-hosted" &&
        Boolean(requestIntegration.transport.lab)));
  const auth =
    db && client && vault
      ? createAuthService({
          db,
          client,
          vault,
          clock,
          contactDelivery,
          requestIntegration,
          publicationDeliveryConfigured,
          publicationDeliveryBlocked,
          assistantMatcher,
          labEnabled,
          assistantLabEnabled,
          operationsEnrollment,
        })
      : null;
  app.locals.processPatientReschedule = (command) =>
    auth.bookings.processPatientReschedule(command);
  app.locals.websiteRequests = () => auth?.websiteRequests;
  app.locals.reconcileQueue = () => auth?.queue.reconcile();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use(helmet());
  app.use((request, response, next) => {
    response.set("Cache-Control", "no-store");
    if (demoMode) {
      if (
        !loopback(request.socket.remoteAddress) ||
        !["localhost", "127.0.0.1", "[::1]"].includes(request.hostname)
      ) {
        next(
          new StaffError(
            "transport_denied",
            "This demonstration is restricted to this computer.",
            403,
          ),
        );
        return;
      }
    } else if (!request.secure) {
      next(
        new StaffError(
          "transport_denied",
          "A trusted secure connection is required.",
          403,
        ),
      );
      return;
    }
    // The desktop's allowlisted main-process bridge uses explicit tokens and no
    // ambient cookies. Unrelated browser origins cannot call setup or sign-in.
    const origin = request.get("Origin");
    if (origin && origin !== "app://staff") {
      next(
        new StaffError(
          "origin_denied",
          "This request is not from the trusted staff application.",
          403,
        ),
      );
      return;
    }
    if (
      !["GET", "HEAD"].includes(request.method) &&
      !request.is("application/json")
    ) {
      next(
        new StaffError("json_required", "Send an explicit JSON request.", 415),
      );
      return;
    }
    next();
  });
  app.use(express.json({ limit: "16kb", strict: true }));
  const route = (handler) => async (request, response) => {
    if (!auth) throw unavailable();
    response.json(await handler(auth, request));
  };
  const source = (request) => request.socket.remoteAddress;
  app.get(
    "/health",
    route((service) => service.health()),
  );
  app.get(
    "/setup/status",
    route((service) => service.setupStatus()),
  );
  app.post(
    "/setup/claim",
    route((service, request) =>
      service.claimSetup(request.body, source(request)),
    ),
  );
  app.post(
    "/auth/login",
    route((service, request) => service.login(request.body, source(request))),
  );
  app.post(
    "/account/setup",
    route((service, request) =>
      service.assignedAccountSetup(request.body, source(request)),
    ),
  );
  app.post(
    "/auth/reverify/start",
    route((service, request) =>
      service.reverifyStart(bearer(request), request.body, source(request)),
    ),
  );
  app.post(
    "/auth/reverify/complete",
    route((service, request) =>
      service.reverifyComplete(bearer(request), request.body, source(request)),
    ),
  );
  app.post(
    "/mfa/enroll",
    route((service, request) => service.enroll(request.body, source(request))),
  );
  app.post(
    "/mfa/complete",
    route((service, request) =>
      service.completeMfa(request.body, source(request)),
    ),
  );
  app.post(
    "/mfa/backup",
    route((service, request) =>
      service.useBackup(request.body, source(request)),
    ),
  );
  app.post(
    "/mfa/acknowledge",
    route((service, request) => service.acknowledge(bearer(request))),
  );
  app.get(
    "/auth/session",
    route((service, request) => service.readSession(bearer(request))),
  );
  app.post(
    "/auth/activity",
    route((service, request) => service.activity(bearer(request))),
  );
  app.post(
    "/auth/logout",
    route((service, request) => service.logout(bearer(request))),
  );
  app.post(
    "/activity/history",
    route((service, request) =>
      service.activityHistory(bearer(request), request.body),
    ),
  );
  app.post(
    "/operations/access",
    route((service, request) => service.operationsAccess(bearer(request))),
  );
  app.get(
    "/workspace",
    route((service, request) => service.workspace(bearer(request))),
  );
  for (const [path, action] of [
    ["start", "start"],
    ["identity", "identify"],
    ["complete", "complete"],
    ["cancel", "cancel"],
  ]) {
    app.post(
      `/password/change/${path}`,
      route((service, request) =>
        service.passwordChange[action](bearer(request), request.body),
      ),
    );
  }
  for (const action of ["sessions", "list", "checkIn", "transition", "admit"]) {
    app.post(
      `/queue/${action}`,
      route((service, request) =>
        service.queue[action](bearer(request), request.body),
      ),
    );
  }
  for (const action of [
    "sessions",
    "review",
    "confirm",
    "list",
    "cancel",
    "affected",
    "upcoming",
    "reschedule",
  ]) {
    app.post(
      `/bookings/${action}`,
      route((service, request) =>
        service.bookings[action](bearer(request), request.body),
      ),
    );
  }
  app.post(
    "/bookings/reschedule-assistant",
    route((service, request) =>
      service.bookings.reschedule(bearer(request), request.body, "staff_ai"),
    ),
  );
  for (const action of [
    "list",
    "notices",
    "refresh",
    "detail",
    "markCancellationSeen",
    "link",
    "createPatient",
    "notes",
    "review",
    "confirm",
    "reconcileBooking",
    "reject",
    "cancel",
    "rotate",
    "notification",
    "bookingNoticeLookup",
    "phoneVerification",
  ]) {
    app.post(
      `/website-requests/${action}`,
      route((service, request) =>
        service.websiteRequests[action](bearer(request), request.body),
      ),
    );
  }
  app.post(
    "/summary/read",
    route((service, request) => service.summary.read(bearer(request))),
  );
  app.post(
    "/summary/viewed",
    route((service, request) =>
      service.summary.viewed(bearer(request), request.body),
    ),
  );
  if (labEnabled)
    app.post(
      "/lab",
      route((service, request) => service.lab(bearer(request), request.body)),
    );
  for (const action of ["message", "alternatives"])
    app.post(
      `/assistant/${action}`,
      route((service, request) =>
        service.assistant[action](bearer(request), request.body),
      ),
    );
  for (const [path, action] of [
    ["chats", "list"],
    ["chat", "read"],
    ["delete", "remove"],
    ["outcome", "outcome"],
  ])
    app.post(
      `/assistant/${path}`,
      route((service, request) =>
        service.assistantChats[action](bearer(request), request.body),
      ),
    );
  // Fixed, permission-checked staff operations; no generic collection browser.
  for (const action of [
    "search",
    "read",
    "check",
    "create",
    "update",
    "reuse",
    "reconcile",
  ]) {
    app.post(
      `/patients/${action}`,
      route((service, request) =>
        service.patients[action](bearer(request), request.body),
      ),
    );
  }
  for (const action of [
    "request",
    "verify",
    "resend",
    "factor",
    "redeem",
    "complete",
    "enrollment",
    "enroll",
    "backups",
    "acknowledge",
    "status",
    "cancel",
    "provePassword",
    "replace",
  ]) {
    app.post(
      `/recovery/${action}`,
      route((service, request) =>
        service.recovery[action](request.body, source(request)),
      ),
    );
  }
  app.post(
    "/staff/:id/recovery",
    route((service, request) =>
      service.recovery.assist(bearer(request), request.params.id, request.body),
    ),
  );
  app.post(
    "/staff/:id/recovery/revoke",
    route((service, request) =>
      service.recovery.revokeAssistance(
        bearer(request),
        request.params.id,
        request.body,
      ),
    ),
  );
  app.get(
    "/staff",
    route((service, request) => service.management.directory(bearer(request))),
  );
  app.post(
    "/staff",
    route((service, request) =>
      service.management.create(bearer(request), request.body),
    ),
  );
  app.get(
    "/profiles/me",
    route((service, request) => service.management.ownProfile(bearer(request))),
  );
  app.post(
    "/profiles/me/contact",
    route((service, request) =>
      service.management.updateContact(bearer(request), request.body),
    ),
  );
  app.get(
    "/contacts/status",
    route((service, request) => service.contacts.status(bearer(request))),
  );
  for (const [path, method] of [
    ["admin-status", "phoneAdminStatus"],
    ["prepare", "phonePrepare"],
    ["opened", "phoneOpened"],
  ])
    app.post(
      `/contacts/phone/${path}`,
      route((service, request) =>
        service.contacts[method](bearer(request), request.body),
      ),
    );
  app.post(
    "/contacts/identity/start",
    route((service, request) =>
      service.contacts.start(bearer(request), request.body),
    ),
  );
  app.post(
    "/contacts/identity/complete",
    route((service, request) =>
      service.contacts.identity(bearer(request), request.body),
    ),
  );
  app.post(
    "/contacts/resend",
    route((service, request) =>
      service.contacts.resend(bearer(request), request.body),
    ),
  );
  app.post(
    "/contacts/cancel",
    route((service, request) =>
      service.contacts.cancel(bearer(request), request.body),
    ),
  );
  app.post(
    "/contacts/complete",
    route((service, request) =>
      service.contacts.complete(bearer(request), request.body),
    ),
  );
  app.get(
    "/staff/:id/profile",
    route((service, request) =>
      service.management.profile(bearer(request), request.params.id),
    ),
  );
  app.post(
    "/staff/:id/profile",
    route((service, request) =>
      service.management.updateProfile(
        bearer(request),
        request.params.id,
        request.body,
      ),
    ),
  );
  app.post(
    "/staff/:id/roles",
    route((service, request) =>
      service.management.changeRoles(
        bearer(request),
        request.params.id,
        request.body,
      ),
    ),
  );
  app.post(
    "/staff/:id/status",
    route((service, request) =>
      service.management.changeStatus(
        bearer(request),
        request.params.id,
        request.body,
      ),
    ),
  );
  app.post(
    "/staff/:id/setup-code",
    route((service, request) =>
      service.management.replaceSetupCode(
        bearer(request),
        request.params.id,
        request.body,
      ),
    ),
  );
  app.post(
    "/staff/:id/email/release",
    route((service, request) =>
      service.contacts.releaseEmail(
        bearer(request),
        request.params.id,
        request.body,
      ),
    ),
  );
  app.get(
    "/operations",
    route((service, request) => service.operations.read(bearer(request))),
  );
  for (const action of [
    "save",
    "grants",
    "publish",
    "preview",
    "retry",
    "review",
  ]) {
    app.post(
      `/operations/${action}`,
      route((service, request) =>
        service.operations[action](bearer(request), request.body),
      ),
    );
  }
  app.use((_request, _response, next) =>
    next(
      new StaffError(
        "route_not_found",
        "This staff action is not available.",
        404,
      ),
    ),
  );
  app.use((error, _request, response, _next) => {
    const normalized =
      error?.type === "entity.parse.failed"
        ? new StaffError("invalid_json", "Send a valid JSON object.")
        : error?.type === "entity.too.large"
          ? new StaffError(
              "request_too_large",
              "This request is too large.",
              413,
            )
          : error;
    const safe = publicError(normalized);
    if (safe.status === 429) response.set("Retry-After", "900");
    response.status(safe.status).json(safe.body);
  });
  return app;
}
