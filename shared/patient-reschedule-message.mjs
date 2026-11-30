export function patientRescheduleMessage(
  { original, destination, status, contact, initiatedBy },
  language,
) {
  const message = (ar) => {
    if (status === "cancelled") {
      const subject = ar
        ? "ألغى موظفو سيدر موعدك"
        : "Cedar staff cancelled your appointment";
      return {
        subject,
        text: [
          subject,
          original?.date && original?.startTime && original?.endTime
            ? `${original.professional ?? ""} ${original.date} · ${original.startTime}–${original.endTime} (${ar ? "بتوقيت بيروت" : "Beirut time"})`.trim()
            : null,
          ar
            ? "تواصل مع استقبال سيدر للمساعدة."
            : "Contact Cedar Reception for help.",
          contact,
        ]
          .filter(Boolean)
          .join("\n"),
      };
    }
    const time = ({ date, startTime, endTime, professional }) =>
      `${professional ? `${professional} · ` : ""}${date} · ${startTime}–${endTime}`;
    const subject =
      status === "committed"
        ? ar
          ? "تم تغيير وقت موعدك في سيدر"
          : "Your Cedar appointment was rescheduled"
        : ar
          ? "لم يتغيّر موعدك في سيدر"
          : "Your Cedar appointment was not rescheduled";
    const body =
      status === "committed"
        ? ar
          ? [
              initiatedBy === "staff"
                ? "غيّر موظفو سيدر وقت موعدك في العيادة."
                : "تم تغيير وقت الموعد في العيادة بناءً على طلبك.",
              `الموعد السابق: ${time(original)}`,
              `الموعد الجديد: ${time(destination)} (بتوقيت بيروت)`,
            ]
          : [
              initiatedBy === "staff"
                ? "Cedar staff rescheduled your Clinic appointment."
                : "Your Clinic appointment was rescheduled at your request.",
              `Previous appointment: ${time(original)}`,
              `New appointment: ${time(destination)} (Beirut time)`,
            ]
        : ar
          ? [
              "تعذّر تأكيد تغيير الوقت. يرجى التواصل مع الاستقبال للتحقّق من موعدك.",
            ]
          : [
              "The clinic could not confirm the change. Contact Reception to check your booking.",
            ];
    return {
      subject,
      text: [subject, ...body, contact || ""].filter(Boolean).join("\n"),
    };
  };
  if (language === "ar" || language === "en") return message(language === "ar");
  const english = message(false),
    arabic = message(true);
  return {
    subject: english.subject,
    text: english.text + "\n\n" + arabic.text,
  };
}
