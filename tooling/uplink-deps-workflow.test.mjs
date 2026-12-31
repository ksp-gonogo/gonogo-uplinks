/**
 * The parts of `uplink-deps.yml` that only show on a runner: which token each
 * GitHub call gets, and what the read step does with a channel it cannot read.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ghEnv } from "./uplink-deps.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const workflow = readFileSync(join(HERE, "..", ".github/workflows/uplink-deps.yml"), "utf8");

/** The text of one top-level job. */
const job = (id) => new RegExp(`^ {2}${id}:\\n((?: {4}.*\\n|\\n)*)`, "m").exec(workflow)[1];

/** The text of one named step of a job. */
const step = (id, name) => {
  const found = job(id)
    .split(/^ {6}- /m)
    .find((text) => text.startsWith(`name: ${name}\n`));
  assert.ok(found, `${id} has no step ${name}`);
  return found;
};

test("the alert job reads and writes issues with the job's own token", () => {
  assert.match(job("alert"), /^ {6}GH_TOKEN: \$\{\{ github\.token \}\}$/m);
  assert.ok(!job("alert").includes("UPLINK_DEPS_TOKEN"));
  assert.match(workflow, /^ {2}issues: write$/m);
});

test("the bump step is given the job's own token for its issue calls", () => {
  assert.match(step("watch", "Bump and open a pull request or an issue"), /ISSUES_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(job("watch"), /^ {6}GH_TOKEN: \$\{\{ secrets\.UPLINK_DEPS_TOKEN \|\| github\.token \}\}$/m);
});

test("issue and label calls take the job's token, pull request calls keep the other", () => {
  const env = { GH_TOKEN: "pushes", ISSUES_TOKEN: "job" };
  for (const args of [["issue", "list"], ["issue", "create"], ["issue", "close", "4"], ["label", "create", "x"]]) {
    assert.deepEqual(ghEnv(args, env), { GH_TOKEN: "job" }, args.join(" "));
  }
  for (const args of [["pr", "list"], ["pr", "create"], ["pr", "close", "4"]]) {
    assert.deepEqual(ghEnv(args, env), {}, args.join(" "));
  }
  assert.deepEqual(ghEnv(["issue", "list"], { GH_TOKEN: "pushes" }), {});
});

test("every gh call in the bump script picks its token that way", () => {
  const source = readFileSync(join(HERE, "uplink-deps.mjs"), "utf8");
  assert.equal(source.match(/sh\("gh"/g).length, 1);
});

/** Runs the read step's script with a `deps` read that exits with `codes`, one per attempt. */
function readStep(codes) {
  const dir = mkdtempSync(join(tmpdir(), "uplink-deps-step-"));
  const lines = step("watch", "Is anything behind").split("\n");
  const script = lines
    .slice(lines.findIndex((line) => line.trim() === "run: |") + 1)
    .map((line) => line.slice(10))
    .join("\n")
    .replaceAll("${{ matrix.name }}", "rp1");
  writeFileSync(join(dir, "codes"), codes.join("\n"));
  const stub = (name, body) => {
    writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  stub("node", `echo x >> "${dir}/reads"\nexit "$(sed -n "$(wc -l < "${dir}/reads" | tr -d ' ')p" "${dir}/codes")"`);
  stub("sleep", "exit 0");
  const ran = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
    encoding: "utf8",
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      RUNNER_TEMP: dir,
      GITHUB_OUTPUT: join(dir, "output"),
      CHANNEL: "stable",
    },
  });
  return {
    status: ran.status,
    reads: readFileSync(join(dir, "reads"), "utf8").trim().split("\n").length,
    output: readFileSync(join(dir, "output"), "utf8").trim(),
  };
}

test("a channel that could not be read is read again", () => {
  assert.deepEqual(readStep([2, 10]), { status: 0, reads: 2, output: "code=10" });
  assert.deepEqual(readStep([2, 2, 0]), { status: 0, reads: 3, output: "code=0" });
});

test("a channel that stays down fails the leg after the third read", () => {
  assert.deepEqual(readStep([2, 2, 2]), { status: 1, reads: 3, output: "code=2" });
});

test("any other answer is read once", () => {
  assert.deepEqual(readStep([0]), { status: 0, reads: 1, output: "code=0" });
  assert.equal(readStep([1]).reads, 1);
});
