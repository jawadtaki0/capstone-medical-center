import { useEffect, useState } from "react";
import { activityLink } from "../../../../../shared/activity-handoff.mjs";
import {
  Heatmap,
  KeyMetrics,
  OperationsChart,
  Uptime,
} from "./OperationsCharts.jsx";
import overviewCopy from "./overview-copy.js";
import liveCopy from "./live-copy.js";
import "./overview.css";
import "./live.css";
import "./operations.css";

const apiPath =
  (import.meta.env.VITE_CAPSTONE_API_ORIGIN ?? "") + "/api/admin/operations";
const actions = ["created", "cancelled", "rescheduled"];
const reasonKeys = [
  "patient_request",
  "doctor_unavailable",
  "duplicate",
  "schedule_clash",
  "other",
];
const feedKinds = {
  request: ["new", "+"],
  cancel: ["can", "✕"],
  reschedule: ["res", "↻"],
  email_failed: ["mail", "!"],
};
const roles = ["sync", "email", "wa"];

export default function OperationsPage() {
  const [lang, setLang] = useState("en");
  const [live, setLive] = useState(false);
  const [range, setRange] = useState(14);
  const [paused, setPaused] = useState(false);
  const [form, setForm] = useState("");
  const [access, setAccess] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [retries, setRetries] = useState({});
  const ar = lang === "ar";
  const t = (en, arabic) => (ar ? arabic : en);
  const locale = t("en-GB", "ar-EG");
  const n = (value) => new Intl.NumberFormat(locale).format(value);
  const c = live ? liveCopy[lang] : overviewCopy[lang];
  const o = overviewCopy[lang];
  const date = (value) =>
    value
      ? new Intl.DateTimeFormat(locale, {
          timeZone: "Asia/Beirut",
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(value))
      : "—";
  const relative = (value) => {
    const minutes = Math.max(
      0,
      Math.floor((Date.now() - Date.parse(value)) / 60000),
    );
    const [count, unit] =
      minutes < 60
        ? [minutes, "minute"]
        : minutes < 1440
          ? [Math.floor(minutes / 60), "hour"]
          : [Math.floor(minutes / 1440), "day"];
    return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(
      -count,
      unit,
    );
  };
  useEffect(() => {
    if (!access || (live && paused)) return;
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch(apiPath + "?range=" + (live ? 7 : range), {
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          headers: { Authorization: "Bearer " + access },
          signal: controller.signal,
        });
        if (res.status === 403) {
          setAccess("");
          setData(null);
          setLive(false);
          setPaused(false);
          setError("denied");
          return;
        }
        if (!res.ok) throw Error();
        const payload = await res.json();
        if (!controller.signal.aborted) {
          setData(payload);
          setError("");
        }
      } catch {
        if (!controller.signal.aborted) setError("failed");
      }
    }
    void load();
    const interval =
      live && paused ? undefined : setInterval(load, live ? 5000 : 60000);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [access, live, paused, range, reload]);
  const analytics = data?.analytics;
  const queue = data?.queue;
  const availability = [
    [
      queue?.staff === "online"
        ? "ok"
        : queue?.staff === "offline"
          ? "warn"
          : "unknown",
      queue?.staff === "online"
        ? t("Online", "متصل")
        : queue?.staff === "offline"
          ? t("Offline", "غير متصل")
          : t("Status unknown", "الحالة غير معروفة"),
    ],
    [
      data?.health?.email === "alert"
        ? "warn"
        : data?.health?.email === "observed"
          ? "ok"
          : "unknown",
      data?.health?.email === "alert"
        ? t("Confirmed failures above the limit", "الإخفاقات المؤكدة فوق الحد")
        : data?.health?.email === "observed"
          ? t("Delivery observed", "تم رصد الإرسال")
          : t("Status unknown", "الحالة غير معروفة"),
    ],
    [
      "unknown",
      t(
        "Manual delivery · no status observation",
        "إرسال يدوي · لم تُرصد الحالة",
      ),
    ],
  ];
  const syncLag = data?.health?.staffSync === "delayed";
  const emailAlert = data?.health?.email === "alert";
  const alert = syncLag || emailAlert;
  const alertText = [
    emailAlert &&
      t(
        "More than two emails failed in the last hour.",
        "تعذّر إرسال أكثر من رسالتين خلال الساعة الماضية.",
      ),
    syncLag &&
      t(
        "Staff reschedule sync is more than ten minutes overdue.",
        "تأخّرت مزامنة تغيير المواعيد أكثر من عشر دقائق.",
      ),
  ]
    .filter(Boolean)
    .join(" ");
  function openFailed() {
    document.getElementById("fails")?.scrollIntoView({ block: "start" });
  }
  async function retryEmail(entry, key) {
    setRetries((prev) => ({ ...prev, [key]: "pending" }));
    try {
      const res = await fetch(apiPath + "/failed-emails/retry", {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + access,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ retry: entry.retry }),
      });
      setRetries((prev) => ({
        ...prev,
        [key]: res.status === 202 ? "queued" : "review",
      }));
    } catch {
      setRetries((prev) => ({ ...prev, [key]: "review" }));
    }
  }
  const [tip, setTip] = useState(null);
  const showTip = (event, text) => {
    const box = event.currentTarget.getBoundingClientRect();
    setTip({
      text,
      x: Math.min(box.left, window.innerWidth - 220),
      y: box.top,
    });
  };
  const tooltip = {
    onMouseLeave: () => setTip(null),
    onBlur: () => setTip(null),
  };
  const switches = (
    <div className="seg" aria-label={t("Operation views", "طرق عرض العمليات")}>
      <button
        aria-pressed={!live}
        onClick={() => {
          setLive(false);
          setTip(null);
        }}
      >
        {t("Overview", "نظرة عامة")}
      </button>
      <button
        aria-pressed={live}
        onClick={() => {
          setLive(true);
          setTip(null);
        }}
      >
        {t("Live", "مباشر")}
      </button>
    </div>
  );
  const groups = (
    <div className="strip cedar-services">
      {roles.map((id, index) => (
        <span className="svc" key={id}>
          <i
            className={
              { ok: "g", warn: "a", unknown: "u" }[availability[index][0]]
            }
          />
          {c[id]}
        </span>
      ))}
    </div>
  );
  const head = live ? (
    <>
      <div className="strip">
        <h1>{c.h1}</h1>
        <span className="live">
          <i />
          {paused ? t("Live feed paused", "النشاط المباشر متوقف") : c.updated}
        </span>
        <button className="btn" onClick={() => setPaused(!paused)}>
          {paused ? "▶ " + c.resume : "⏸ " + c.pause}
        </button>
        {switches}
      </div>
      {groups}
    </>
  ) : (
    <div className="head">
      <div>
        <div className="eyebrow">{c.eyebrow}</div>
        <h1>{c.h1}</h1>
        <p className="lead">{c.lead}</p>
      </div>
      <div className="cedar-head-actions">
        {switches}
        <div className="seg" aria-label={t("Reporting period", "الفترة")}>
          {[7, 14, 30].map((value) => (
            <button
              key={value}
              aria-pressed={range === value}
              onClick={() => setRange(value)}
            >
              {c["r" + value]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
  const failed = (
    <section className="card" id="fails">
      <h2>{c.fail}</h2>
      {!live && <p className="hint">{o.failH}</p>}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {c.cols.map((label) => (
                <th key={label}>{label}</th>
              ))}
              <th aria-label={t("Actions", "الإجراءات")} />
            </tr>
          </thead>
          <tbody>
            {data?.failedEmails?.length ? (
              data.failedEmails.map((entry, index) => {
                const key = entry.at + "::" + entry.template + "::" + index;
                const retry = retries[key];
                const needsReview =
                  entry.state === "unknown" || retry === "review";
                return (
                  <tr key={key}>
                    <td className="rel" title={date(entry.at)}>
                      {relative(entry.at)}
                    </td>
                    <td>
                      <b>
                        {entry.template === "cancellation"
                          ? t("Cancellation notice", "إشعار الإلغاء")
                          : c.tpl[1]}
                      </b>
                    </td>
                    <td dir="ltr">{entry.recipientMasked ?? "—"}</td>
                    <td>
                      <span
                        className={
                          "badge " + (needsReview ? "b-warn" : "b-bad")
                        }
                      >
                        {needsReview
                          ? t("Delivery unknown", "حالة الإرسال غير معروفة")
                          : t("Confirmed failure", "إخفاق مؤكّد")}
                      </span>
                    </td>
                    <td className="cedar-retry">
                      {entry.retry && !needsReview && (
                        <button
                          className="btn"
                          disabled={Boolean(retry)}
                          onClick={() => retryEmail(entry, key)}
                        >
                          {retry === "queued"
                            ? "✓ " + c.retried
                            : retry === "pending"
                              ? t("Sending…", "جارٍ الإرسال…")
                              : "↻ " + c.retry}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={5}>
                  {t(
                    "No email failures to review.",
                    "لا توجد إخفاقات بريد للمراجعة.",
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
  const peak = analytics?.heatmap.reduce(
    (best, entry) => (entry.count > (best?.count ?? 0) ? entry : best),
    null,
  );
  const day = (id) =>
    new Intl.DateTimeFormat(locale, {
      weekday: "long",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(2024, 0, 1 + id)));
  const counts = analytics?.kpis;
  return (
    <div
      className={live ? "cedar-live" : "cedar-overview"}
      dir={ar ? "rtl" : "ltr"}
      lang={lang}
    >
      <header className="top">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            C
          </div>
          <div>
            Cedar Staff<small>{o.eyebrow}</small>
          </div>
        </div>
        <span className="sp" />
        <div className="seg" aria-label={t("Language", "اللغة")}>
          <button aria-pressed={!ar} onClick={() => setLang("en")}>
            EN
          </button>
          <button aria-pressed={ar} onClick={() => setLang("ar")}>
            ع
          </button>
        </div>
        {access && (
          <button
            className="btn"
            onClick={() => {
              setAccess("");
              setData(null);
              setLive(false);
              setPaused(false);
              setRetries({});
            }}
          >
            {t("Close access", "إنهاء الوصول")}
          </button>
        )}
      </header>
      <div className={live ? "shell" : "wrap"}>
        {live && access && (
          <nav
            className="rail"
            aria-label={t("Operations navigation", "تنقّل العمليات")}
          >
            <button
              className="btn"
              aria-label={t("Overview", "نظرة عامة")}
              onClick={() => setLive(false)}
            >
              ▤
            </button>
            <button
              className="act"
              aria-label={t("Live", "مباشر")}
              aria-current="page"
            >
              ◔
            </button>
            <button className="btn" aria-label={c.fail} onClick={openFailed}>
              ✉
            </button>
            <button
              className="btn"
              aria-label={t("Service uptime", "وقت عمل الخدمات")}
              onClick={() =>
                document
                  .getElementById("cedar-service-uptime")
                  ?.scrollIntoView()
              }
            >
              ⚙
            </button>
          </nav>
        )}
        <main className="cedar-ops-main">
          {access && head}
          {!access && (
            <section className="card cedar-access">
              <div className="eyebrow">{o.eyebrow}</div>
              <h1>{o.h1}</h1>
              <p className="lead">{o.lead}</p>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!form.trim()) return;
                  setError("");
                  setAccess(form.trim());
                  setForm("");
                }}
              >
                <label>
                  {t(
                    "Staff Administrator access code",
                    "رمز وصول مدير الموظفين",
                  )}
                  <input
                    type="password"
                    required
                    autoComplete="off"
                    value={form}
                    onChange={(event) => setForm(event.target.value)}
                  />
                </label>
                <button className="btn pri">
                  {t("Open operations", "فتح العمليات")}
                </button>
              </form>
            </section>
          )}
          {error && (
            <div className="card" role="alert">
              {error === "denied"
                ? t(
                    "A current Staff Administrator access code is required.",
                    "يلزم رمز وصول ساري من مدير الموظفين.",
                  )
                : t(
                    "Operations could not be loaded.",
                    "تعذّر تحميل العمليات.",
                  )}{" "}
              {access && (
                <button
                  className="btn"
                  onClick={() => setReload((value) => value + 1)}
                >
                  {c.retry}
                </button>
              )}
            </div>
          )}
          {access && !data && !error && (
            <div role="status" className="cedar-skeleton">
              <span className="cedar-sr">
                {t("Loading operations…", "جارٍ تحميل العمليات…")}
              </span>
              <div className="kpis">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="sk" />
                ))}
              </div>
              <div className="sk" />
            </div>
          )}
          {access && analytics && (
            <>
              {live ? (
                alert && (
                  <div className="alert" role="alert">
                    ⚠ <span>{alertText}</span>
                    <button className="btn" onClick={openFailed}>
                      {c.review}
                    </button>
                  </div>
                )
              ) : (
                <div
                  className={"hero " + (alert ? "warn" : "ok")}
                  role={alert ? "alert" : undefined}
                >
                  <div className="big">
                    <span>
                      {alert
                        ? "!"
                        : availability.every(([state]) => state === "ok")
                          ? "✓"
                          : "i"}
                    </span>
                  </div>
                  <div>
                    <h2>
                      {alert
                        ? c.warnT
                        : availability.every(([state]) => state === "ok")
                          ? c.okT
                          : t("Service status", "حالة الخدمات")}
                    </h2>
                    <p>
                      {alert
                        ? alertText
                        : availability.every(([state]) => state === "ok")
                          ? c.okS
                          : t(
                              "See the latest observed status for each service below.",
                              "راجع آخر حالة مرصودة لكل خدمة أدناه.",
                            )}
                    </p>
                  </div>
                  <button className="btn" onClick={openFailed}>
                    {c.review}
                  </button>
                </div>
              )}
              <KeyMetrics
                {...{ live, c, n, openFailed }}
                kpis={live ? (analytics.todayKpis ?? counts) : counts}
                link={(i) =>
                  activityLink(actions[i], live ? "today" : range + "d")
                }
              />
              {live ? (
                <div className="grid g1">
                  <section className="card">
                    <h2>{c.hourly}</h2>
                    <p className="hint">{c.hourlyH}</p>
                    <OperationsChart
                      live
                      values={(
                        analytics.hourlyRequests ?? analytics.hourly
                      ).map((row) => row.today)}
                      other={(analytics.hourlyRequests ?? analytics.hourly).map(
                        (row) => row.lastWeek,
                      )}
                      points={analytics.hourly.map(
                        (row) => n(row.hour) + ":00",
                      )}
                      label={c.hourly}
                      {...{ n, showTip, tooltip }}
                    />
                    <div className="legend">
                      <span>
                        <i className="cedar-series-primary" />
                        {c.today}
                      </span>
                      <span>
                        <i className="cedar-series-previous" />
                        {c.last}
                      </span>
                    </div>
                  </section>
                  <section className="card">
                    <h2>{c.feed}</h2>
                    <p className="hint">{c.feedH}</p>
                    <div className="feed" aria-live={paused ? "off" : "polite"}>
                      {analytics.recent.length ? (
                        analytics.recent.map(({ kind, at }, i) => {
                          const [key, icon] = feedKinds[kind];
                          return (
                            <div className="fi" key={at + kind + i}>
                              <span
                                className={"dot t-" + key}
                                aria-hidden="true"
                              >
                                {icon}
                              </span>
                              <div>
                                <b>{c["e_" + key]}</b>
                                <span title={date(at)}>{relative(at)}</span>
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <p>{t("No recent activity.", "لا يوجد نشاط حديث.")}</p>
                      )}
                    </div>
                  </section>
                </div>
              ) : (
                <div className="row r2">
                  <section className="card">
                    <h2>{c.trend}</h2>
                    <p className="hint">{c.trendH}</p>
                    <OperationsChart
                      values={analytics.daily.map((row) => row.requests)}
                      points={analytics.daily.map((row) =>
                        new Intl.DateTimeFormat(locale, {
                          day: "numeric",
                          month: "short",
                          timeZone: "UTC",
                        }).format(new Date(row.date)),
                      )}
                      label={c.trend}
                      {...{ n, showTip, tooltip }}
                    />
                  </section>
                  <section className="card">
                    <h2>{c.ins}</h2>
                    <div className="insight">
                      <span className="ico">▦</span>
                      <div>
                        <b>
                          {peak
                            ? t(
                                "Busiest recorded slot",
                                "أكثر فترة مسجّلة ازدحامًا",
                              )
                            : t(
                                "No requests in the heatmap period",
                                "لا طلبات في فترة الخريطة الحرارية",
                              )}
                        </b>
                        {peak && (
                          <span>
                            {day(peak.weekday)} · {n(peak.hour)}:00 ·{" "}
                            {n(peak.count)} {c.reqs}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="insight">
                      <span className="ico">↻</span>
                      <div>
                        <b>
                          {t(
                            "Reschedules in this period",
                            "تغييرات المواعيد في هذه الفترة",
                          )}
                        </b>
                        <span>{n(counts.reschedules.value)}</span>
                      </div>
                    </div>
                    <div className="insight">
                      <span className="ico">✉</span>
                      <div>
                        <b>
                          {t(
                            "Confirmed email failures",
                            "الإخفاقات البريدية المؤكّدة",
                          )}
                        </b>
                        <span>{n(counts.emailFailures.value)}</span>
                      </div>
                    </div>
                  </section>
                </div>
              )}
              {live ? (
                <div className="grid g2">
                  <section className="card" id="cedar-service-uptime">
                    <h2>{c.up}</h2>
                    <p className="hint">
                      {t(
                        "Only recorded observations are shown.",
                        "تُعرض المشاهدات المسجّلة فقط.",
                      )}
                    </p>
                    <Uptime
                      {...{ analytics, c, availability, t, showTip, tooltip }}
                    />
                  </section>
                  <section className="card">
                    <h2>{c.heat}</h2>
                    <p className="hint">{c.heatH}</p>
                    <Heatmap
                      {...{ analytics, n, day, c, t, showTip, tooltip }}
                    />
                    {peak && (
                      <div className="hl">
                        ▦ {t("Busiest slot", "أكثر فترة ازدحامًا")} ·{" "}
                        {day(peak.weekday)} {n(peak.hour)}:00
                      </div>
                    )}
                  </section>
                </div>
              ) : (
                <>
                  <div className="row r2">
                    <section className="card">
                      <h2>{c.health}</h2>
                      <p className="hint">{c.healthH}</p>
                      {roles.map((id, i) => (
                        <div className="hs" key={id}>
                          <span
                            className={
                              "d " +
                              { ok: "g", warn: "a", unknown: "u" }[
                                availability[i][0]
                              ]
                            }
                          />
                          <div>
                            <b>{c[id]}</b>
                            <small>{availability[i][1]}</small>
                          </div>
                          <span className={"badge b-" + availability[i][0]}>
                            {availability[i][0] === "ok"
                              ? c.okB
                              : availability[i][0] === "warn"
                                ? c.warnB
                                : t("Unknown", "غير معروف")}
                          </span>
                        </div>
                      ))}
                    </section>
                    <section className="card">
                      <h2>{c.reasons}</h2>
                      <p className="hint">
                        {t("Recorded cancellations", "الإلغاءات المسجّلة")}
                      </p>
                      {reasonKeys.map((key, i) => {
                        const value =
                          analytics.cancellationReasons.find(
                            (row) => row.key === key,
                          )?.count ?? 0;
                        return (
                          <div className="bar" key={key}>
                            <span>{c.rs[i]}</span>
                            <div className="tr">
                              <i
                                style={{
                                  width:
                                    (value /
                                      Math.max(
                                        1,
                                        ...analytics.cancellationReasons.map(
                                          (row) => row.count,
                                        ),
                                      )) *
                                      100 +
                                    "%",
                                  background: "var(--c" + (i + 1) + ")",
                                }}
                              />
                            </div>
                            <b>{n(value)}</b>
                          </div>
                        );
                      })}
                    </section>
                  </div>
                  <section className="card cedar-heat-panel">
                    <h2>{c.heat}</h2>
                    <p className="hint">{c.heatH}</p>
                    <Heatmap
                      {...{ analytics, n, day, c, t, showTip, tooltip }}
                    />
                  </section>
                </>
              )}
              {failed}
              {queue && (
                <div
                  className="cedar-queue rel"
                  aria-label={t("Reschedule queue", "طلبات تغيير المواعيد")}
                >
                  <span>
                    {t("Waiting requests", "الطلبات المنتظرة")} {n(queue.count)}
                  </span>
                  <span>
                    {t("Oldest waiting request", "أقدم طلب منتظر")}{" "}
                    {date(queue.oldest)}
                  </span>
                  <span>
                    {t("Staff connection", "اتصال الموظفين")} ·{" "}
                    {availability[0][1]}{" "}
                    {queue.durationMs != null &&
                      "· " +
                        n(Math.floor(queue.durationMs / 60000)) +
                        " " +
                        t("minutes", "دقائق")}
                  </span>
                </div>
              )}
            </>
          )}
        </main>
      </div>
      {tip && (
        <div
          role="tooltip"
          className="tt cedar-visible-tip"
          style={{ left: Math.max(6, tip.x), top: Math.max(4, tip.y - 33) }}
        >
          {tip.text}
        </div>
      )}
    </div>
  );
}
