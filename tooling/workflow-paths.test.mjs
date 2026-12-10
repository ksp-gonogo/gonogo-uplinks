import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { missingScripts, scriptsNamedIn } from "./workflow-paths.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

test("every script a workflow or action names is in the tree", () => {
  assert.deepEqual(missingScripts(ROOT), []);
});

test("a workflow calling a script that moved is caught", () => {
  const root = mkdtempSync(join(tmpdir(), "workflow-paths-"));
  mkdirSync(join(root, ".github", "workflows"), { recursive: true });
  mkdirSync(join(root, "tooling"));
  writeFileSync(join(root, "tooling", "uplink-matrix.mjs"), "");
  writeFileSync(
    join(root, ".github", "workflows", "nightly.yml"),
    'run: |\n  node scripts/uplink-matrix.mjs --github > "$RUNNER_TEMP/m.txt"\n  node tooling/uplink-matrix.mjs\n',
  );
  assert.deepEqual(missingScripts(root), [
    { file: join(".github", "workflows", "nightly.yml"), script: "scripts/uplink-matrix.mjs" },
  ]);
});

test("a script in another repository's checkout is left to that repository", () => {
  const root = mkdtempSync(join(tmpdir(), "workflow-paths-"));
  mkdirSync(join(root, ".github", "workflows"), { recursive: true });
  writeFileSync(
    join(root, ".github", "workflows", "w.yml"),
    "      - name: Pack\n        working-directory: gonogo\n        run: node scripts/pack.mjs\n      - name: Own\n        run: node scripts/gone.mjs\n",
  );
  assert.deepEqual(missingScripts(root), [{ file: join(".github", "workflows", "w.yml"), script: "scripts/gone.mjs" }]);
});

test("a path inside another path is not read as a script of this repository", () => {
  assert.deepEqual(scriptsNamedIn("uplinks/x/client/tooling/a.mjs ../tooling/b.mjs tooling/c.mjs"), ["tooling/c.mjs"]);
});

test("the nightly dispatches itself on staging and says when it fails", () => {
  const nightly = readFileSync(join(ROOT, ".github", "workflows", "uplink-deps.yml"), "utf8");
  assert.match(nightly, /gh workflow run uplink-deps\.yml --repo "\$GITHUB_REPOSITORY" --ref staging/);
  assert.match(nightly, /node tooling\/uplink-deps-alert\.mjs/);
  assert.match(nightly, /contains\(needs\.\*\.result, 'failure'\)/);
});
