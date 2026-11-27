import { useEffect, useState } from "react";

export default function ActivityPage({ api, admin }) {
  const [ar, setAr] = useState(false),
    [dark, setDark] = useState(false);
  const [filters, setFilters] = useState({
    query: "",
    source: "",
    range: "7d",
    action: "",
  });
  const [items, setItems] = useState(null),
    [active, setActive] = useState(null),
    [timeline, setTimeline] = useState([]),
    [shown, setShown] = useState(""),
    [error, setError] = useState(""),
    [access, setAccess] = useState(""),
    [reload, setReload] = useState(0);
  const t = (en, arabic) => (ar ? arabic : en);
  const update = (key, value) =>
    setFilters((current) => ({ ...current, [key]: value }));
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const result = await api.activityHistory(filters);
        if (current) {
          setItems(result.items);
          setError("");
        }
      } catch {
        if (current)
          setError(t("Activity could not be loaded.", "تعذّر تحميل النشاط."));
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [filters, reload, ar]);
  useEffect(() => {
    if (!active) return;
    let current = true;
    api.activityHistory({ recordId: active.recordId }).then(
      (result) => {
        if (current) setTimeline(result.items);
      },
      () => {
        if (current)
          setError(
            t("The timeline could not be loaded.", "تعذّر تحميل السجل."),
          );
      },
    );
    return () => {
      current = false;
    };
  }, [active, ar]);
  const format = (value) =>
    new Intl.DateTimeFormat(ar ? "ar-LB" : "en-GB", {
      timeZone: "Asia/Beirut",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  const label = (value) =>
    ({
      confirmed: t("Confirmed", "مؤكّد"),
      rescheduled: t("Rescheduled", "تغيير الموعد"),
      cancelled: t("Cancelled", "ملغى"),
      ordered: t("Lab order created", "أُنشئ طلب مختبر"),
      collect: t("Specimen collected", "تم جمع العينة"),
      "release-report": t("Report released", "صدر التقرير"),
      staff_app: t("Staff app", "تطبيق الموظفين"),
      website: t("Website", "الموقع"),
      staff_ai: t("Staff AI", "مساعد الموظفين"),
      system: t("System", "النظام"),
    })[value] ?? value;
  return (
    <section
      dir={ar ? "rtl" : "ltr"}
      lang={ar ? "ar" : "en"}
      style={
        dark
          ? {
              background: "#111f2a",
              color: "#e8f2f8",
              padding: "1rem",
              colorScheme: "dark",
            }
          : undefined
      }
    >
      <h1 tabIndex={-1}>{t("Activity & History", "النشاط والسجل")}</h1>
      <div className="staff-actions">
        <button onClick={() => setAr(!ar)}>{ar ? "English" : "العربية"}</button>
        <button aria-pressed={dark} onClick={() => setDark(!dark)}>
          {t("Dark mode", "الوضع الداكن")}
        </button>
      </div>
      <div className="staff-form-grid">
        <label>
          {t("Search activity", "البحث في النشاط")}
          <input
            value={filters.query}
            onChange={(e) => update("query", e.target.value)}
          />
        </label>
        <label>
          {t("Source", "المصدر")}
          <select
            value={filters.source}
            onChange={(e) => update("source", e.target.value)}
          >
            <option value="">{t("All", "الكل")}</option>
            {["staff_app", "website", "staff_ai", "system"].map((x) => (
              <option key={x} value={x}>
                {label(x)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Period", "الفترة")}
          <select
            value={filters.range}
            onChange={(e) => update("range", e.target.value)}
          >
            <option value="all">{t("All time", "كل الفترات")}</option>
            <option value="7d">{t("Last 7 days", "آخر ٧ أيام")}</option>
            <option value="today">{t("Today", "اليوم")}</option>
          </select>
        </label>
        <label>
          {t("Action", "الإجراء")}
          <select
            value={filters.action}
            onChange={(e) => update("action", e.target.value)}
          >
            <option value="">{t("All", "الكل")}</option>
            {[
              "confirmed",
              "rescheduled",
              "cancelled",
              "ordered",
              "collect",
              "release-report",
            ].map((x) => (
              <option key={x} value={x}>
                {label(x)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {admin && (
        <div className="staff-actions">
          <button
            onClick={async () => {
              try {
                const { csv } = await api.activityHistory({
                  ...filters,
                  csv: true,
                });
                const link = document.createElement("a");
                link.href = URL.createObjectURL(
                  new Blob([csv], { type: "text/csv" }),
                );
                link.download = "cedar-activity.csv";
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href), 0);
              } catch {
                setError(t("CSV could not be exported.", "تعذّر تصدير الملف."));
              }
            }}
          >
            {t("Export masked CSV", "تصدير ملف دون الأسماء")}
          </button>
          <button
            onClick={async () => {
              try {
                setAccess((await api.operationsAccess()).access);
              } catch {
                setError(
                  t(
                    "Website Operations is unavailable.",
                    "عمليات الموقع غير متاحة.",
                  ),
                );
              }
            }}
          >
            {t(
              "Get Website Operations access code",
              "إنشاء رمز دخول عمليات الموقع",
            )}
          </button>
          {access && (
            <label>
              {t("Code valid for five minutes", "الرمز صالح لخمس دقائق")}
              <input
                readOnly
                value={access}
                onFocus={(e) => e.target.select()}
                dir="ltr"
              />
            </label>
          )}
        </div>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button onClick={() => setReload(reload + 1)}>
            {t("Retry", "أعد المحاولة")}
          </button>
        </p>
      )}
      {!items && !error && (
        <p role="status">{t("Loading activity…", "جارٍ تحميل النشاط…")}</p>
      )}
      {items?.length === 0 && (
        <p>
          {t("Nothing matches these filters.", "لا توجد نتائج لهذه الفلاتر.")}
        </p>
      )}
      <ul>
        {items?.map((item) => (
          <li key={item.id}>
            <button
              onClick={() => {
                setActive(item);
                setTimeline([]);
                setShown("");
              }}
            >
              {label(item.action)} · <bdi>{item.reference}</bdi> ·{" "}
              {label(item.source)} · {format(item.at)}
            </button>
          </li>
        ))}
      </ul>
      {active && (
        <section aria-live="polite">
          <h2>
            {t("Record timeline", "سجلّ الملف")} <bdi>{active.reference}</bdi>
          </h2>
          <p>
            <bdi>{shown || active.patientDisplay}</bdi>
          </p>
          {admin && (
            <button
              onClick={async () => {
                try {
                  setShown(
                    (
                      await api.activityHistory({
                        recordId: active.recordId,
                        reveal: true,
                      })
                    ).display ?? "",
                  );
                } catch {
                  setError(t("Name could not be shown.", "تعذّر عرض الاسم."));
                }
              }}
            >
              {t("Reveal this name", "إظهار الاسم لهذا الملف")}
            </button>
          )}
          <ol>
            {timeline.map((item) => (
              <li key={item.id}>
                {label(item.action)} · {format(item.at)} · {label(item.source)}{" "}
                · <bdi>{item.actor}</bdi>
                {item.before && (
                  <p>
                    <bdi>{item.before}</bdi> → <bdi>{item.after}</bdi>
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </section>
  );
}
