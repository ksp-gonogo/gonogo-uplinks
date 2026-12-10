import assert from "node:assert/strict";
import { test } from "node:test";
import { ALERT_MARKER, alertAction } from "./uplink-deps-alert.mjs";

const alert = { number: 7, body: `failing\n${ALERT_MARKER}` };
const other = { number: 3, body: "<!-- uplink-deps: rp1/RP-1:4.9 -->" };

test("a failed run opens the alert issue when none is open", () => {
  const step = alertAction("failed", [other], "run/1");
  assert.equal(step.action, "create");
  assert.match(step.body, /run\/1/);
  assert.ok(step.body.includes(ALERT_MARKER));
});

test("a failed run comments on the alert already open rather than opening a second", () => {
  assert.deepEqual(alertAction("failed", [other, alert], "run/2"), {
    action: "comment",
    number: 7,
    body: "Failed again: run/2",
  });
});

test("a passing run closes the alert, and leaves a dependency issue alone", () => {
  assert.deepEqual(alertAction("passed", [other, alert], "run/3"), { action: "close", number: 7, body: "Passed: run/3" });
  assert.deepEqual(alertAction("passed", [other], "run/3"), { action: "none" });
});

test("a run that checked one Uplink, or only dispatched the real run, changes nothing", () => {
  assert.deepEqual(alertAction("none", [alert], "run/4"), { action: "none" });
});
