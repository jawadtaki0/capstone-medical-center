import RequestActionCount from "./RequestActionCount.jsx";
import "./staff-sidebar.css";

const labels = {
  workspace: ["Staff workspace navigation", "التنقّل في مساحة العمل"],
  today: ["Today", "اليوم"],
  assistant: ["AI Assistant", "المساعد الذكي"],
  activity: ["Activity & History", "النشاط والسجل"],
  clinic: ["Clinic", "العيادة"],
  frontDesk: ["Front desk", "الاستقبال"],
  lab: ["Lab", "المختبر"],
  administration: ["Administration", "الإدارة"],
  requests: ["Website requests", "طلبات الموقع"],
  patients: ["Patients", "المرضى"],
  bookings: ["Bookings", "الحجوزات"],
  queue: ["Queue", "قائمة الانتظار"],
  professionals: ["Professionals", "الأخصائيون"],
  schedule: ["Schedules", "الجداول"],
  serviceHours: ["Service hours", "ساعات العمل"],
  directory: ["Staff Directory", "دليل الموظفين"],
  "website-updates": ["Website updates", "تحديثات الموقع"],
  registry: ["Center settings", "إعدادات المركز"],
  profile: ["My Profile", "ملفي الشخصي"],
  roles: ["Assigned roles", "الأدوار المعيّنة"],
  Admin: ["Admin", "مسؤول"],
  "Clinic Admin": ["Clinic Admin", "مسؤول العيادة"],
  "Lab Admin": ["Lab Admin", "مسؤول المختبر"],
  Receptionist: ["Receptionist", "موظف الاستقبال"],
};

const icons = {
  today: "◷",
  assistant: "✦",
  patients: "☺",
  bookings: "▦",
  lab: "⚗",
  activity: "↺",
  requests: "◇",
  queue: "≡",
  professionals: "✚",
  schedule: "▤",
  directory: "▣",
  "website-updates": "◍",
  registry: "⚙",
  profile: "◉",
};

export default function StaffSidebar({
  roles,
  groups,
  capabilities,
  lang,
  setLang,
  view,
  busy,
  navigate,
  counts,
  phoneQueue,
  summaryError,
  intakeError,
  missingClinic,
  retry,
}) {
  const ar = lang === "ar";
  const t = (en, arabic) => (ar ? arabic : en);
  const label = (id) => labels[id]?.[ar ? 1 : 0] ?? id;
  const actionRows = [
    [
      t("Requests awaiting decision", "طلبات بانتظار القرار"),
      counts?.requestsAwaitingDecision,
      t("requests awaiting decision", "طلبات بانتظار القرار"),
    ],
    [
      t("Messages to send", "رسائل للإرسال"),
      counts?.messagesToSend,
      t("messages needing action", "رسائل تتطلّب إجراءً"),
    ],
    ...(phoneQueue
      ? [
          [
            t("Phone codes to send", "رموز هاتف للإرسال"),
            phoneQueue.count,
            t("phone codes to send", "رموز هاتف للإرسال"),
          ],
        ]
      : []),
  ];
  const link = (key) => (
    <button
      type="button"
      key={key}
      disabled={busy}
      aria-current={view === key ? "page" : undefined}
      className={`staff-sidebar-link${key === "requests" && actionRows.some(([, value]) => value > 0) ? " needs-action" : ""}`}
      onClick={() => navigate({ view: key })}
    >
      <span className="staff-sidebar-line">
        <span aria-hidden="true">{icons[key]}</span>
        <span>
          {label(
            key === "schedule" &&
              capabilities.serviceHours &&
              !capabilities.professionals
              ? "serviceHours"
              : key,
          )}
        </span>
      </span>
      {key === "requests" && (
        <span className="staff-request-sidebar-counts">
          {actionRows.map(([title, value, description], i) => (
            <span className="staff-request-count-row" key={title}>
              <span>{title}</span>
              <RequestActionCount
                value={value}
                label={description}
                stale={i < 2 && Boolean(summaryError)}
              />
            </span>
          ))}
        </span>
      )}
    </button>
  );
  return (
    <nav
      className="staff-sidebar"
      aria-label={label("workspace")}
      dir={ar ? "rtl" : "ltr"}
      lang={lang}
    >
      <h2>{t("Workspace", "مساحة العمل")}</h2>
      {["today", "assistant", "activity"].map(link)}
      {groups.map(({ id, links }) => (
        <div key={id}>
          <h2>{label(id)}</h2>
          {links.map(link)}
        </div>
      ))}
      {missingClinic && (
        <p className="staff-help">
          {t(
            "No Clinic assignment. Ask an Admin to check your access.",
            "لا يوجد تعيين للعيادة. اطلب من المسؤول التحقق من صلاحياتك.",
          )}
        </p>
      )}
      {summaryError && (
        <p className="staff-help" role="status">
          {t(
            "Action counts could not be refreshed. Any displayed counts are the last known values.",
            "تعذّر تحديث الأعداد. القيم المعروضة هي آخر قيم معروفة.",
          )}
        </p>
      )}
      {intakeError && (
        <div>
          <p className="staff-help" role="status">
            {t("Request sync unavailable.", "مزامنة الطلبات غير متاحة.")}
          </p>
          <button className="staff-button" type="button" onClick={retry}>
            {t("Retry", "إعادة المحاولة")}
          </button>
        </div>
      )}
      <div className="staff-sidebar-account">
        <div
          className="staff-sidebar-language"
          role="group"
          aria-label={t("Navigation language", "لغة التنقّل")}
        >
          <button
            type="button"
            aria-pressed={!ar}
            onClick={() => setLang("en")}
          >
            EN
          </button>
          <button type="button" aria-pressed={ar} onClick={() => setLang("ar")}>
            ع
          </button>
        </div>
        {link("profile")}
        <h2>{label("roles")}</h2>
        <ul>
          {roles.map((role) => (
            <li key={role}>{label(role)}</li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
