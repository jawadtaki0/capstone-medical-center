import { useEffect, useState } from "react";
import { readPublicJson } from "../lib/readPublicJson.js";
import { beirutToday } from "../lib/scheduleDate.js";
import {
  publishedScheduleCopy,
  validSchedule,
} from "../lib/publishedScheduleCopy.js";

// Used by both pages. Home omits the date so the API determines today in Beirut.
export default function useSchedule(date) {
  const [retryCount, setRetryCount] = useState(0);
  const [result, setResult] = useState({
    requestedDate: date,
    status: "loading",
    schedule: null,
  });

  useEffect(() => {
    const controller = new AbortController();
    let live = false;
    let fallback;
    let failed = false;
    const requested = date ?? beirutToday();
    setResult({ requestedDate: date, status: "loading", schedule: null });
    if (import.meta.env.VITE_HOSTED_CAPSTONE === "1") {
      readPublicJson("/published-schedule.json", {
        signal: controller.signal,
        timeoutMs: 5000,
      })
        .then((copy) => {
          if (live || controller.signal.aborted) return;
          fallback = publishedScheduleCopy(copy, requested);
          if (fallback)
            setResult({
              requestedDate: date,
              status: "success",
              checking: !failed,
              ...fallback,
            });
        })
        .catch(() => {});
    }
    const url = date
      ? `/api/schedule?date=${encodeURIComponent(date)}`
      : "/api/schedule";
    readPublicJson(url, { signal: controller.signal })
      .then((schedule) => {
        if (!validSchedule(schedule, requested)) {
          throw new Error("Unexpected schedule response");
        }
        return schedule;
      })
      .then((schedule) => {
        if (!controller.signal.aborted) {
          live = true;
          setResult({ requestedDate: date, status: "success", schedule });
        }
      })
      .catch(() => {
        failed = true;
        if (!controller.signal.aborted)
          setResult(
            fallback
              ? {
                  ...fallback,
                  requestedDate: date,
                  status: "success",
                  checking: false,
                }
              : { requestedDate: date, status: "error", schedule: null },
          );
      });
    return () => controller.abort();
  }, [date, retryCount]);

  return {
    result:
      result.requestedDate === date
        ? result
        : { status: "loading", schedule: null },
    retry: () => setRetryCount((count) => count + 1),
  };
}
