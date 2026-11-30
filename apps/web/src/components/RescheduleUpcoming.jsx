import { useEffect, useState } from "react";
import { beirutToday } from "../lib/scheduleDate.js";

export default function RescheduleUpcoming({
  professionalId,
  professionalName,
  send,
  choice,
  onChoose,
  ar,
}) {
  const [pages, setPages] = useState(() => [{ fromDate: beirutToday() }]);
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const current = pages.at(-1);
  const data =
    result?.current === current && result.retry === retry ? result : null;
  const t = (en, arabic) => (ar ? arabic : en);

  useEffect(() => {
    const controller = new AbortController();
    send(
      { action: "upcoming", professionalId, ...current },
      controller.signal,
    ).then(
      (page) => {
        if (!controller.signal.aborted) setResult({ current, retry, page });
      },
      () => {
        if (!controller.signal.aborted)
          setResult({ current, retry, page: null });
      },
    );
    return () => controller.abort();
  }, [professionalId, send, current, retry]);

  const page = data?.page;
  const heading = t("Next published sessions", "الجلسات المنشورة القادمة");
  return (
    <section className="request-upcoming" aria-label={heading}>
      <h3>{heading}</h3>
      {!data && (
        <p role="status">
          {t(
            "Loading published dates and windows…",
            "جارٍ تحميل المواعيد المنشورة…",
          )}
        </p>
      )}
      {data && !page && (
        <div role="alert">
          <p>
            {t(
              "Upcoming sessions could not be loaded. You can still choose a date.",
              "تعذّر تحميل الجلسات القادمة. يمكنك اختيار تاريخ.",
            )}
          </p>
          <button
            type="button"
            className="request-text-button"
            onClick={() => setRetry(retry + 1)}
          >
            {t("Retry upcoming sessions", "أعد المحاولة")}
          </button>
        </div>
      )}
      {page && (
        <>
          <p className="request-muted">
            <bdi>
              {page.fromDate} – {page.throughDate}
            </bdi>{" "}
            · {t("Beirut time", "بتوقيت بيروت")}
          </p>
          {!page.sessions.length && (
            <p role="status">
              {t(
                "No alternative sessions in this period. Look further or choose another date.",
                "لا توجد جلسات بديلة في هذه الفترة. ابحث لاحقًا أو اختر تاريخًا آخر.",
              )}
            </p>
          )}
          <div className="request-session-options">
            {page.sessions.map((slot) => {
              const picked =
                choice?.date === slot.date &&
                choice?.sourceSessionId === slot.sourceSessionId;
              return (
                <button
                  key={JSON.stringify([slot.date, slot.sourceSessionId])}
                  className={`request-session-option ${picked ? "is-selected" : ""}`}
                  type="button"
                  aria-pressed={picked}
                  onClick={() => onChoose(slot)}
                >
                  <span>
                    <strong>
                      <bdi dir="ltr">
                        {slot.date} · {slot.startTime}–{slot.endTime}
                      </bdi>
                    </strong>
                    <small>{professionalName}</small>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="request-actions">
            <button
              type="button"
              className="request-text-button"
              disabled={pages.length === 1}
              onClick={() => setPages(pages.slice(0, -1))}
            >
              {t("Earlier sessions", "جلسات سابقة")}
            </button>
            {page.nextDate && (
              <button
                type="button"
                className="request-text-button"
                onClick={() =>
                  setPages([
                    ...pages,
                    {
                      fromDate: page.nextDate,
                      ...(page.nextAfter ? { after: page.nextAfter } : {}),
                    },
                  ])
                }
              >
                {t("Later sessions", "البحث في الفترة التالية")}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
