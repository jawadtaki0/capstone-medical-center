import { Fragment, useId } from "react";

const keys = ["requests", "cancellations", "reschedules", "emailFailures"];
const colors = ["--c1", "--c2", "--c3", "--c5"];

export function KeyMetrics({ kpis, live, c, n, link, openFailed }) {
  return (
    <div className="kpis">
      {keys.map((key, i) => {
        const { value, previous, series } = kpis[key];
        const delta = value - previous;
        const trend =
          i === 2 || !delta
            ? "neutral"
            : (i === 0 ? delta > 0 : delta < 0)
              ? "good"
              : "bad";
        const difference =
          (delta > 0 ? "+" : "") +
          (i === 3 || !previous
            ? n(delta)
            : n(Math.round((100 * delta) / previous)) + "%");
        const high = Math.max(...series);
        const low = Math.min(...series);
        const h = live ? 44 : 40;
        const color = "var(" + colors[i] + ")";
        const points = series
          .map(
            (v, j) =>
              (120 * j) / Math.max(1, series.length - 1) +
              "," +
              (h - 4 - ((v - low) / (high - low || 1)) * (h - 10)),
          )
          .join(" ");
        const spark = (
          <svg
            viewBox={"0 0 120 " + h}
            preserveAspectRatio="none"
            aria-hidden="true"
            style={{ display: "block", width: "100%", height: h }}
          >
            <polygon
              points={"0," + h + " " + points + " 120," + h}
              fill={color}
              opacity=".12"
            />
            <polyline
              points={points}
              fill="none"
              stroke={color}
              strokeWidth="2.2"
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </svg>
        );
        const body = (
          <>
            <div className="l">{c["k" + (i + 1)]}</div>
            <div className="v">{n(value)}</div>
            {live ? (
              <>
                <div className="s">{spark}</div>
                <div className={"d " + trend}>
                  {difference} <span>{c.vs}</span>
                </div>
              </>
            ) : (
              <>
                <span className={"chipd " + trend}>{difference}</span>
                <small>{c.vs}</small>
                <div className="sp2">{spark}</div>
              </>
            )}
          </>
        );
        return i === 3 ? (
          <button className="kpi" onClick={openFailed} key={key}>
            {body}
          </button>
        ) : (
          <a className="kpi" href={link(i)} title={c.open} key={key}>
            {body}
          </a>
        );
      })}
    </div>
  );
}

export function OperationsChart({
  values,
  other,
  points,
  label,
  live = false,
  n,
  showTip,
  tooltip,
}) {
  const id = useId();
  const width = live ? 700 : 720,
    height = live ? 240 : 330;
  const left = live ? 36 : 40,
    right = live ? 24 : 22,
    bottom = live ? 26 : 28,
    top = 14;
  const step = Math.max(
    1,
    Math.ceil(
      Math.max(0, ...values.map((value) => value ?? 0), ...(other ?? [])) / 4,
    ),
  );
  const x = (i) =>
    left + (i * (width - left - right)) / Math.max(1, values.length - 1);
  const y = (v) => top + (1 - v / (step * 4)) * (height - top - bottom);
  const line = (series) =>
    series.flatMap((v, i) => (v == null ? [] : [x(i) + "," + y(v)])).join(" ");
  const end = values.findLastIndex((value) => value != null);
  const axis = live
    ? [0, 6, 12, 18, 23]
    : points
        .map((_, i) => i)
        .filter((i) => i % Math.ceil(points.length / 6) === 0);
  return (
    <svg
      viewBox={"0 0 " + width + " " + height}
      className="cedar-chart"
      role="img"
      aria-label={label}
      dir="ltr"
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="var(--c1)" stopOpacity=".22" />
          <stop offset="1" stopColor="var(--c1)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <line
            x1={left}
            x2={width - right}
            y1={y(i * step)}
            y2={y(i * step)}
            stroke="var(--line)"
          />
          <text x={left - 8} y={y(i * step) + 4} textAnchor="end">
            {n(i * step)}
          </text>
        </g>
      ))}
      {other && (
        <polyline
          points={line(other)}
          fill="none"
          stroke="var(--ink2)"
          strokeWidth="2"
          strokeDasharray="5 5"
          opacity=".75"
        />
      )}
      {!live && values.length > 0 && (
        <polygon
          points={
            x(0) +
            "," +
            y(0) +
            " " +
            line(values) +
            " " +
            x(values.length - 1) +
            "," +
            y(0)
          }
          fill={"url(#" + id + ")"}
        />
      )}
      <polyline
        points={line(values)}
        fill="none"
        stroke="var(--c1)"
        strokeWidth="3"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {live && end >= 0 && (
        <>
          <line
            x1={x(end)}
            x2={x(end)}
            y1={top}
            y2={height - bottom}
            stroke="var(--c1)"
            strokeDasharray="3 4"
            opacity=".55"
          />
          <circle
            cx={x(end)}
            cy={y(values[end])}
            r="6"
            fill="var(--c1)"
            stroke="var(--panel)"
            strokeWidth="3"
          />
        </>
      )}
      {axis.map((i) => (
        <text key={i} x={x(i)} y={height - 7} textAnchor="middle">
          {points[i]}
        </text>
      ))}
      {values.map((v, i) => {
        const text =
          points[i] +
          " · " +
          (v == null ? "—" : n(v)) +
          (other ? " / " + n(other[i]) : "");
        const props = {
          tabIndex: 0,
          role: "img",
          "aria-label": text,
          onMouseEnter: (e) => showTip(e, text),
          onFocus: (e) => showTip(e, text),
          ...tooltip,
        };
        return live ? (
          <rect
            key={i}
            {...props}
            x={x(i) - 10}
            y={top}
            width="20"
            height={height - top - bottom}
            fill="transparent"
          />
        ) : (
          <circle
            key={i}
            {...props}
            cx={x(i)}
            cy={y(v)}
            r={values.length > 20 ? 4 : 6}
            fill="var(--panel)"
            stroke="var(--c1)"
            strokeWidth="2.5"
          />
        );
      })}
    </svg>
  );
}

export function Heatmap({ analytics, n, day, c, t, showTip, tooltip }) {
  const scale = Math.max(1, ...analytics.heatmap.map((row) => row.count));
  return (
    <>
      <div className="scroll">
        <div className="heat" role="group" aria-label={c.heat}>
          <span />
          {analytics.heatmap.slice(0, 11).map(({ hour }) => (
            <span className="cedar-heat-hour" key={hour}>
              {n(hour)}
            </span>
          ))}
          {Array.from({ length: 7 }, (_, weekday) => (
            <Fragment key={weekday}>
              <span className="cedar-heat-day" title={day(weekday)}>
                {day(weekday)}
              </span>
              {analytics.heatmap
                .filter((row) => row.weekday === weekday)
                .map(({ hour, count }) => {
                  const label =
                    day(weekday) +
                    " " +
                    n(hour) +
                    ":00 · " +
                    n(count) +
                    " " +
                    c.reqs;
                  return (
                    <i
                      key={hour}
                      role="img"
                      tabIndex={0}
                      aria-label={label}
                      style={{
                        background:
                          "var(--h" + Math.ceil((4 * count) / scale) + ")",
                      }}
                      onMouseEnter={(e) => showTip(e, label)}
                      onFocus={(e) => showTip(e, label)}
                      {...tooltip}
                    />
                  );
                })}
            </Fragment>
          ))}
        </div>
      </div>
      <div className="legend lg">
        {t("Fewer", "أقل")}
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} style={{ background: "var(--h" + i + ")" }} />
        ))}
        {t("More", "أكثر")}
      </div>
    </>
  );
}

export function Uptime({ analytics, c, availability, t, showTip, tooltip }) {
  return ["sync", "email", "wa"].map((key, index) => (
    <div className="svrow" key={key}>
      <div className="h">
        <span>{c[key]}</span>
        <span className={"badge b-" + availability[index][0]}>
          {availability[index][1]}
        </span>
      </div>
      <div className="up" aria-label={c[key]}>
        {analytics.uptime.map(({ date, state }) => {
          const actual = index === 0 ? state : "unknown";
          const label =
            date +
            " · " +
            (actual === "online"
              ? t("Online", "متصل")
              : actual === "offline"
                ? t("Offline", "غير متصل")
                : t("Unknown", "غير معروف"));
          return (
            <i
              role="img"
              tabIndex={0}
              aria-label={label}
              className={
                actual === "unknown" ? "u" : actual === "offline" ? "r" : ""
              }
              key={date}
              onMouseEnter={(e) => showTip(e, label)}
              onFocus={(e) => showTip(e, label)}
              {...tooltip}
            />
          );
        })}
      </div>
      <div className="upl">
        <span>{c.days30}</span>
        <span>{c.tdy}</span>
      </div>
    </div>
  ));
}
