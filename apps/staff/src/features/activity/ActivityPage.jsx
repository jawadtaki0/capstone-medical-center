import { useEffect, useState } from "react";
import { activityHandoff } from "../../../electron/activity-link.mjs";
import copy from "./activity-copy.js";
import "./activity.css";

const emptyFilters = { query: "", source: "", range: "7d", action: "" };
const sources = {
  "": "sAll",
  staff_app: "staff",
  website: "web",
  staff_ai: "ai",
  system: "sys",
};
const sourceIcons = { staff: "▣", web: "◍", ai: "✦", sys: "⚙" };
const actions = {
  created: "created",
  confirmed: "created",
  rescheduled: "resched",
  cancelled: "cancel",
  ordered: "ordered",
  collect: "collected",
  "release-report": "release",
  "check-in": "checkin",
  viewed: "viewed",
};
const icons = {
  created: "+",
  ordered: "+",
  resched: "↻",
  cancel: "✕",
  release: "✓",
  collected: "✓",
  checkin: "➜",
  viewed: "◉",
};
const beirutDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" });
const navIcons = {
  today: "◷",
  assistant: "✦",
  patients: "☺",
  bookings: "▦",
  lab: "⚗",
  activity: "↺",
  requests: "◇",
};
const navCopy = {
  today: "nToday",
  assistant: "nAI",
  patients: "nPatients",
  bookings: "nBookings",
  lab: "nLab",
  activity: "nActivity",
};

export default function ActivityPage({
  api,
  roles,
  handoff,
  handoffVersion,
  nav,
  navigate,
  onSignOut,
  attention,
  busy,
}) {
  const [lang, setLang] = useState("en");
  const [filters, setFilters] = useState({
    ...emptyFilters,
    ...activityHandoff(handoff),
  });
  const [items, setItems] = useState(null);
  const [sourceTotals, setSourceTotals] = useState(null);
  const [today, setToday] = useState(null);
  const [active, setActive] = useState(null);
  const [timeline, setTimeline] = useState(null);
  const [shown, setShown] = useState(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [access, setAccess] = useState("");
  const [reload, setReload] = useState(0);
  const admin = roles.includes("Admin");
  const c = copy[lang];
  const ar = lang === "ar";
  const tr = (en, arabic) => (ar ? arabic : en);
  const locale = tr("en-GB", "ar-EG");
  const n = (value) =>
    value == null ? "—" : new Intl.NumberFormat(locale).format(value);
  const stamp = (value) =>
    new Intl.DateTimeFormat(locale, {
      timeZone: "Asia/Beirut",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  const ago = (value) => {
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
  const nameFor = (item) =>
    item.actorName ??
    (item.source === "website" && !item.actor
      ? tr("Patient", "المريض")
      : item.actor
        ? tr("Staff member", "أحد الموظفين")
        : c.sys);
  const caption = (item) =>
    item.action === "confirmed"
      ? tr("Confirmed", "مؤكّد")
      : (c["a_" + actions[item.action]] ?? item.action);
  const avatar = (value, color = 0) => (
    <span
      className="av"
      style={{ background: "var(--c" + ((color % 5) + 1) + ")" }}
      aria-hidden="true"
    >
      {value.slice(0, 1)}
    </span>
  );
  const badge = (source) => {
    const key = sources[source] ?? "sys";
    return (
      <span className={"badge b-" + key}>
        {sourceIcons[key]} {c[key]}
      </span>
    );
  };
  function select(item) {
    setActive(item);
    setTimeline(null);
    setShown(null);
  }
  function change(update) {
    setFilters((prev) => ({ ...prev, ...update }));
  }
  useEffect(() => {
    setFilters({ ...emptyFilters, ...activityHandoff(handoff) });
    setActive(null);
    setTimeline(null);
    setShown(null);
  }, [handoff, handoffVersion]);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      async () => {
        try {
          const result = await api.activityHistory(
            handoff &&
              !filters.query &&
              ["source", "action", "range"].every(
                (key) => filters[key] === activityHandoff(handoff)?.[key],
              )
              ? { handoff }
              : filters,
          );
          if (current) {
            setItems(result.items);
            setError("");
          }
        } catch {
          if (current) {
            setItems([]);
            setError("feed");
          }
        }
      },
      filters.query ? 180 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, filters, handoff, reload]);
  useEffect(() => {
    let valid = true;
    api.activityHistory({ range: filters.range }).then(
      (result) => {
        if (valid) setSourceTotals(result.items);
      },
      () => {
        if (valid) setSourceTotals(null);
      },
    );
    return () => {
      valid = false;
    };
  }, [api, filters.range, reload]);
  useEffect(() => {
    let valid = true;
    api.activityHistory({ range: "today" }).then(
      (result) => {
        if (valid) setToday(result.items);
      },
      () => {
        if (valid) setToday(null);
      },
    );
    return () => {
      valid = false;
    };
  }, [api, reload]);
  useEffect(() => {
    if (!active) return;
    let valid = true;
    api.activityHistory({ recordId: active.recordId }).then(
      (result) => {
        if (valid) setTimeline(result.items);
      },
      () => {
        if (valid) {
          setTimeline([]);
          setError("timeline");
        }
      },
    );
    return () => {
      valid = false;
    };
  }, [active, api]);
  async function run(action, errorCode) {
    setError("");
    try {
      await action();
    } catch {
      setError(errorCode);
    }
  }
  const visible = active ?? items?.[0];
  useEffect(() => {
    if (!active && items?.length) select(items[0]);
  }, [items, active]);
  const latest = timeline?.[0] ?? visible;
  const group = (item) => {
    const now = beirutDay.format(new Date());
    const previous = new Date(Date.parse(now) - 86400000)
      .toISOString()
      .slice(0, 10);
    const day = beirutDay.format(new Date(item.at));
    return day === now ? "dToday" : day === previous ? "dYest" : "dEarlier";
  };
  const groups = Map.groupBy(items ?? [], group);
  const stats = [
    today?.length,
    today?.filter((x) => x.action === "cancelled").length,
    today?.filter((x) => x.source === "staff_ai").length,
    today?.filter((x) => x.source === "website").length,
  ];
  const scope = roles
    .map(
      (role) =>
        ({
          Admin: c.admin,
          "Clinic Admin": c.clinic,
          "Lab Admin": c.lab,
          Receptionist: c.reception,
        })[role] ?? role,
    )
    .join(" · ");
  const opener = visible?.target;
  return (
    <section className="cedar-activity" dir={ar ? "rtl" : "ltr"} lang={lang}>
      <header className="top">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            C
          </div>
          <div>
            Cedar Staff<small>{c.nActivity}</small>
          </div>
        </div>
        <span className="sp" />
        <div className="seg" aria-label={tr("Language", "اللغة")}>
          <button aria-pressed={!ar} onClick={() => setLang("en")}>
            EN
          </button>
          <button aria-pressed={ar} onClick={() => setLang("ar")}>
            ع
          </button>
        </div>
        <button className="btn" disabled={busy} onClick={onSignOut}>
          {tr("Sign out", "تسجيل الخروج")}
        </button>
      </header>
      {attention}
      <div className="shell">
        <nav aria-label={c.workspace}>
          <h6>{c.workspace}</h6>
          {nav.map((view) => (
            <button
              type="button"
              className={view === "activity" ? "act" : undefined}
              aria-current={view === "activity" ? "page" : undefined}
              key={view}
              disabled={busy}
              onClick={() => navigate({ view })}
            >
              <span aria-hidden="true">{navIcons[view]}</span>{" "}
              {c[navCopy[view]] ?? tr("Website requests", "طلبات الموقع")}
            </button>
          ))}
          <p className="cedar-activity-role">{scope}</p>
        </nav>
        <section className="activity-main">
          <div className="eyebrow">{c.nActivity}</div>
          <h1 tabIndex={-1}>{c.h1}</h1>
          <p className="lead">{c.lead}</p>
          <div className="stats">
            {stats.map((value, index) => (
              <button
                key={index}
                className="stat"
                onClick={() => {
                  select(null);
                  change({
                    source: ["", "", "staff_ai", "website"][index],
                    range: "today",
                    action: index === 1 ? "cancelled" : "",
                    query: "",
                  });
                }}
              >
                <b>{n(value)}</b>
                <span>{c["st" + (index + 1)]}</span>
              </button>
            ))}
          </div>
          <div className="filters">
            <label className="search">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                value={filters.query}
                aria-label={c.search}
                placeholder={c.search}
                onChange={(e) => change({ query: e.target.value })}
              />
            </label>
            <select
              className="btn"
              aria-label={tr("Range", "الفترة")}
              value={filters.range}
              onChange={(e) => change({ range: e.target.value })}
            >
              <option value="all">{c.any}</option>
              <option value="today">{c.today}</option>
              <option value="7d">{c.d7}</option>
              <option value="14d">{tr("Last 14 days", "آخر ١٤ يومًا")}</option>
              <option value="30d">{tr("Last 30 days", "آخر ٣٠ يومًا")}</option>
            </select>
            <select
              className="btn"
              aria-label={tr("Action", "الإجراء")}
              value={filters.action}
              onChange={(e) => change({ action: e.target.value })}
            >
              <option value="">{c.allA}</option>
              {Object.entries(actions).map(([id, key]) => (
                <option key={id} value={id}>
                  {id === "confirmed"
                    ? tr("Confirmed", "مؤكّد")
                    : c["a_" + key]}
                </option>
              ))}
            </select>
            {admin && (
              <button
                className="btn"
                onClick={() =>
                  run(async () => {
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
                  }, "csv")
                }
              >
                {c.csv}
              </button>
            )}
          </div>
          <div
            className="chips"
            role="group"
            aria-label={tr("Source", "المصدر")}
          >
            {Object.entries(sources).map(([key, title]) => (
              <button
                className={"chip " + (filters.source === key ? "on" : "")}
                aria-pressed={filters.source === key}
                key={key}
                onClick={() => {
                  select(null);
                  change({ source: key });
                }}
              >
                {c[title]}{" "}
                <em>
                  {n(
                    key
                      ? sourceTotals?.filter((x) => x.source === key).length
                      : sourceTotals?.length,
                  )}
                </em>
              </button>
            ))}
          </div>
          {error && (
            <p role="alert">
              {
                {
                  feed: tr(
                    "Activity could not be loaded.",
                    "تعذّر تحميل النشاط.",
                  ),
                  timeline: tr(
                    "Timeline could not be loaded.",
                    "تعذّر تحميل السجل.",
                  ),
                  csv: tr("CSV could not be exported.", "تعذّر تصدير الملف."),
                  reveal: tr("Name could not be revealed.", "تعذّر عرض الاسم."),
                  code: tr(
                    "Website Operations is unavailable.",
                    "عمليات الموقع غير متاحة.",
                  ),
                }[error]
              }{" "}
              <button
                className="btn"
                onClick={() => {
                  setReload((x) => x + 1);
                  if (active) setActive({ ...active });
                }}
              >
                {tr("Retry", "أعد المحاولة")}
              </button>
            </p>
          )}
          {status && (
            <p role="status" className="cedar-activity-sr">
              {status}
            </p>
          )}
          {!items ? (
            <div className="sk cedar-activity-loading" role="status">
              <span className="cedar-activity-sr">
                {tr("Loading activity…", "جارٍ تحميل النشاط…")}
              </span>
            </div>
          ) : !items.length && !error ? (
            <div className="card empty">
              <div className="big" aria-hidden="true">
                🗂️
              </div>
              <h2>{c.noRows}</h2>
              <p>{c.noRowsH}</p>
              <button
                className="btn pri"
                onClick={() => {
                  select(null);
                  setFilters({ ...emptyFilters, range: "all" });
                }}
              >
                {c.clear}
              </button>
            </div>
          ) : null}
          {[...groups].map(([day, rows]) => (
            <section key={day}>
              <h2 className="day">{c[day]}</h2>
              <div className="feed">
                {rows.map((item, index) => {
                  const icon = actions[item.action] ?? "viewed";
                  return (
                    <button
                      type="button"
                      className={
                        "ev " +
                        (item.recordId === visible?.recordId ? "sel" : "")
                      }
                      aria-pressed={item.recordId === visible?.recordId}
                      key={item.id}
                      onClick={() => select(item)}
                    >
                      <span className={"ic i-" + icon} aria-hidden="true">
                        {icons[icon]}
                      </span>
                      <span>
                        <span className="t1">
                          {caption(item)} <bdi>{item.reference}</bdi>
                        </span>
                        <span className="t2">
                          <bdi className={admin ? "mask" : undefined}>
                            {item.patientDisplay}
                          </bdi>
                          {(item.before || item.after) && (
                            <span className="chg" dir="ltr">
                              {item.before && <s>{item.before}</s>}{" "}
                              {item.after && <ins>{item.after}</ins>}
                            </span>
                          )}
                          {badge(item.source)}
                        </span>
                      </span>
                      <span className="cedar-ev-meta">
                        <span className="rel" title={stamp(item.at)}>
                          {ago(item.at)}
                        </span>
                        <span className="cedar-actor">
                          {avatar(nameFor(item), index)}
                          {nameFor(item)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </section>
        <aside className="side">
          <section className="card detail" aria-live="polite">
            {!visible ? (
              <div className="empty">
                <div className="big" aria-hidden="true">
                  ↖
                </div>
                <h2>{c.pick}</h2>
                <p>{c.pickH}</p>
              </div>
            ) : (
              <>
                <div className="dh">
                  <div>
                    <div className="eyebrow">
                      {visible.type === "lab_order" ? c.laborder : c.booking}
                    </div>
                    <h2 dir="ltr">{visible.reference}</h2>
                  </div>
                  <span
                    className={
                      "badge " +
                      (latest.action === "cancelled" ? "b-bad" : "b-ok")
                    }
                  >
                    {caption(latest)}
                  </span>
                </div>
                <div className="kv">
                  <span>{c.patient}</span>
                  <b>
                    {admin && shown?.id !== visible.recordId ? (
                      <button
                        className="mask"
                        title={c.reveal}
                        onClick={() =>
                          run(async () => {
                            const { display } = await api.activityHistory({
                              recordId: visible.recordId,
                              reveal: true,
                            });
                            setShown({ id: visible.recordId, display });
                            setStatus(c.revealed);
                          }, "reveal")
                        }
                      >
                        {visible.patientDisplay}{" "}
                        <span aria-hidden="true">◉</span>
                      </button>
                    ) : (
                      <bdi>
                        {shown?.id === visible.recordId
                          ? shown.display
                          : visible.patientDisplay}
                      </bdi>
                    )}
                  </b>
                  <span>{c.type}</span>
                  <b>{visible.type === "lab_order" ? c.laborder : c.booking}</b>
                </div>
                <h2 className="cedar-timeline-title">{c.timeline}</h2>
                {timeline === null ? (
                  <p role="status">
                    {tr("Loading history…", "جارٍ تحميل السجل…")}
                  </p>
                ) : (
                  <ol className="tl">
                    {(timeline.length ? timeline : [visible])
                      .slice()
                      .reverse()
                      .map((item) => {
                        const icon = actions[item.action] ?? "viewed";
                        return (
                          <li key={item.id}>
                            <span className={"dot ic i-" + icon}>
                              {icons[icon]}
                            </span>
                            <b>{caption(item)}</b>
                            <time className="rel" dateTime={item.at}>
                              {stamp(item.at)} · {ago(item.at)}
                            </time>
                            <div className="cedar-actor cedar-timeline-meta">
                              {badge(item.source)}
                              {avatar(nameFor(item))}
                              {c.by} {nameFor(item)}
                            </div>
                            {item.confirmedBy && (
                              <div className="ainote">
                                ✦ {c.aiNote}{" "}
                                {item.confirmedByName ?? nameFor(item)}
                              </div>
                            )}
                            {(item.before || item.after) && (
                              <div className="diff">
                                <span className="f">{c.f_session}</span>
                                <bdi>
                                  {item.before && <s>{item.before}</s>}{" "}
                                  {item.after && <ins>{item.after}</ins>}
                                </bdi>
                              </div>
                            )}
                          </li>
                        );
                      })}
                  </ol>
                )}
                {opener && nav.includes(opener.view) && (
                  <button
                    className="btn pri cedar-open-record"
                    onClick={() => navigate(opener)}
                  >
                    {c.open} ↗
                  </button>
                )}
                <div className="lock">
                  <span aria-hidden="true">🔒</span>
                  <span>
                    {tr(
                      "Changes and name reveals are recorded for audit.",
                      "تُسجَّل التغييرات وإظهار الأسماء للتدقيق.",
                    )}
                  </span>
                </div>
              </>
            )}
            {admin && (
              <div className="cedar-ops-code">
                <button
                  className="btn"
                  onClick={() =>
                    run(
                      async () =>
                        setAccess((await api.operationsAccess()).access),
                      "code",
                    )
                  }
                >
                  {tr(
                    "Get Website Operations access code",
                    "إنشاء رمز دخول عمليات الموقع",
                  )}
                </button>
                {access && (
                  <label>
                    {tr("Code valid for five minutes", "الرمز صالح لخمس دقائق")}
                    <input
                      readOnly
                      dir="ltr"
                      value={access}
                      onFocus={(e) => e.currentTarget.select()}
                    />
                  </label>
                )}
              </div>
            )}
          </section>
        </aside>
      </div>
    </section>
  );
}
