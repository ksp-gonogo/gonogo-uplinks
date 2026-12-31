/**
 * A scheduled run of a trampoline workflow dispatches the same workflow. Where a
 * newer run cancels an older one, both sharing a group means the dispatched run
 * cancels its own trampoline and the schedule shows as cancelled. So the group
 * has to tell the two apart, by ref or by event.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", ".github/workflows");

const cancellingTrampolines = readdirSync(DIR)
  .map((file) => ({ file, text: readFileSync(join(DIR, file), "utf8") }))
  .filter(({ text }) => /^ {2}trampoline:$/m.test(text) && /^ {2}cancel-in-progress: true$/m.test(text));

test("the scheduled checks that cancel older runs are the ones looked at", () => {
  assert.deepEqual(cancellingTrampolines.map((w) => w.file).sort(), ["ci-dev-check.yml", "ckan-pins.yml", "published-bundle-check.yml"]);
});

for (const { file, text } of cancellingTrampolines) {
  test(`${file}: the dispatched run is in a different group from the scheduled one`, () => {
    const group = /^concurrency:\n(?: {2}.*\n)*? {2}group: (.*)$/m.exec(text)[1];
    assert.match(group, /\$\{\{ github\.(ref|event_name) \}\}/);
  });
}
