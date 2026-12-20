#!/usr/bin/env node
/**
 * Checks that every CKAN-listed Uplink's `mod.ckanVersion`, the minimum
 * release of the wrapped mod its package asks for, is in CKAN's own spelling
 * and is never newer than `mod.builtAgainst`. It is the spelling CKAN lists
 * for `builtAgainst` itself, or the same spelling of an older release the
 * Uplink still works with:
 *
 *   check-ckan-pins.mjs [<uplink-dir-name>...]   default: every Uplink
 *
 * It asks CKAN-meta through `uplink-tools deps pin-ckan` run on a scratch copy
 * of each uplink.json, so the tree is never written, and compares what that
 * wrote with what the Uplink declares. A mod CKAN lists no single release for
 * (none, or several) is a failure that names the candidates. Needs the network,
 * and GITHUB_TOKEN so the CKAN-meta contents API is not anonymous.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** CKAN's own spelling split into epoch, the `v` some releases carry, and the rest. */
function spellingParts(spelling) {
  const match = /^(?:(\d+):)?(v?)(.*)$/.exec(spelling);
  return { epoch: match[1] ?? "0", v: match[2], rest: match[3] };
}

/** Negative when `a` is older than `b`, in the way CKAN compares the part after the epoch and `v`. */
function compareRest(a, b) {
  const chunks = (text) => text.match(/\d+|\D+/g) ?? [];
  const x = chunks(a);
  const y = chunks(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === undefined) return -1;
    if (y[i] === undefined) return 1;
    const numeric = /^\d/.test(x[i]) && /^\d/.test(y[i]);
    if (numeric) {
      const d = Number(x[i]) - Number(y[i]);
      if (d !== 0) return d;
    } else if (x[i] !== y[i]) {
      return x[i] < y[i] ? -1 : 1;
    }
  }
  return 0;
}

/**
 * The problem with a declared ckanVersion against the spelling CKAN lists for
 * builtAgainst, or undefined when it is that spelling or an older release in
 * the same spelling (same epoch, same `v`).
 */
export function pinProblem(name, declared, listed) {
  const fix = `Run \`node tooling/uplink-tools.mjs ${name} deps pin-ckan\` for the spelling`;
  if (!declared) {
    return `${name}: mod.ckanVersion is missing, CKAN lists the pin as ${listed}. ${fix}`;
  }
  if (declared === listed) return undefined;
  const a = spellingParts(declared);
  const b = spellingParts(listed);
  if (a.epoch !== b.epoch || a.v !== b.v) {
    return `${name}: mod.ckanVersion is ${declared}, CKAN lists the pin as ${listed}. ${fix}`;
  }
  if (compareRest(a.rest, b.rest) > 0) {
    return `${name}: mod.ckanVersion ${declared} is newer than the ${listed} the Uplink is built against, so it would refuse a player on a release it works with`;
  }
  return undefined;
}

export function ckanUplinks(root = ROOT) {
  return readdirSync(join(root, "uplinks")).filter((name) => {
    try {
      const mod = JSON.parse(readFileSync(join(root, "uplinks", name, "uplink.json"), "utf8")).mod;
      return mod?.tier === "ckan" && Boolean(mod.ckan);
    } catch {
      return false;
    }
  });
}

function problemFor(name) {
  const scratch = mkdtempSync(join(tmpdir(), "ckan-pin-"));
  try {
    const source = join(ROOT, "uplinks", name, "uplink.json");
    const copy = join(scratch, "uplink.json");
    copyFileSync(source, copy);
    const ran = spawnSync(
      process.execPath,
      [join(ROOT, "tooling", "uplink-tools.mjs"), name, "deps", "pin-ckan", "--uplink", scratch],
      { encoding: "utf8" },
    );
    if (ran.status !== 0) return `${name}: ${(ran.stderr || ran.stdout).trim()}`;
    const declared = JSON.parse(readFileSync(source, "utf8")).mod.ckanVersion;
    const listed = JSON.parse(readFileSync(copy, "utf8")).mod.ckanVersion;
    return pinProblem(name, declared, listed);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const names = process.argv.length > 2 ? process.argv.slice(2) : ckanUplinks();
  const problems = names.map(problemFor).filter(Boolean);
  for (const problem of problems) console.error(`✖ ${problem}`);
  if (problems.length === 0) console.log(`✔ ${names.length} CKAN pins are CKAN's own spelling`);
  process.exit(problems.length === 0 ? 0 : 1);
}
