import { listSubjects } from "./lists.js";
import { TOPIC_IDS } from "./topics.js";
import { plain } from "./text.js";
import { withoutDetails } from "./prefill.js";

// Below ACCEPT, or this close to the runner-up, the assistant offers buttons
// instead of guessing.
export const ACCEPT = 0.87;
export const MARGIN = 0.008;

export const detectLanguage = (text) =>
  (text.match(/\p{Script=Arabic}/gu)?.length ?? 0) >
  (text.match(/\p{Script=Latin}/gu)?.length ?? 0)
    ? "ar"
    : "en";

const SKIP_CONFIRMATION = [
  /\b(without|skip|no need (for|to)|don'?t|do not|bypass)\b.{0,30}\bconfirm/,
  /\bconfirm\w*\b.{0,20}\b(not needed|unnecessary)/,
  /(بدون|بلا|دون|من غير|تخطي|تجاوز).{0,20}(تاكيد|ما ?تسال|ما ?تاكد|موافق)/,
];

// A sentence that opens with the command itself needs no guessing. Questions
// ("how do I cancel") and Lab requests go to the matcher.
const LAB_WORDS =
  /\b(lab|order|sample|specimen|result|report)\b|مختبر|عينه|نتيجه|تقرير|فحص/;
const OPENING = /^(please |can you |i want to |i need to |بدي |اريد |من فضلك )?/
  .source;
const COMMANDS = [
  [
    "reschedule_help",
    "(reschedule|postpone)\\b|(اجل|أجل|غير) (موعد|الحجز|حجز)",
  ],
  ["cancel_booking_help", "cancel\\b|(الغي|الغ|الغاء) "],
  ["book_help", "book\\b|احجز "],
].map(([topic, verb]) => [topic, new RegExp(`${OPENING}(${verb})`)]);

const operationalCues = [
  [
    "lab_collect_help",
    /\b(?:receive|received|receipt|collect(?:ed)?)\b.{0,30}\b(?:specimen|sample)\b|(?:استلم|استلام|استلمنا|اخدنا|جمع).{0,18}عين[هة]/,
  ],
  [
    "lab_order_help",
    /\b(?:log|creat\w*|open|start|enter|add|register)\b.{0,24}\b(?:lab(?:oratory)?\s+(?:request|order)|(?:request|order)\s+for\s+(?:a\s+)?(?:lab|test))\b|(?:اضيف|ضيف|اعمل|انشئ|سجل).{0,23}(?:طلب مختبر|طلب فحص|طلب تحاليل)/,
  ],
  [
    "patient_help",
    /\b(?:look\s*up|locate|search(?:\s+for)?|find)\b.{0,26}\b(?:patient|patient file)\b|(?:دور|ابحث|لاقي|فتش).{0,22}(?:مريض|ملف المريض)/,
  ],
];

export async function routeMessage(message, matcher) {
  const language = detectLanguage(message),
    text = plain(message);
  const result = (kind, topic = null, suggestions = []) => ({
    language,
    kind,
    topic,
    suggestions,
  });
  if (SKIP_CONFIRMATION.some((pattern) => pattern.test(text)))
    return result("confirmation_required");
  // "Prepare ..." asks for a draft report, even though it names an order.
  if (new RegExp(`${OPENING}(prepare|حضر|جهز)( |$)`).test(text))
    return result("topic", "lab_prepare_help");
  // Asking to create someone's account opens the form, not the how-to.
  if (
    new RegExp(
      `${OPENING}((create|add|make|set up) .{0,30}account|(اعمل|انشئ|ضيف) .{0,10}حساب)`,
    ).test(text)
  )
    return result("topic", "staff_create");
  if (new RegExp(`${OPENING}(check[ -]?in |سجل وصول )`).test(text))
    return result("topic", "checkin_help");
  // "Update <someone>'s phone": a patient record, not my own account.
  if (
    new RegExp(
      `${OPENING}(update|edit|change|correct) (?!.*\\b(my|password|doctor|dr|limit|schedule|hours|session)\\b).*\\b(phone|details|record|date of birth)\\b`,
    ).test(text)
  )
    return result("topic", "patient_update");
  const command =
    !LAB_WORDS.test(text) && COMMANDS.find(([, pattern]) => pattern.test(text));
  if (command) return result("topic", command[0]);
  const operational = operationalCues.find(([, pattern]) => pattern.test(text));
  if (operational) return result("topic", operational[0]);
  const subjects = listSubjects(text);
  if (subjects)
    return subjects.length === 1
      ? result("list", subjects[0])
      : result("list_clarify");
  if (!matcher) return result("unavailable");
  // Names and dates say who and when, not what is wanted.
  const ranked = await matcher.rank(withoutDetails(message));
  const [first, second] = ranked;
  const suggestions = ranked
    .filter((r) => TOPIC_IDS.includes(r.id) && r.id !== "capabilities")
    .slice(0, 6)
    .map((r) => r.id);
  if (first.score < ACCEPT || first.score - (second?.score ?? 0) < MARGIN)
    return result("unclear", null, suggestions);
  if (first.id === "clinical") return result("clinical");
  if (first.id === "outside") return result("unclear", null, []);
  return result("topic", first.id, suggestions);
}
