#!/usr/bin/env node
/**
 * Keeps one issue open for as long as the `uplink-deps` nightly is failing:
 *
 *   uplink-deps-alert.mjs --outcome failed|passed|none --run-url <url>
 *
 * A failed run opens the issue, or comments on the one already open, so a
 * nightly that keeps failing is one issue with a comment per night rather than
 * a run nobody opens. A passing run of every Uplink closes it. `none` (a run
 * that checked one Uplink, or a scheduled run that only dispatched the real
 * one) leaves it as it is.
 */
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { WATCH_LABEL } from "./uplink-deps.mjs";

export const ALERT_MARKER = "<!-- uplink-deps-alert -->";
export const ALERT_TITLE = "The uplink-deps nightly is failing";

/** What to do about the alert issue, given the run's outcome and the open issues carrying the watch label. */
export function alertAction(outcome, openIssues, runUrl) {
  const open = openIssues.find((issue) => (issue.body ?? "").includes(ALERT_MARKER));
  if (outcome === "failed") {
    return open
      ? { action: "comment", number: open.number, body: `Failed again: ${runUrl}` }
      : {
          action: "create",
          title: ALERT_TITLE,
          body: [
            "The nightly that checks every Uplink's mod against its newest release failed, so no new release has been checked since.",
            "",
            `Run: ${runUrl}`,
            "",
            "This issue closes itself on the first run that checks every Uplink and passes.",
            "",
            ALERT_MARKER,
          ].join("\n"),
        };
  }
  if (outcome === "passed" && open) {
    return { action: "close", number: open.number, body: `Passed: ${runUrl}` };
  }
  return { action: "none" };
}

function gh(args) {
  const ran = spawnSync("gh", args, { encoding: "utf8" });
  if (ran.status !== 0) throw new Error(`gh ${args.join(" ")} exited ${ran.status}\n${ran.stderr}`);
  return ran.stdout;
}

function main(argv) {
  const at = (name) => argv[argv.indexOf(name) + 1];
  const outcome = at("--outcome");
  const runUrl = at("--run-url") ?? "";
  if (!["failed", "passed", "none"].includes(outcome)) {
    console.error("usage: uplink-deps-alert.mjs --outcome failed|passed|none --run-url <url>");
    return 2;
  }
  if (outcome === "failed") console.log(`::error title=uplink-deps failed::${runUrl}`);
  const open = JSON.parse(
    gh(["issue", "list", "--label", WATCH_LABEL, "--state", "open", "--limit", "200", "--json", "number,body"]) || "[]",
  );
  const step = alertAction(outcome, open, runUrl);
  if (step.action === "create") {
    gh(["label", "create", WATCH_LABEL, "--force", "--color", "0e8a16"]);
    console.log(gh(["issue", "create", "--title", step.title, "--body", step.body, "--label", WATCH_LABEL]).trim());
  } else if (step.action === "comment") {
    gh(["issue", "comment", String(step.number), "--body", step.body]);
  } else if (step.action === "close") {
    gh(["issue", "close", String(step.number), "--comment", step.body]);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
