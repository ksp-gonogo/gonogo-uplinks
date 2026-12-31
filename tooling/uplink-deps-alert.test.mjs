import assert from "node:assert/strict";
import { test } from "node:test";
import { ALERT_MARKER, alertSteps, runAlert, trustedAuthor } from "./uplink-deps-alert.mjs";

const alert = (number) => ({ number, body: `failing\n${ALERT_MARKER}`, login: "maintainer" });
const other = { number: 3, body: "<!-- uplink-deps: rp1/RP-1:4.9 -->", login: "maintainer" };

/** A `gh` that answers from `issues` and records what it was asked. */
function fakeGh(issues, { permissions = { maintainer: "admin" }, labels = [{ name: "uplink-deps" }] } = {}) {
  const calls = [];
  const gh = (args) => {
    calls.push(args);
    if (args[0] === "api" && args[1].includes("/collaborators/")) {
      return `${permissions[args[1].split("/collaborators/")[1].split("/")[0]] ?? "read"}\n`;
    }
    if (args[0] === "api") return issues.map((issue) => JSON.stringify(issue)).join("\n");
    if (args[0] === "issue" && args[1] === "create") return "https://github.com/o/r/issues/90\n";
    if (args[0] === "issue" && args[1] === "view") return JSON.stringify({ labels });
    return "";
  };
  const writes = () => calls.filter((c) => c[0] === "issue" && c[1] !== "view").map((c) => `${c[1]} ${c[1] === "create" ? "" : c[2]}`.trim());
  return { gh, calls, writes };
}

test("a failed run opens the alert issue when none is open", () => {
  const [step, ...rest] = alertSteps("failed", [], "run/1");
  assert.equal(rest.length, 0);
  assert.equal(step.action, "create");
  assert.match(step.body, /run\/1/);
  assert.ok(step.body.includes(ALERT_MARKER));
});

test("a failed run comments on the newest alert and closes the older duplicates", () => {
  assert.deepEqual(alertSteps("failed", [alert(7), alert(11), alert(9)], "run/2"), [
    { action: "comment", number: 11, body: "Failed again: run/2" },
    { action: "close", number: 7, body: "Duplicate of #11" },
    { action: "close", number: 9, body: "Duplicate of #11" },
  ]);
});

test("a passing run closes every open alert", () => {
  assert.deepEqual(alertSteps("passed", [alert(7), alert(9)], "run/3"), [
    { action: "close", number: 7, body: "Passed: run/3" },
    { action: "close", number: 9, body: "Passed: run/3" },
  ]);
  assert.deepEqual(alertSteps("passed", [], "run/3"), []);
});

test("a run that checked one Uplink, or only dispatched the real run, changes nothing", () => {
  assert.deepEqual(alertSteps("none", [alert(7)], "run/4"), []);
});

test("an alert is found by its marker, whatever labels it carries, and a dependency issue is left alone", () => {
  const { gh, calls, writes } = fakeGh([other, alert(7), alert(9)]);
  runAlert({ outcome: "passed", runUrl: "run/5", gh });
  assert.deepEqual(writes(), ["close 7", "close 9"]);
  assert.ok(!calls.some((c) => c.includes("--label")), "the listing filtered by label");
});

test("the marker counts only from the workflow's bot or an account that can write here", () => {
  assert.equal(trustedAuthor("github-actions[bot]", () => "none"), true);
  assert.equal(trustedAuthor("maintainer", () => "admin"), true);
  assert.equal(trustedAuthor("colleague", () => "write"), true);
  assert.equal(trustedAuthor("stranger", () => "read"), false);

  const planted = { ...alert(12), login: "stranger" };
  const { gh, writes } = fakeGh([alert(7), planted]);
  runAlert({ outcome: "failed", runUrl: "run/6", gh });
  assert.deepEqual(writes(), ["comment 7"]);
});

test("a created alert is read back, and one without its label fails the job", () => {
  const labelled = fakeGh([]);
  runAlert({ outcome: "failed", runUrl: "run/7", gh: labelled.gh });
  assert.deepEqual(labelled.writes(), ["create"]);
  assert.ok(labelled.calls.some((c) => c[0] === "issue" && c[1] === "view" && c[2] === "90"));

  const dropped = fakeGh([], { labels: [] });
  assert.throws(() => runAlert({ outcome: "failed", runUrl: "run/8", gh: dropped.gh }), /without the uplink-deps label/);
});
