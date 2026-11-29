export const lists = {
  patients: {
    needs: "patients",
    view: "patients",
    en: "Open Patients to search the registry.",
    ar: "افتح صفحة المرضى للبحث في السجل.",
    subject:
      /\b(?:patients|patient (?:records|files|list|registry))\b|المرضى|لائحة مرضى|سجل المرضى/,
  },
  sessions: {
    needs: "book",
    subject:
      /\b(?:sessions|available slots|open slots)\b|جلسات|المواعيد المتوفره/,
  },
  lab: {
    needs: "listLab",
    view: "lab",
    en: "Open Lab to see today’s orders or use its search and date controls for earlier orders.",
    ar: "افتح المختبر لعرض طلبات اليوم أو استخدم البحث والتاريخ للطلبات السابقة.",
    subject:
      /\b(?:lab(?:oratory)? (?:orders|requests)|specimens)\b|طلبات (?:المختبر|الفحوصات|التحاليل)|عينات المختبر/,
  },
  requests: {
    needs: "requests",
    view: "requests",
    en: "Open Website requests to see requests in your assigned scope.",
    ar: "افتح طلبات الموقع لعرض الطلبات ضمن نطاق صلاحياتك.",
    subject: /\b(?:website|online) (?:booking )?requests\b|طلبات الموقع/,
  },
  bookings: {
    needs: "bookingView",
    view: "bookings",
    en: "Open Bookings to choose the date and Clinic and review booked appointments.",
    ar: "افتح الحجوزات لاختيار التاريخ والعيادة ومراجعة المواعيد المحجوزة.",
    subject: /\bbookings\b|الحجوزات|المواعيد المحجوزه/,
  },
  queue: {
    needs: "queue",
    view: "queue",
    en: "Open Queue and choose the relevant Clinic session.",
    ar: "افتح قائمة الانتظار واختر جلسة العيادة المطلوبة.",
    subject: /\b(?:queue|waiting list)\b|قائمه الانتظار|الدور/,
  },
  directory: {
    needs: "directory",
    view: "directory",
    en: "Open Staff Directory to use the authorized staff search.",
    ar: "افتح دليل الموظفين للبحث ضمن الصلاحيات المتاحة.",
    subject:
      /\b(?:staff(?: directory| members)?|employees)\b|الموظفين|الموظفون|دليل الموظفين/,
  },
};

const startsAsList =
  /^(?:(?:please|can you|could you|i want to) )*(?:list\b|show\b|display\b|give me (?:a |the )?list\b|(?:اعرض|فرجيني|ورجيني|بدي شوف|اريد عرض|شو|ما هي|قائمه|لائحه)(?: |$))/;

export function listSubjects(text) {
  if (!startsAsList.test(text)) return null;
  const subjects = Object.keys(lists).filter((id) =>
    lists[id].subject.test(text),
  );
  // Clinic sessions in a queue request name the filter, not a second list.
  if (subjects.includes("queue") && !/\b(?:and|or)\b| (?:و|او) /u.test(text))
    return subjects.filter((id) => id !== "sessions");
  return subjects.length ||
    /^(?:please )?(?:show me (?:the )?list|list|اعرض القائمه|فرجيني اللائحه)$/.test(
      text,
    )
    ? subjects
    : null;
}
