import assert from "node:assert/strict";
import test from "node:test";
import { activityLink, acceptActivityLink } from "../../staff/electron/activity-link.mjs";

test("Operations drill-down only carries public filters, including the Live day view", () => {
  const href = activityLink("rescheduled", "today");
  assert.equal(href, "cedar-staff://activity?src=web&action=rescheduled&range=today");
  assert.equal(acceptActivityLink(["electron", href]), href);
  assert.equal(activityLink("private-id", "today"), null);
  assert.equal(acceptActivityLink([href + "&token=fixture"]), null);
  assert.equal(acceptActivityLink([href.replace("src=web","src=web&src=web")]), null);
});
