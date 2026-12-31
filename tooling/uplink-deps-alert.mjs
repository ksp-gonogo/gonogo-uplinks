#!/usr/bin/env node
/**
 * Keeps one issue open for as long as the `uplink-deps` nightly is failing:
 *
 *   uplink-deps-alert.mjs --outcome failed|passed|none --run-url <url>
 *
 * A failed run opens the issue, or comments on the newest one already open and
 * closes any older one, so a nightly that keeps failing is one issue with a
 * comment per night rather than a run nobody opens. A passing run of every
 * Uplink closes every one. `none` (a run that checked one Uplink, or a
 * scheduled run that only dispatched the real one) leaves them as they are.
 *
 * An alert is known by the marker in its body. The repository is public, so the
 * marker counts only on an issue opened by the workflow's bot or by an account
 * that can write here.
 *
 * Needs a GH_TOKEN that may write issues. With any other, GitHub still opens an
 * issue on a public repository and drops its labels without an error.
 */
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { WATCH_LABEL } from "./uplink-deps.mjs";

export const ALERT_MARKER = "<!-- uplink-deps-alert -->";
export const ALERT_TITLE = "The uplink-deps nightly is failing";

const BOT = "github-actions[bot]";

/** Whether an alert marker on an issue by `login` is the workflow's own, given how to read an account's permission here. */
export function trustedAuthor(login, permissionOf) {
  return login === BOT || ["admin", "write"].includes(permissionOf(login));
}

const newIssueBody = (runUrl) =>
  [
    "The nightly that checks every Uplink's mod against its newest release failed, so no new release has been checked since.",
    "",
    `Run: ${runUrl}`,
    "",
    "This issue closes itself on the first run that checks every Uplink and passes.",
    "",
    ALERT_MARKER,
  ].join("\n");

/** What to do about the alert issues, given the run's outcome and the open issues that are alerts. */
export function alertSteps(outcome, alerts, runUrl) {
  const oldestFirst = [...alerts].sort((a, b) => a.number - b.number);
  if (outcome === "passed") {
    return oldestFirst.map(({ number }) => ({ action: "close", number, body: `Passed: ${runUrl}` }));
  }
  if (outcome !== "failed") return [];
  const newest = oldestFirst.pop();
  if (!newest) return [{ action: "create", title: ALERT_TITLE, body: newIssueBody(runUrl) }];
  return [
    { action: "comment", number: newest.number, body: `Failed again: ${runUrl}` },
    ...oldestFirst.map(({ number }) => ({ action: "close", number, body: `Duplicate of #${newest.number}` })),
  ];
}

function gh(args) {
  const ran = spawnSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (ran.status !== 0) throw new Error(`gh ${args.join(" ")} exited ${ran.status}\n${ran.stderr}`);
  return ran.stdout;
}

function openAlerts(run) {
  const listed = run([
    "api",
    "repos/{owner}/{repo}/issues?state=open&per_page=100",
    "--paginate",
    "--jq",
    ".[] | select(.pull_request == null) | {number, body, login: .user.login}",
  ]);
  const permissionOf = (login) =>
    run(["api", `repos/{owner}/{repo}/collaborators/${login}/permission`, "--jq", ".permission"]).trim();
  return listed
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line))
    .filter((issue) => (issue.body ?? "").includes(ALERT_MARKER) && trustedAuthor(issue.login, permissionOf));
}

function createAlert(run, { title, body }) {
  run(["label", "create", WATCH_LABEL, "--force", "--color", "0e8a16"]);
  const url = run(["issue", "create", "--title", title, "--body", body, "--label", WATCH_LABEL]).trim();
  console.log(url);
  const { labels } = JSON.parse(run(["issue", "view", url.split("/").pop(), "--json", "labels"]));
  if (!labels.some((label) => label.name === WATCH_LABEL)) {
    throw new Error(`${url} was opened without the ${WATCH_LABEL} label, so GH_TOKEN may not write issues here`);
  }
}

/** Reads the open alerts and carries out what the outcome asks of them. */
export function runAlert({ outcome, runUrl, gh: run = gh }) {
  if (outcome === "none") return;
  for (const step of alertSteps(outcome, openAlerts(run), runUrl)) {
    if (step.action === "create") createAlert(run, step);
    else if (step.action === "comment") run(["issue", "comment", String(step.number), "--body", step.body]);
    else run(["issue", "close", String(step.number), "--comment", step.body]);
  }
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
  runAlert({ outcome, runUrl });
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
