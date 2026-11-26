#!/usr/bin/env node
/**
 * Fails when an Uplink's client moves an orbit through time itself, by calling
 * one of the SDK's orbit steppers or by solving Kepler's equation in its own
 * code, rather than asking the elected propagation provider.
 *
 * Two kinds of hit. A call of an SDK stepper (`solve`, `solveAnomalies`,
 * `solveConic`, `trySolve`, `trySolveAnomalies`, `propagateVesselOrbit`,
 * `meanAnomalyAt`, `solveEccentricAnomaly`, `solveHyperbolicAnomaly`), by any
 * name it is imported as, or through a namespace import. And a function that
 * solves `M = E - e sin E` (or the hyperbolic `M = e sinh H - H`) by iteration,
 * found by its shape rather than its name.
 *
 * Each hit is `<file>#<function>`, the function it sits in (`<module>` at the top
 * level of a file), so a new call beside one that stands is a hit of its own.
 * A re-export of a stepper from the SDK is a hit as `<file>#export`, as it
 * passes the stepper on under a name this check does not follow. The ones the tree holds today are in
 * `provider-propagation-debt.mjs`, shrink-only. The same rule runs over the
 * app's own source in gonogo; this copy exists because that test cannot read
 * this repository.
 *
 * It proves itself first: a planted violation of each kind must be found and a
 * planted clean source must not, or it exits BLIND. It also refuses to run when
 * it reads no client source.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PROPAGATION_DEBT } from "./provider-propagation-debt.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const STEPPERS = new Set([
  "solve",
  "solveAnomalies",
  "solveConic",
  "trySolve",
  "trySolveAnomalies",
  "propagateVesselOrbit",
  "meanAnomalyAt",
  "solveEccentricAnomaly",
  "solveHyperbolicAnomaly",
]);

const SDK_SOURCE = /^@ksp-gonogo\/(sitrep-sdk|sitrep-client)(\/.*)?$/;

const CLIENT_SOURCE = /^uplinks\/[^/]+\/client\/src\/.+\.tsx?$/;
const OUTSIDE = /(\.test\.tsx?$|\.stories\.tsx?$|\.probe\.tsx?$|\/test\/|\/testing\/|__fixtures__|__generated__|\/dist\/|\.d\.ts$)/;

/** The source with comments and the insides of strings blanked, so every offset and line still matches. */
export function blanked(source) {
  let out = "";
  let i = 0;
  const blank = (text) => text.replace(/[^\n]/g, " ");
  while (i < source.length) {
    const two = source.slice(i, i + 2);
    if (two === "//") {
      const end = source.indexOf("\n", i);
      const stop = end === -1 ? source.length : end;
      out += blank(source.slice(i, stop));
      i = stop;
    } else if (two === "/*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += blank(source.slice(i, stop));
      i = stop;
    } else if (source[i] === '"' || source[i] === "'" || source[i] === "`") {
      const quote = source[i];
      let j = i + 1;
      while (j < source.length && source[j] !== quote) j += source[j] === "\\" ? 2 : 1;
      const inside = source.slice(i + 1, j);
      out += quote + (quote === "`" ? inside : blank(inside)) + quote;
      i = j + 1;
    } else {
      out += source[i];
      i += 1;
    }
  }
  return out;
}

const lineOf = (text, offset) => text.slice(0, offset).split("\n").length;

/** The import specifier text with its quotes, for matching the module it names. */
function importsOf(source) {
  const imports = [];
  const named = /import\s+(?:type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*(["'])([^"']+)\2/g;
  for (const m of source.matchAll(named)) imports.push({ from: m[3], names: m[1], start: m.index, end: m.index + m[0].length });
  const space = /import\s+(?:[\w$]+\s*,\s*)?\*\s+as\s+(\w+)\s+from\s*(["'])([^"']+)\2/g;
  for (const m of source.matchAll(space)) imports.push({ from: m[3], space: m[1], start: m.index, end: m.index + m[0].length });
  return imports;
}

/** Every re-export from the SDK that passes a stepper on: a named one that lists one, or one of everything. */
function reexportsOf(source, text, file) {
  const hits = [];
  const named = /export\s+(?:type\s+)?\{([^}]*)\}\s*from\s*(["'])([^"']+)\2/g;
  for (const m of source.matchAll(named)) {
    if (!SDK_SOURCE.test(m[3])) continue;
    const passes = m[1].split(",").some((part) => {
      const name = /^\s*(?:type\s+)?(\w+)/.exec(part);
      return name !== null && !/^\s*type\s/.test(part) && STEPPERS.has(name[1]);
    });
    if (passes) hits.push({ key: `${file}#export`, line: lineOf(text, m.index) });
  }
  const every = /export\s+\*\s+(?:as\s+\w+\s+)?from\s*(["'])([^"']+)\1/g;
  for (const m of source.matchAll(every)) {
    if (SDK_SOURCE.test(m[2])) hits.push({ key: `${file}#export`, line: lineOf(text, m.index) });
  }
  return hits;
}

const functionAt = (text, offset) => enclosingFunction(text, offset)?.name ?? "<module>";

/** Every call of an SDK stepper in one source text, by the name it was imported under. */
export function stepperCalls(source, file) {
  const raw = source;
  const text = blanked(source);
  const local = new Map();
  const spaces = new Set();
  const imports = importsOf(raw);
  for (const entry of imports) {
    if (!SDK_SOURCE.test(entry.from)) continue;
    if (entry.space) spaces.add(entry.space);
    for (const part of (entry.names ?? "").split(",")) {
      const m = /^\s*(?:type\s+)?(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(part);
      if (m && !/^\s*type\s/.test(part) && STEPPERS.has(m[1])) local.set(m[2] ?? m[1], m[1]);
    }
  }
  const hits = reexportsOf(raw, text, file);
  const inImport = (offset) => imports.some((entry) => offset >= entry.start && offset < entry.end);
  const call = /(?<![\w$.])(\w+)\s*\(/g;
  for (const m of text.matchAll(call)) {
    const name = local.get(m[1]);
    if (name !== undefined && !inImport(m.index)) hits.push({ key: `${file}#${functionAt(text, m.index)}`, line: lineOf(text, m.index) });
  }
  for (const space of spaces) {
    const member = new RegExp(`(?<![\\w$.])${space}\\.(\\w+)\\s*\\(`, "g");
    for (const m of text.matchAll(member)) {
      if (STEPPERS.has(m[1])) hits.push({ key: `${file}#${functionAt(text, m.index)}`, line: lineOf(text, m.index) });
    }
  }
  return hits.sort((a, b) => a.line - b.line);
}

const SINE = String.raw`Math\.sinh?`;
const KEPLER_FORMS = [
  new RegExp(String.raw`(\w+)\s*-\s*[\w.]+\s*\*\s*${SINE}\(\s*\1\s*\)`),
  new RegExp(String.raw`[\w.]+\s*\*\s*${SINE}\(\s*(\w+)\s*\)\s*-\s*\1(?![\w(])`),
  new RegExp(String.raw`(\w+)\s*=\s*[\w.]+\s*\+\s*[\w.]+\s*\*\s*${SINE}\(\s*\1\s*\)`),
  new RegExp(String.raw`(\w+)\s*=\s*[\w.]+\s*\+\s*${SINE}\(\s*\1\s*\)\s*\*\s*[\w.]+`),
];
const LOOP = /\b(for|while)\s*\(|\bdo\s*\{/;
const NOT_A_FUNCTION = /(\b(if|for|while|switch|catch|else|try|do)\b\s*(\([^{}]*\))?\s*)$/;

/** The function a position sits in: its body text and name, or null at module level. */
function enclosingFunction(text, offset) {
  let depth = 0;
  for (let i = offset; i >= 0; i--) {
    if (text[i] === "}") depth += 1;
    else if (text[i] === "{") {
      if (depth > 0) {
        depth -= 1;
        continue;
      }
      const header = text.slice(Math.max(0, i - 300), i);
      if (NOT_A_FUNCTION.test(header)) continue;
      let close = i;
      let open = 0;
      for (; close < text.length; close++) {
        if (text[close] === "{") open += 1;
        else if (text[close] === "}" && --open === 0) break;
      }
      const name =
        /function\s*\*?\s*(\w+)\s*(<[^>]*>)?\s*\([^{}]*$/.exec(header)?.[1] ??
        /(\w+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\b[^(]*)?\([^{}]*$/.exec(header)?.[1] ??
        /(\w+)\s*\([^{}]*$/.exec(header)?.[1];
      if (name === undefined || /^(if|for|while|switch|catch)$/.test(name)) continue;
      return { name, body: text.slice(i, close + 1), at: i };
    }
  }
  return null;
}

/** Every function in one source text that solves Kepler's equation by iteration. */
export function privateSolvers(source, file) {
  const text = blanked(source);
  const found = new Map();
  for (const form of KEPLER_FORMS) {
    for (const m of text.matchAll(new RegExp(form.source, "g"))) {
      const fn = enclosingFunction(text, m.index);
      if (fn === null || !LOOP.test(fn.body)) continue;
      found.set(fn.at, { key: `${file}#${fn.name}`, line: lineOf(text, fn.at) });
    }
  }
  return [...found.values()].sort((a, b) => a.line - b.line);
}

export function propagationIn(source, file) {
  return [...stepperCalls(source, file), ...privateSolvers(source, file)];
}

/** Null when every hit is a debt, else what is wrong. */
export function verdict(read, hits, debt) {
  if (read === 0) return "BLIND: the check read no Uplink client source";
  const fresh = new Map();
  for (const hit of hits) {
    if (hit.key in debt) continue;
    fresh.set(hit.key, [...(fresh.get(hit.key) ?? []), hit.line]);
  }
  if (fresh.size === 0) return null;
  return [
    "An Uplink moves an orbit through time itself, where it should ask the elected propagation provider:",
    ...[...fresh].map(([key, lines]) => `  ${key.split("#")[0]}:${lines.join(",")} ${key.split("#")[1]}`),
  ].join("\n");
}

/** Debt entries the tree has no hit for any more, to be deleted. */
export function goneDebt(hits, debt) {
  const keys = new Set(hits.map((hit) => hit.key));
  return Object.keys(debt).filter((key) => !keys.has(key));
}

/** Reads every Uplink client source under `dir`, or the `files` given. */
export function scan(dir = root, files) {
  const listed =
    files ??
    execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "uplinks"], { cwd: dir, encoding: "utf8" })
      .split("\n")
      .filter((file) => CLIENT_SOURCE.test(file) && !OUTSIDE.test(file));
  const hits = [];
  let read = 0;
  for (const file of listed) {
    let source;
    try {
      source = readFileSync(join(dir, file), "utf8");
    } catch {
      continue;
    }
    read += 1;
    hits.push(...propagationIn(source, file));
  }
  return { read, hits };
}

const P = ["propagate", "VesselOrbit"].join("");
const S = ["try", "Solve"].join("");
const SIN = ["Math", "sin"].join(".");
const SINH = ["Math", "sinh"].join(".");

/** One planted source per kind of hit, with the key each must produce. */
export const PLANTED = [
  { what: "a stepper imported by name", source: `import { ${P} } from "@ksp-gonogo/sitrep-sdk";\n${P}(a, 1);\n`, key: "x.ts#<module>" },
  { what: "a stepper under an alias", source: `import { ${S} as step } from "@ksp-gonogo/sitrep-sdk";\nfunction f(a) {\n  return step(a, 1);\n}\n`, key: "x.ts#f" },
  { what: "a stepper through a namespace", source: `import * as sdk from "@ksp-gonogo/sitrep-sdk";\nsdk.${S}(a, 1);\n`, key: "x.ts#<module>" },
  { what: "a stepper beside a default import", source: `import sdk, { ${S} } from "@ksp-gonogo/sitrep-sdk";\n${S}(a, 1);\n`, key: "x.ts#<module>" },
  { what: "a stepper re-exported", source: `export { ${S} } from "@ksp-gonogo/sitrep-sdk";\n`, key: "x.ts#export" },
  {
    what: "a Newton solver of the elliptic equation",
    source: `function anything(m, e) {\n  let x = m;\n  for (let i = 0; i < 30; i++) x -= (x - e * ${SIN}(x) - m) / (1 - e * Math.cos(x));\n  return x;\n}\n`,
    key: "x.ts#anything",
  },
  {
    what: "a solver of the hyperbolic equation",
    source: `const other = (m, e) => {\n  let h = m;\n  while (Math.abs(h) > 1e-9) h -= (e * ${SINH}(h) - h - m) / (e * Math.cosh(h) - 1);\n  return h;\n};\n`,
    key: "x.ts#other",
  },
  {
    what: "a fixed-point solver",
    source: `function third(m, e) {\n  let x = m;\n  for (let i = 0; i < 30; i++) x = m + e * ${SIN}(x);\n  return x;\n}\n`,
    key: "x.ts#third",
  },
];

/** Sources that must find nothing: the names in a comment and a string, an unrelated import, a loop of sines. */
export const CLEAN = [
  `import { ${P} } from "./local";\n${P}(a, 1);\n`,
  `import { ${P} } from "@ksp-gonogo/sitrep-sdk";\n// ${P}(a, 1)\nconst t = "${P}(a, 1)";\n`,
  `function rings(n, r) {\n  const out = [];\n  for (let i = 0; i < n; i++) out.push(r * ${SIN}(i) - n);\n  return out;\n}\n`,
  `function once(m, e) {\n  return m - e * ${SIN}(m);\n}\n`,
];

/** Null when every planted violation is seen and no clean source is, else which one the check got wrong. */
export function selfCheck() {
  for (const { what, source, key } of PLANTED) {
    if (!propagationIn(source, "x.ts").some((hit) => hit.key === key)) return `BLIND, it did not see ${what}`;
  }
  for (const source of CLEAN) {
    if (propagationIn(source, "x.ts").length > 0) return `BLIND, it reported a clean source:\n${source}`;
  }
  return null;
}

if (process.argv[1] && join(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const blind = selfCheck();
  if (blind) {
    console.error(`check-provider-propagation: ${blind}`);
    process.exit(1);
  }
  const { read, hits } = scan();
  const wrong = verdict(read, hits, PROPAGATION_DEBT);
  if (wrong) {
    console.error(`check-provider-propagation: ${wrong}`);
    process.exit(1);
  }
  const gone = goneDebt(hits, PROPAGATION_DEBT);
  if (gone.length > 0) {
    console.error(`check-provider-propagation: the debt list holds entries the tree no longer has, delete them:\n  ${gone.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`check-provider-propagation: ${read} client files, ${hits.length} hits, all on the debt list.`);
}
