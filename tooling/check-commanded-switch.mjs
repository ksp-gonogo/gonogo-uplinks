#!/usr/bin/env node
/**
 * Fails when an Uplink client draws an on and off game command as a button.
 *
 * A command that sets something on or off is drawn as the kit's
 * `CommandedPaddle`, with both settings written on it and each side sending its
 * own value: never one button that sends the opposite of the state shown, nor
 * a Start button beside a Stop button. A choice of several is a segmented
 * control. `commanded-switch-scan.mjs` names each shape refused, and gonogo
 * runs the same scan as `packages/core/src/commanded-switch.scan.ts`.
 *
 * It proves itself first: a planted use of each shape must be seen and each
 * allowed shape left alone, or it exits BLIND. It also refuses to report on a
 * walk that found too few files.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ALLOWED, commandedButtonsIn, PLANTED } from "./commanded-switch-scan.mjs";

/** Uses that stay, as { count, why } by file. It only shrinks. */
const ALLOWED_USES = {
  "uplinks/kerbalism/client/src/ShipSystems/diagnostics.tsx": {
    count: 1,
    why: "a script can leave a device alone, which needs a switch that stays pressable with neither side lit; the vendored ui-kit has none",
  },
  "uplinks/kerbalism/client/src/VesselSchematic/partActions.ts": {
    count: 1,
    why: "a contributed part action can be a switch only from the sdk after the vendored one",
  },
};

/** Held well under the live number, so only a broken walk trips it. */
const MINIMUM_FILES = 150;

const NOT_SHIPPED = /\.(test|spec|test-d|stories|probe|d)\.tsx?$|__fixtures__|__generated__|\.g\.tsx?$/;

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const blind = [
  ...Object.entries(PLANTED)
    .filter(([, { rule, source }]) => !commandedButtonsIn("plant.tsx", source).some((f) => f.rule === rule))
    .map(([name]) => `did not see ${name}`),
  ...Object.entries(ALLOWED)
    .filter(([, source]) => commandedButtonsIn("plant.tsx", source).length > 0)
    .map(([name]) => `refused ${name}`),
];
if (blind.length > 0) {
  console.error(`BLIND: ${blind.join("; ")}`);
  process.exit(2);
}

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "uplinks"], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
})
  .split("\n")
  .filter((f) => /\/client\/src\/.*\.tsx?$/.test(f) && !NOT_SHIPPED.test(f) && existsSync(join(root, f)));
if (files.length < MINIMUM_FILES) {
  console.error(`BLIND: walked ${files.length} client source files, expected at least ${MINIMUM_FILES}`);
  process.exit(2);
}

const problems = [];
for (const file of files) {
  const found = commandedButtonsIn(file, readFileSync(join(root, file), "utf8"));
  const allowed = ALLOWED_USES[file]?.count ?? 0;
  if (found.length > allowed) problems.push(...found.map((f) => `${file}:${f.line}: ${f.rule}, ${f.why}`));
  if (found.length < allowed) problems.push(`${file}: the list says ${allowed} and the file holds ${found.length}; lower it`);
}
for (const file of Object.keys(ALLOWED_USES)) {
  if (!files.includes(file)) problems.push(`${file}: on the list and not in the tree; remove it`);
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  console.error("Draw an on and off command as <CommandedPaddle> from @ksp-gonogo/ui-kit, and a choice of several as a segmented control.");
  process.exit(1);
}
console.log(`commanded switches: ${files.length} client files, ${Object.keys(PLANTED).length} plants seen, no on and off command drawn as a button`);
