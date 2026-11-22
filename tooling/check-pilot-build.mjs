#!/usr/bin/env node
/**
 * Fails when an Uplink builds a pilot module by hand.
 *
 * A pilot module runs in a worker, which sees no import map, so it has to be
 * self-contained. `uplink-tools bundle` builds it from the entry an Uplink names
 * under "gonogo.pilots" in its client package.json, which is the only way an
 * outside author can. An Uplink that runs esbuild itself, or commits the built
 * module as a string, has a step nobody outside this repository can copy.
 *
 * It proves itself first: each way of building a pilot by hand is planted and
 * must be reported, or it exits BLIND. It also refuses to run when discovery
 * finds no client, because zero violations over zero clients reads as success.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const uplinksDir = join(root, "uplinks");

const SCRIPT = /\.(?:[cm]?[jt]sx?)$/;
const RULES = [
  {
    name: "runs esbuild itself",
    applies: SCRIPT,
    pattern: /(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["']esbuild["']/,
  },
  {
    name: "runs esbuild from a package script",
    applies: /(?:^|\/)package\.json$/,
    pattern: /"[^"]*"\s*:\s*"[^"]*\besbuild\b[^"]*"/,
  },
  {
    name: "carries a module as a string for a worker to load",
    applies: SCRIPT,
    pattern: /data:text\/javascript|type:\s*["'](?:text|application)\/javascript["']/,
  },
];

/** Problems for a set of `{ rel, text }` files, as strings; empty when none builds a pilot by hand. */
export function problemsFor(files) {
  return files.flatMap(({ rel, text }) =>
    RULES.filter((rule) => rule.applies.test(rel) && rule.pattern.test(text)).map(
      (rule) => `${rel} ${rule.name}. Declare the pilot under "gonogo.pilots" in the client package.json and let \`uplink-tools bundle\` build it.`,
    ),
  );
}

function filesOf(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) filesOf(full, out);
    else out.push(full);
  }
  return out;
}

function main() {
  const clients = readdirSync(uplinksDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(uplinksDir, e.name, "client", "package.json")))
    .map((e) => join(uplinksDir, e.name, "client"));
  if (clients.length === 0) {
    console.error("check-pilot-build: discovery found no Uplink client");
    process.exit(1);
  }

  const planted = problemsFor([
    { rel: "client/scripts/embed-pilot.mjs", text: 'import { build } from "esbuild";\n' },
    { rel: "client/package.json", text: '{ "scripts": { "pilot": "esbuild src/pilot.ts --bundle" } }' },
    { rel: "client/src/pilotSource.g.ts", text: 'const u = `data:text/javascript;charset=utf-8,${S}`;\n' },
    { rel: "client/src/register.ts", text: 'new Blob([S], { type: "text/javascript" });\n' },
  ]);
  if (planted.length !== 4 || problemsFor([{ rel: "client/src/index.ts", text: 'import { registerPilot } from "@ksp-gonogo/sitrep-sdk";\n' }]).length !== 0) {
    console.error("check-pilot-build: BLIND, a planted hand-built pilot was not reported");
    process.exit(1);
  }

  const problems = problemsFor(
    clients.flatMap((client) =>
      filesOf(client).map((file) => ({ rel: relative(root, file), text: readFileSync(file, "utf8") })),
    ),
  );
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log(`check-pilot-build: ${clients.length} Uplink clients, none builds a pilot by hand`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
