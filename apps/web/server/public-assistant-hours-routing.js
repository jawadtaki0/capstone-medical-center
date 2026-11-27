import { resolveBeirutDate } from "./public-assistant-dates.js";
import { canon } from "./public-assistant-language.js";

const categories = [
  [
    "audioHours",
    "audiometry",
    /\b(?:audiometry|audiology|hearing)\b|سمع|اوديومتر/,
  ],
  ["labHours", "laboratory", /\b(?:lab|laboratory)\b|مختبر|معمل/],
  ["centerHours", "center", /\b(?:center|centre|cedar)\b|مركز|سيدر/],
];
const explicit =
  /\b(?:hours|open(?:ing|s)?|clos(?:e|es|ing)|operating times?)\b|دوام|ساعات|اوقات العمل|يفتح|بتفتح|يسكر|بتسكر|مفتوح/;
const uncertain =
  /\b(?:staffed|before noon|after noon|early enough|what time|before work)\b|قبل الظهر|بعد الظهر|الصبح|بكير|مسا/;

function serviceFor(text) {
  const named = categories
    .slice(0, 2)
    .filter(([, , pattern]) => pattern.test(text));
  if (/\bclinic\b|عياده/.test(text)) return null;
  if (!named.length)
    named.push(
      ...categories.slice(2).filter(([, , pattern]) => pattern.test(text)),
    );
  return named.length === 1 ? named[0] : null;
}

function hoursRequest(message, service, today, context) {
  const day = resolveBeirutDate(message, today, { shownDate: context?.date });
  if (day.specified && !day.day) return null;
  return { intent: "hours", service, date: day.day ?? null };
}

export function explicitHoursIntent(message, today, context) {
  const text = canon(message);
  const named = serviceFor(text);
  return named && explicit.test(text)
    ? hoursRequest(message, named[1], today, context)
    : null;
}

export async function agreeHoursIntent(message, today, context, rank) {
  const text = canon(message);
  const named = serviceFor(text);
  if (!named || !uncertain.test(text) || explicit.test(text)) return null;
  const [match] = await rank(message);
  if (match?.intent !== named[0] || match.score < 0.855) return null;
  return hoursRequest(message, named[1], today, context);
}
