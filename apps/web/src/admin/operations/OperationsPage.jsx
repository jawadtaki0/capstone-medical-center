import { useEffect, useState } from "react";
import "./operations.css";

export default function OperationsPage() {
  const [ar, setAr] = useState(false),
    [live, setLive] = useState(false),
    [dark, setDark] = useState(false),
    [paused, setPaused] = useState(false);
  const [input, setInput] = useState(""),
    [access, setAccess] = useState(""),
    [data, setData] = useState(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const t = (en, arabic) => (ar ? arabic : en);
  useEffect(() => {
    if (!access) return;
    const controller = new AbortController();
    const origin = import.meta.env.VITE_CAPSTONE_API_ORIGIN ?? "";
    const load = async () => {
      try {
        const response = await fetch(origin + "/api/admin/operations", {
          headers: { Authorization: "Bearer " + access },
          cache: "no-store",
          credentials: "omit",
          signal: controller.signal,
        });
        if (response.status === 403) {
          setAccess("");
          setData(null);
          setError("denied");
          return;
        }
        if (!response.ok) throw Error();
        setData(await response.json());
        setError("");
      } catch {
        if (!controller.signal.aborted) setError("failed");
      }
    };
    void load();
    const interval = paused ? null : setInterval(load, live ? 5000 : 60000);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [access, live, paused, retry]);
  const labels = {
    committed: t("Completed", "مكتملة"),
    rejected: t("Rejected", "مرفوضة"),
    cancelled: t("Cancelled", "ملغاة"),
  };
  const stamp = (value) =>
    value
      ? new Intl.DateTimeFormat(ar ? "ar-LB" : "en-GB", {
          timeZone: "Asia/Beirut",
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(value))
      : "—";
  const queue = data?.queue;
  return (
    <main
      className="cedar-ops"
      data-theme={dark ? "dark" : "light"}
      dir={ar ? "rtl" : "ltr"}
      lang={ar ? "ar" : "en"}
    >
      <header>
        <h1>{t("Website Operations", "عمليات الموقع")}</h1>
        <div className="cedar-ops-buttons">
          <button onClick={() => setAr(!ar)}>
            {ar ? "English" : "العربية"}
          </button>
          <button aria-pressed={dark} onClick={() => setDark(!dark)}>
            {t("Dark mode", "الوضع الداكن")}
          </button>
        </div>
      </header>
      {!access && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setError("");
            setAccess(input.trim());
            setInput("");
          }}
        >
          <label>
            {t("Staff Administrator access code", "رمز وصول مدير الموظفين")}{" "}
            <input
              type="password"
              required
              value={input}
              onChange={(event) => setInput(event.target.value)}
              autoComplete="off"
            />
          </label>
          <button>{t("Open operations", "فتح العمليات")}</button>
        </form>
      )}
      {error && (
        <p role="alert">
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
            <button onClick={() => setRetry(retry + 1)}>
              {t("Retry", "أعد المحاولة")}
            </button>
          )}
        </p>
      )}
      {access && (
        <>
          <nav
            className="cedar-ops-buttons"
            aria-label={t("View", "طريقة العرض")}
          >
            <button aria-pressed={!live} onClick={() => setLive(false)}>
              {t("Overview", "نظرة عامة")}
            </button>
            <button
              aria-pressed={live}
              onClick={() => {
                setLive(true);
                setDark(true);
              }}
            >
              {t("Live", "مباشر")}
            </button>
            {live && (
              <button aria-pressed={paused} onClick={() => setPaused(!paused)}>
                {paused ? t("Resume", "استئناف") : t("Pause", "إيقاف مؤقت")}
              </button>
            )}
            <button
              onClick={() => {
                setAccess("");
                setData(null);
              }}
            >
              {t("Close access", "إنهاء الوصول")}
            </button>
          </nav>
          {!data && !error && (
            <p role="status">
              {t("Loading operations…", "جارٍ تحميل العمليات…")}
            </p>
          )}
          {data?.health && (
            <section aria-label={t("Operational health", "الحالة التشغيلية")}>
              {(data.health.email === "alert" ||
                data.health.staffSync === "delayed") && (
                <p role="alert">
                  {data.health.email === "alert" &&
                    t(
                      "More than two emails failed in the last hour. ",
                      "تعذّر إرسال أكثر من رسالتين خلال الساعة الماضية. ",
                    )}
                  {data.health.staffSync === "delayed" &&
                    t(
                      "Staff reschedule sync is more than ten minutes overdue.",
                      "تأخّرت مزامنة تغيير المواعيد مع الموظفين أكثر من عشر دقائق.",
                    )}
                </p>
              )}
              {data.health.email === "unknown" && (
                <p>
                  {t(
                    "Email delivery status is unknown.",
                    "حالة إرسال البريد غير معروفة.",
                  )}
                </p>
              )}
              {data.health.staffSync === "unknown" && (
                <p>
                  {t(
                    "Staff sync status is unknown.",
                    "حالة مزامنة الموظفين غير معروفة.",
                  )}
                </p>
              )}
            </section>
          )}
          {queue && (
            <div className="cedar-ops-grid">
              <article>
                <h2>{t("Waiting requests", "الطلبات المنتظرة")}</h2>
                <strong>{queue.count}</strong>
              </article>
              <article>
                <h2>{t("Oldest waiting request", "أقدم طلب منتظر")}</h2>
                <strong>{stamp(queue.oldest)}</strong>
              </article>
              <article>
                <h2>{t("Staff connection", "اتصال الموظفين")}</h2>
                <strong>
                  {
                    {
                      online: t("Online", "متصل"),
                      offline: t("Offline", "غير متصل"),
                      unknown: t("Unknown", "غير معروف"),
                    }[queue.staff]
                  }
                </strong>
                {queue.durationMs != null && (
                  <p>
                    {new Intl.NumberFormat(ar ? "ar-LB" : "en").format(
                      Math.floor(queue.durationMs / 60000),
                    )}{" "}
                    {t("minutes", "دقائق")}
                  </p>
                )}
              </article>
            </div>
          )}
          {data && (
            <section>
              <h2>{t("Recent outcomes", "النتائج الأخيرة")}</h2>
              <ul>
                {Object.keys(labels).map((status) => (
                  <li key={status}>
                    {labels[status]}{" "}
                    <meter
                      min="0"
                      max={Math.max(1, ...data.totals.map((x) => x.count))}
                      value={
                        data.totals.find((x) => x.status === status)?.count ?? 0
                      }
                      aria-label={labels[status]}
                    />{" "}
                    {data.totals.find((x) => x.status === status)?.count ?? 0}
                  </li>
                ))}
              </ul>
              {data.recent.length ? (
                <ol>
                  {data.recent.map((entry, i) => (
                    <li key={i}>
                      {labels[entry.status]} · {stamp(entry.completedAt)}
                    </li>
                  ))}
                </ol>
              ) : (
                <p>{t("No recent outcomes.", "لا توجد نتائج حديثة.")}</p>
              )}
            </section>
          )}
          {data && !live && (
            <section aria-labelledby="cedar-ops-trend">
              <h2 id="cedar-ops-trend">
                {t("Results by Beirut date", "النتائج حسب تاريخ بيروت")}
              </h2>
              {data.trend.length ? (
                <ul>
                  {data.trend.map(({ date, count }) => (
                    <li key={date}>
                      <bdi>{date}</bdi>{" "}
                      <meter
                        min="0"
                        max={Math.max(...data.trend.map((row) => row.count))}
                        value={count}
                        aria-label={date}
                      />{" "}
                      {count}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>
                  {t(
                    "No recorded results in the last seven days.",
                    "لا نتائج مسجّلة في الأيام السبعة الماضية.",
                  )}
                </p>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
