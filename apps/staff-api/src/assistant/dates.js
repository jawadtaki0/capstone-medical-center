import { plain } from "./text.js";

const WEEKDAYS = [
  ["sunday", "الاحد"],
  ["monday", "الاثنين", "التنين"],
  ["tuesday", "الثلاثاء", "التلاتا"],
  ["wednesday", "الاربعاء", "الاربعا"],
  ["thursday", "الخميس"],
  ["friday", "الجمعة", "الجمعه"],
  ["saturday", "السبت"],
];

const add = (day, count) => {
  const value = new Date(`${day}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + count);
  return value.toISOString().slice(0, 10);
};
const real = (day) => {
  const value = new Date(`${day}T12:00:00Z`);
  return Number.isFinite(+value) && value.toISOString().slice(0, 10) === day;
};
export const westernDigits = (text) =>
  text.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));

const hourWords = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

export function readNextHours(message) {
  const text = westernDigits(plain(message));
  if (/(?:الساعتين|ساعتين) (?:الجايين|القادمتين|القادمين)/u.test(text))
    return 2;
  if (/الساعه (?:الجايه|القادمه)|الساعة (?:الجاية|القادمة)/u.test(text))
    return 1;
  const en = /\bnext\s+(?:(\d+|[a-z]+)\s+)?hours?\b/u.exec(text);
  const ar =
    /(\d+)\s*(?:ساعات|ساعه|ساعة)\s*(?:الجايه|القادمه|الجاية|القادمة)?/u.exec(
      text,
    );
  if (!en && !ar) return undefined;
  const literal = en ? (en[1] ?? "1") : ar[1];
  const count = /^\d+$/u.test(literal)
    ? Number(literal)
    : hourWords.indexOf(literal) + 1;
  return count >= 1 && count <= 24 ? count : null;
}

const MONTHS = [
  ["january", "jan", "كانون الثاني", "يناير"],
  ["february", "feb", "شباط", "فبراير"],
  ["march", "mar", "اذار", "مارس"],
  ["april", "apr", "نيسان", "ابريل"],
  ["may", "ايار", "مايو"],
  ["june", "jun", "حزيران", "يونيو"],
  ["july", "jul", "تموز", "يوليو"],
  ["august", "aug", "اب", "اغسطس"],
  ["september", "sept", "sep", "ايلول", "سبتمبر"],
  ["october", "oct", "تشرين الاول", "اكتوبر"],
  ["november", "nov", "تشرين الثاني", "نوفمبر"],
  ["december", "dec", "كانون الاول", "ديسمبر"],
];
const month = `(${MONTHS.flat().join("|")})`;
const dayNumber = "(\\d{1,2})(?:st|nd|rd|th)?";
const namedDate = new RegExp(
  `(?<!\\d)${dayNumber}\\s+(?:of\\s+)?${month}\\.?|(?<!\\p{L})${month}\\.?\\s+(?:the\\s+)?${dayNumber}`,
  "gu",
);

export function readBookingDate(message, today) {
  const text = westernDigits(plain(message));
  const matches = [...text.matchAll(namedDate)].filter(
    (match) => !/^[\p{L}\d]/u.test(text.slice(match.index + match[0].length)),
  );
  if (!matches.length) return readDate(message, today);
  const days = new Set(
    matches.map((match) => {
      const monthNumber =
        MONTHS.findIndex((names) => names.includes(match[2] ?? match[3])) + 1;
      const suffix = text.slice(match.index + match[0].length);
      const year =
        /^(?:,\s*|\s+)(\d{4})(?!\d)/u.exec(suffix)?.[1] ?? today.slice(0, 4);
      return `${year}-${String(monthNumber).padStart(2, "0")}-${(match[1] ?? match[4]).padStart(2, "0")}`;
    }),
  );
  const [date] = days;
  return days.size === 1 && real(date) ? date : null;
}

// Reads a date from typed text with plain rules, never from the model.
// `today` is the Asia/Beirut date. Returns null when the text names none.
export function readDate(message, today) {
  const text = westernDigits(plain(message));
  const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(text);
  const local = /\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/.exec(text);
  const match = iso
    ? [iso[1], iso[2], iso[3]]
    : local && [local[3], local[2], local[1]];
  if (match) {
    const day = `${match[0]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
    return real(day) ? day : null;
  }
  if (/day after tomorrow|بعد بكرا|بعد بكرة|بعد غد/.test(text))
    return add(today, 2);
  if (/tomorrow|بكرا|بكرة|(^|\s)غدا|الغد/.test(text)) return add(today, 1);
  if (/\btoday\b|اليوم|هلق/.test(text)) return today;
  const weekday = WEEKDAYS.findIndex((names) =>
    names.some((name) => text.includes(name)),
  );
  if (weekday < 0) return null;
  const current = new Date(`${today}T12:00:00Z`).getUTCDay();
  return add(today, (weekday - current + 7) % 7);
}

// Every date named: all explicit ones, otherwise the single relative one.
export function readDates(message, today) {
  const explicit = westernDigits(message).match(
    /\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.]\d{1,2}[/.]\d{4}/g,
  );
  const found = (explicit ?? [message]).map((part) => readDate(part, today));
  return [...new Set(found.filter((day) => day && day >= today))];
}
