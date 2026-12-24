import { resolve, join } from "node:path";
import { access, readFile, writeFile, rename } from "node:fs/promises";
import { addDays, beirutToday } from "../src/lib/scheduleDate.js";
import { validSchedule } from "../src/lib/publishedScheduleCopy.js";

if (process.argv.length !== 3)
  throw Error("Provide the Cedar Vercel staging folder.");
const stage = resolve(process.argv[2]);
const output = join(stage, "public");
await access(join(output, "index.html"));
const routing = join(stage, "vercel.json");
const config = JSON.parse(await readFile(routing, "utf8"));
const filesystem = config.routes?.findIndex(
  (row) => row.handle === "filesystem",
);
if (!(filesystem >= 0)) throw Error("Missing Cedar static routing.");
const from = beirutToday();
const days = {};
const pick = (row, keys) =>
  Object.fromEntries(keys.map((key) => [key, row[key]]));
const hours = ["startTime", "endTime"];
const session = [
  "id",
  "professionalId",
  "avatarVariant",
  "specialty",
  "date",
  ...hours,
  "status",
  "appointmentRequired",
];
for (let offset = 0; offset < 14; offset++) {
  const date = addDays(from, offset);
  const response = await fetch(
    "https://cedar-cmc-api.onrender.com/api/schedule?date=" + date,
    {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(75_000),
    },
  );
  if (!response.ok) throw Error("Public schedule capture failed for " + date);
  const schedule = await response.json();
  if (!validSchedule(schedule, date))
    throw Error("Invalid public schedule for " + date);
  if (schedule.publicationStatus !== "published") continue;
  days[date] = {
    ...pick(schedule, [
      "date",
      "timeZone",
      "publicationStatus",
      "centerClosed",
    ]),
    centerHours: schedule.centerHours && pick(schedule.centerHours, hours),
    doctorSessions: schedule.doctorSessions.map((row) =>
      pick(row, [...session, "doctorName"]),
    ),
    specialistSessions: schedule.specialistSessions.map((row) =>
      pick(row, [...session, "name"]),
    ),
    otherServices: schedule.otherServices.map((row) =>
      pick(row, ["id", "name", "date", ...hours]),
    ),
  };
}
if (!Object.keys(days).length)
  throw Error("No published schedule was captured.");
const target = join(output, "published-schedule.json");
await writeFile(
  target + ".tmp",
  JSON.stringify({ capturedAt: new Date().toISOString(), days }),
);
await rename(target + ".tmp", target);
const route = "^/published-schedule\\.json$";
if (!config.routes.some((row) => row.src === route)) {
  config.routes.splice(filesystem, 0, {
    src: route,
    methods: ["GET", "HEAD"],
    dest: "/public/published-schedule.json",
  });
  await writeFile(routing + ".tmp", JSON.stringify(config, null, 2) + "\n");
  await rename(routing + ".tmp", routing);
}
console.log("Public schedule copy:", Object.keys(days).length, "dates.");
