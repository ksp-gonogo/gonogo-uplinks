/**
 * Every Domain an Uplink's client `requires` is a presence gate its own mod
 * declares and publishes.
 *
 * An augment, contribution or prediction model with `requires: "x"` is shown or
 * built only once `x.available` has said true. Nothing in the app can tell a
 * gate that is slow from one no Uplink declares, so a missing channel leaves the
 * part off for good, with only an "unowned topic" line in the log to say so.
 *
 * The mod half is read from its C# sources: the `"x.available"` string, held in
 * a constant or written inline, must be both declared (used anywhere besides a
 * publish call, which is how a `ChannelDeclaration` or a declaration helper
 * names it) and published through `AddChannelSource` or `Publisher`.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKIPPED = new Set(["obj", "bin", "node_modules", "__generated__", "__fixtures__"]);

function files(dir, keep) {
  if (!existsSync(dir)) return [];
  const found = [];
  for (const name of readdirSync(dir)) {
    if (SKIPPED.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...files(path, keep));
    else if (keep(name)) found.push(path);
  }
  return found;
}

/** Comments out, so a doc comment naming a gate is not read as a use of it. */
function code(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function escape(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The Domains a client's sources name in `requires: "<domain>"`, tests aside. */
function requiredDomains(clientSources) {
  const domains = new Set();
  for (const text of clientSources) {
    for (const m of code(text).matchAll(/\brequires:\s*"([A-Za-z0-9_-]+)"/g)) domains.add(m[1]);
  }
  return [...domains].sort();
}

/** What is missing for one Domain's gate in a mod's C# sources, as a sentence, or null. */
function gateProblem(domain, modSources) {
  const topic = `${domain}.available`;
  const text = modSources.map(code).join("\n");
  const literal = `"${escape(topic)}"`;
  const names = [literal];
  for (const m of text.matchAll(new RegExp(`const\\s+string\\s+(\\w+)\\s*=\\s*${literal}`, "g"))) {
    names.push(`(?:\\w+\\.)?${m[1]}\\b`);
  }
  if (!text.includes(`"${topic}"`)) return `no "${topic}" in the mod's C#`;
  const ref = `(?:${names.join("|")})`;
  const body = text.replace(new RegExp(`const\\s+string\\s+\\w+\\s*=\\s*${literal}`, "g"), "");
  const publish = new RegExp(`(?:AddChannelSource|Publisher)\\(\\s*${ref}`, "g");
  const publishes = [...body.matchAll(publish)].length;
  const declared = [...body.matchAll(new RegExp(ref, "g"))].length > publishes;
  if (!declared) return `"${topic}" is never declared in the manifest`;
  if (publishes === 0) return `"${topic}" is declared but never published`;
  return null;
}

const uplinksDir = join(root, "uplinks");
const uplinks = readdirSync(uplinksDir).filter((n) => statSync(join(uplinksDir, n)).isDirectory());
const isSource = (n) => /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) && !n.endsWith(".d.ts");

let checked = 0;
for (const name of uplinks) {
  const clientSources = files(join(uplinksDir, name, "client", "src"), isSource).map((p) => readFileSync(p, "utf8"));
  const domains = requiredDomains(clientSources);
  if (domains.length === 0) continue;
  checked++;
  test(`${name}: every Domain its client requires is a gate its mod declares and publishes`, () => {
    const modSources = files(join(uplinksDir, name, "mod"), (n) => n.endsWith(".cs")).map((p) => readFileSync(p, "utf8"));
    const problems = domains.map((d) => gateProblem(d, modSources)).filter(Boolean);
    assert.deepEqual(problems, []);
  });
}

test("the Uplinks whose clients require a Domain are found, so the scan is not reading nothing", () => {
  assert.ok(checked >= 5, `found ${checked}`);
});

test("the scan fails a gate the mod never declares", () => {
  assert.match(gateProblem("demo", ["class X { }"]), /no "demo.available"/);
});

test("the scan fails a gate held in a constant but only published", () => {
  const mod = 'const string AvailableTopic = "demo.available"; void R() { host.AddChannelSource(AvailableTopic, _ => true); }';
  assert.match(gateProblem("demo", [mod]), /never declared/);
});

test("the scan fails a gate declared but never published", () => {
  const mod = 'const string AvailableTopic = "demo.available"; var c = new ChannelDeclaration { Topic = AvailableTopic };';
  assert.match(gateProblem("demo", [mod]), /never published/);
});

test("the scan passes a gate declared and published through a qualified constant", () => {
  const consts = 'public const string AvailableTopic = "demo.available";';
  const mod = "var c = new ChannelDeclaration { Topic = Channels.AvailableTopic }; host.AddChannelSource(Channels.AvailableTopic, _ => true);";
  assert.equal(gateProblem("demo", [consts, mod]), null);
});

test("the scan reads requires from code, not from a comment", () => {
  assert.deepEqual(requiredDomains(['// requires: "ghost"\nconst m = { requires: "demo" };']), ["demo"]);
});
