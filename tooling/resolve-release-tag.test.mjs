import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "resolve-release-tag.mjs");
const run = (...args) => spawnSync("node", [SCRIPT, ...args], { encoding: "utf8" });

test("a release stamps its version over the client tag and the folder", () => {
  const out = run("aero-v1.2.0", "--github");
  assert.equal(out.status, 0, out.stderr);
  assert.match(
    out.stdout,
    /^url=https:\/\/cdn\.jsdelivr\.net\/gh\/ksp-gonogo\/gonogo-uplinks@aero-client-v1\.2\.0\/uplinks\/releases\/aero\/1\.2\.0\/aero\.client\.js$/m,
  );
});

test("a client bundle tag is refused as a release tag", () => {
  const out = run("aero-client-v1.2.0");
  assert.equal(out.status, 2);
  assert.match(out.stderr, /client bundle tag/);
});
