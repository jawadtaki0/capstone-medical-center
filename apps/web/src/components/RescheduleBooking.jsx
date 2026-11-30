import { useCallback, useEffect, useRef, useState } from "react";
import { beirutToday, dateObject } from "../lib/scheduleDate.js";
import {
  DateField,
  ProfessionalCombobox,
} from "../request-preview/FormControls.jsx";
import RescheduleUpcoming from "./RescheduleUpcoming.jsx";
import { accountRequest } from "../patient-account-client.js";

const waiting = new Set(["queued", "in_flight"]);
const futureDate = (date, today) => date >= today;

export default function RescheduleBooking({
  reference,
  profileId,
  proof,
  ar,
  onCommitted,
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [choice, setChoice] = useState(null);
  const [selectedDoctor, setSelectedDoctor] = useState(null);
  const [catalogue, setCatalogue] = useState([]);
  const [draft, setDraft] = useState("");
  const [readDate, setReadDate] = useState(null);
  const [retry, setRetry] = useState(0);
  const [id, setId] = useState(null);
  const [checkedId, setCheckedId] = useState(null);
  const [reviewAgain, setReviewAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const parsed = dateObject(draft);
  const date =
    /^\d{4}-\d{2}-\d{2}$/.test(draft) &&
    Number.isFinite(+parsed) &&
    parsed.toISOString().slice(0, 10) === draft &&
    futureDate(draft, beirutToday())
      ? draft
      : "";
  const bookedDoctor = data?.bookedProfessionalId;
  const doctor = selectedDoctor ?? bookedDoctor ?? "";
  const slotsReady = Boolean(
    date && readDate === date && !error && (doctor || !bookedDoctor),
  );
  const verifiedChoice =
    slotsReady &&
    choice &&
    data.options.some(
      (slot) =>
        slot.sourceSessionId === choice.sourceSessionId &&
        slot.date === choice.date &&
        slot.startTime === choice.startTime &&
        slot.endTime === choice.endTime,
    );
  const t = (en, arabic) => (ar ? arabic : en);
  const send = useCallback(
    (input, signal) =>
      accountRequest(
        proof ? "guest-reschedule" : "reschedule-booking",
        { ...(proof ? { proof } : { reference, profileId }), ...input },
        signal,
      ),
    [proof, reference, profileId],
  );
  const result =
    data?.last && (!reviewAgain || id || waiting.has(data.last.status))
      ? data.last
      : null;
  const pending = waiting.has(result?.status);
  const observed = useRef(null);
  useEffect(() => {
    if (result?.status === "committed" && observed.current !== result.id) {
      observed.current = result.id;
      onCommitted?.(result.appointment);
    }
  }, [result, onCommitted]);
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    const read = () =>
      send(
        {
          action: "read",
          ...(date ? { date } : {}),
          ...(id ? { id } : {}),
          ...(date && selectedDoctor ? { professionalId: selectedDoctor } : {}),
        },
        abort.signal,
      ).then(
        (value) => {
          if (!abort.signal.aborted) {
            setData(value);
            if (value.professionals) setCatalogue(value.professionals);
            setReadDate(date);
            setCheckedId(id);
            setError(false);
          }
        },
        () => {
          if (!abort.signal.aborted) setError(true);
        },
      );
    void read();
    const timer =
      pending || (id && !result) ? setInterval(read, 7000) : undefined;
    return () => {
      abort.abort();
      clearInterval(timer);
    };
  }, [open, date, id, pending, result?.status, selectedDoctor, send, retry]);

  async function confirm() {
    const key = id ?? crypto.randomUUID();
    setCheckedId(null);
    setBusy(true);
    try {
      const last = await send({
        action: "submit",
        id: key,
        confirmed: true,
        ...choice,
        ...(doctor ? { professionalId: doctor } : {}),
      });
      setData((current) => ({ ...current, last }));
      setError(false);
    } catch {
      setError(true);
    } finally {
      setId(key);
      setBusy(false);
    }
  }
  const format = (slot) => (
    <bdi dir="ltr">
      {slot.date} · {slot.startTime}–{slot.endTime}
    </bdi>
  );
  const original = data?.original;
  const doctors =
    bookedDoctor && !catalogue.some(({ id }) => id === bookedDoctor)
      ? [
          {
            id: bookedDoctor,
            name: original.professional,
            specialty: original.specialty,
          },
          ...catalogue,
        ]
      : catalogue;
  const doctorName =
    doctors.find(({ id }) => id === doctor)?.name ?? original?.professional;
  function chooseDoctor(value) {
    if (value === doctor) return;
    setSelectedDoctor(value);
    setChoice(null);
    setReadDate(null);
    setError(false);
  }
  function chooseUpcoming(slot) {
    if (slot.date !== date) {
      setDraft(slot.date);
      setReadDate(null);
      setError(false);
    }
    setChoice(slot);
  }
  return (
    <section
      className="request-reschedule"
      lang={ar ? "ar" : "en"}
      dir={ar ? "rtl" : "ltr"}
    >
      <button
        className="request-secondary"
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (!open) setReadDate(null);
          setOpen(!open);
        }}
      >
        {t("Reschedule booking", "تغيير وقت الموعد")}
      </button>
      {open && (
        <div className="request-alert request-fields request-reschedule-panel">
          {!data && !error && (
            <p role="status">{t("Loading booking…", "جارٍ تحميل الموعد…")}</p>
          )}
          {error && (
            <div role="alert">
              <p>
                {t(
                  "The change could not be verified. Check its status or contact Reception.",
                  "تعذّر التحقق من التغيير. تحقّق من حالته أو تواصل مع الاستقبال.",
                )}
              </p>
              <button
                type="button"
                className="request-secondary"
                onClick={() => {
                  setError(false);
                  setReadDate(null);
                  setRetry((attempt) => attempt + 1);
                }}
              >
                {t("Check again", "تحقّق مجددًا")}
              </button>
            </div>
          )}
          {original && (
            <p>
              {t("Current appointment", "الموعد الحالي")} ·{" "}
              <bdi>{original.professional}</bdi> · {format(original)}
            </p>
          )}
          {pending && (
            <>
              <p role="status">
                {t(
                  "Request received. The clinic is confirming.",
                  "تم استلام الطلب. العيادة تتحقّق من التغيير.",
                )}
              </p>
              <p>
                {t(
                  "Your original appointment stays in place while you wait.",
                  "يبقى موعدك الأصلي قائمًا أثناء الانتظار.",
                )}
              </p>
              {data.staff === "offline" && (
                <p>
                  {t(
                    "Staff is offline. The clinic will check this when Staff reconnects.",
                    "الموظفون غير متصلين. ستراجع العيادة الطلب بعد إعادة الاتصال.",
                  )}
                </p>
              )}
            </>
          )}
          {result?.status === "committed" && (
            <p role="status">
              {t("Rescheduled", "تم تغيير وقت الموعد")} ·{" "}
              {result.appointment.professional && (
                <>
                  <bdi>{result.appointment.professional}</bdi> ·{" "}
                </>
              )}
              {format(result.appointment)}
            </p>
          )}
          {result?.status === "rejected" && (
            <p role="status">
              {{
                expired: t("The request expired.", "انتهت صلاحية الطلب."),
                slot_taken: t(
                  "That time is no longer available.",
                  "لم يعد الوقت المطلوب متاحًا.",
                ),
                outside_schedule: t(
                  "That time is outside the published schedule.",
                  "الوقت المطلوب خارج الجدول المنشور.",
                ),
              }[result.reason] ??
                t(
                  "The clinic could not confirm the change.",
                  "تعذّر على العيادة تأكيد التغيير.",
                )}
            </p>
          )}
          {data?.eligible &&
            (result?.status === "committed" ||
              result?.status === "rejected") && (
              <button
                type="button"
                onClick={() => {
                  setId(null);
                  setCheckedId(null);
                  setDraft("");
                  setSelectedDoctor(null);
                  setChoice(null);
                  setReviewAgain(true);
                }}
              >
                {t("Request another change", "طلب تغيير آخر")}
              </button>
            )}
          {data && !data.eligible && !result && (
            <p>
              {t(
                "Online rescheduling is unavailable.",
                "تغيير وقت الموعد عبر الإنترنت غير متاح.",
              )}
            </p>
          )}
          {data?.eligible && !pending && result?.status !== "committed" && (
            <>
              <fieldset
                disabled={busy || Boolean(id && !result)}
                className="request-fields"
              >
                <legend className="visually-hidden">
                  {t("Choose a new time", "اختر وقتًا جديدًا")}
                </legend>
                {bookedDoctor && (
                  <ProfessionalCombobox
                    professionals={doctors}
                    value={doctor}
                    onChange={chooseDoctor}
                    language={ar ? "ar" : "en"}
                  />
                )}
                <DateField
                  label={t("New appointment date", "تاريخ الموعد الجديد")}
                  value={draft}
                  dateAllowed={futureDate}
                  language={ar ? "ar" : "en"}
                  onChange={(value) => {
                    if (value === draft) return;
                    setDraft(value);
                    setChoice(null);
                    setReadDate(null);
                    setError(false);
                  }}
                  error={
                    draft.length === 10 && !date
                      ? t(
                          "Choose a valid date from today onward.",
                          "اختر تاريخًا صالحًا من اليوم فصاعدًا.",
                        )
                      : undefined
                  }
                />
                {doctor && (
                  <RescheduleUpcoming
                    key={doctor}
                    professionalId={doctor}
                    professionalName={doctorName}
                    send={send}
                    ar={ar}
                    choice={choice}
                    onChoose={chooseUpcoming}
                  />
                )}
                {(doctor || !bookedDoctor) && date && !slotsReady && !error && (
                  <p role="status">
                    {t(
                      "Loading times for this doctor…",
                      "جارٍ تحميل أوقات هذا الطبيب…",
                    )}
                  </p>
                )}
                {slotsReady && !data.options.length && (
                  <p role="status">
                    {t(
                      "No alternative times for this doctor on this date. Choose another date.",
                      "لا توجد أوقات بديلة لهذا الطبيب في هذا التاريخ. اختر تاريخًا آخر.",
                    )}
                  </p>
                )}
                {slotsReady && data.options.length > 0 && (
                  <div className="request-session-options">
                    {data.options.map((slot) => (
                      <button
                        type="button"
                        key={slot.sourceSessionId}
                        className={`request-session-option ${choice?.sourceSessionId === slot.sourceSessionId ? "is-selected" : ""}`}
                        aria-pressed={
                          choice?.sourceSessionId === slot.sourceSessionId
                        }
                        onClick={() => {
                          setChoice(slot);
                          setId(null);
                        }}
                      >
                        <span>
                          <strong>{format(slot)}</strong>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </fieldset>
              {choice && (
                <p>
                  {t("Proposed appointment", "الموعد المقترح")} ·{" "}
                  <bdi>{doctorName}</bdi> · {format(choice)} ·{" "}
                  {t("Beirut time", "بتوقيت بيروت")}
                </p>
              )}
              {verifiedChoice && (!id || checkedId === id) && !result && (
                <button
                  className="button button-primary"
                  type="button"
                  disabled={busy}
                  onClick={confirm}
                >
                  {t("Confirm reschedule request", "تأكيد طلب تغيير الموعد")}
                </button>
              )}
            </>
          )}
          {original &&
            (pending ||
              error ||
              result?.status === "rejected" ||
              !data.eligible) && (
              <a href="/contact">
                {t("Contact Reception", "تواصل مع الاستقبال")}
              </a>
            )}
        </div>
      )}
    </section>
  );
}
