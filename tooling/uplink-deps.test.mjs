import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  applyCheck,
  branchOf,
  decodeKeepingBom,
  existingFor,
  interfaceReview,
  issueBody,
  issueTitle,
  keyIn,
  keyOf,
  mentionsOutsideFences,
  newestNamedTag,
  PROTO_WATCH,
  prBody,
  prTitle,
  reasonOf,
  refreshClientlessReadme,
  referenceGaps,
  supersededBy,
} from "./uplink-deps.mjs";

const result = (verdict, extra = {}) => ({
  schema: "uplink-bump/1",
  uplink: "rp1",
  bumps: [
    {
      name: "RP-1",
      from: "4.7.0.0",
      to: "4.8.1.0",
      binds: "reflection",
      url: "https://example.org/release",
      ckanMinVersion: "v4.8.1.0",
    },
  ],
  changed: ["uplink.json", "README.md"],
  checks: [
    { name: "check", status: "pass" },
    { name: "tests", status: "fail", excerpt: "FAIL widget\n  expected @ksp-gonogo/x" },
  ],
  exercised: { "RP-1": "nothing ran against 4.8.1.0" },
  reference: {},
  verdict,
  ...extra,
});

const key = keyOf("rp1", "RP-1", "4.8.1.0");

test("a key survives the body that carries it, so a second run recognises the first", () => {
  const body = prBody({ result: result("green"), dependency: "RP-1", version: "4.8.1.0", key });
  assert.deepEqual(keyIn({ body }), { uplink: "rp1", dependency: "RP-1", version: "4.8.1.0" });
  assert.equal(existingFor([{ number: 1, body }], key).length, 1);
  assert.equal(existingFor([{ number: 1, body }], keyOf("rp1", "RP-1", "4.9.0.0")).length, 0);
});

test("an older version of the same dependency is superseded, another dependency or Uplink is not", () => {
  const item = (uplink, dep, version, number) => ({
    number,
    body: `<!-- uplink-deps: ${keyOf(uplink, dep, version)} -->`,
  });
  const open = [
    item("rp1", "RP-1", "4.7.5.0", 1),
    item("rp1", "RP-1", "4.8.1.0", 2),
    item("rp1", "Other", "1.0.0", 3),
    item("kos", "RP-1", "1.0.0", 4),
  ];
  assert.deepEqual(supersededBy(open, "rp1", "RP-1", "4.8.1.0").map((i) => i.number), [1]);
  assert.deepEqual(supersededBy(open, "rp1", "RP-1", "4.10.0.0").map((i) => i.number), [1, 2]);
});

test("a branch name is ASCII even for a tag-released mod", () => {
  assert.equal(branchOf("rp1", "RP-1", "4.8.1.0"), "deps/rp1/rp-1-4.8.1.0");
  assert.match(branchOf("principia", "Principia", "2026091103-Lévy"), /^deps\/principia\/principia-[a-z0-9.-]+$/);
});

test("an unverified pull request says nothing in CI ran against the new version", () => {
  const body = prBody({ result: result("unverified"), dependency: "RP-1", version: "4.8.1.0", key });
  assert.ok(
    body.includes("Nothing in CI ran against RP-1 4.8.1.0; the Uplink reaches it by reflection."),
  );
  assert.ok(body.includes("`v4.8.1.0`"));
});

test("a green pull request makes no such claim", () => {
  const body = prBody({ result: result("green"), dependency: "RP-1", version: "4.8.1.0", key });
  assert.ok(!body.includes("Nothing in CI ran"));
  assert.ok(body.includes("behaviour is not checked"));
});

test("a red issue describes the Uplink, names the branch, and addresses nobody", () => {
  const body = issueBody({
    result: result("red"),
    dependency: "RP-1",
    version: "4.8.1.0",
    key,
    branch: "deps/rp1/rp-1-4.8.1.0",
    runUrl: "https://github.com/o/r/actions/runs/1",
  });
  assert.ok(body.includes("### tests"));
  assert.ok(body.includes("expected @ksp-gonogo/x"));
  assert.ok(body.includes("`deps/rp1/rp-1-4.8.1.0`"));
  assert.ok(!mentionsOutsideFences(body));
  assert.ok(!body.includes("example.org"));
  assert.equal(issueTitle("RP-1", "RP-1", "4.8.1.0"), "RP-1 Uplink: fails its checks against RP-1 4.8.1.0");
});

test("the word that names the test machine appears in nothing it writes", () => {
  const all = [
    prBody({ result: result("unverified"), dependency: "RP-1", version: "4.8.1.0", key }),
    issueBody({ result: result("red"), dependency: "RP-1", version: "4.8.1.0", key, branch: "b" }),
    prTitle("rp1", "RP-1", "4.8.1.0"),
  ].join("\n");
  assert.ok(!/\brig\b/i.test(all));
});

test("a commit subject fits the limit", () => {
  assert.ok(prTitle("ferramaerospaceresearch", "Ferram Aerospace Research", "0.16.1.2").length <= 100);
});

test("a failing check turns a green verdict red and replaces the skipped entry", () => {
  const r = result("green", { checks: [{ name: "check", status: "skipped" }, { name: "tests", status: "pass" }] });
  applyCheck(r, { name: "check", status: "fail", excerpt: "x\nerror bake/stale  a.cs:1\ny" });
  assert.equal(r.verdict, "red");
  assert.equal(r.checks.filter((c) => c.name === "check").length, 1);
  assert.equal(reasonOf(r), "check: error bake/stale  a.cs:1");
});

test("a passing check leaves an unverified verdict alone", () => {
  const r = result("unverified", { checks: [{ name: "check", status: "skipped" }] });
  applyCheck(r, { name: "check", status: "pass" });
  assert.equal(r.verdict, "unverified");
});

test("a bump leaves the root README table as it was, so bump pull requests cannot conflict on it", () => {
  const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
  const root = mkdtempSync(join(tmpdir(), "uplink-deps-readme-"));
  try {
    mkdirSync(join(root, "tooling"));
    cpSync(join(repo, "tooling", "generate-root-readme.mjs"), join(root, "tooling", "generate-root-readme.mjs"));
    cpSync(join(repo, "tooling", "uplink-matrix.mjs"), join(root, "tooling", "uplink-matrix.mjs"));
    mkdirSync(join(root, "uplinks", "demo", "client"), { recursive: true });
    writeFileSync(join(root, "uplinks", "demo", "client", "package.json"), "{}\n");
    const declare = (builtAgainst) =>
      writeFileSync(
        join(root, "uplinks", "demo", "uplink.json"),
        JSON.stringify({ id: "demo", name: "Demo", mod: { name: "DemoMod", builtAgainst, tier: "reflection" } }),
      );
    writeFileSync(join(root, "README.md"), "# Repo\n<!-- uplinks:start -->\n<!-- uplinks:end -->\n");
    const run = (...args) =>
      spawnSync("node", [join(root, "tooling", "generate-root-readme.mjs"), ...args], { encoding: "utf8" }).status;

    declare("1.0.0");
    assert.equal(run(), 0);
    declare("1.1.0");
    assert.equal(run("--check"), 0, "a new built-against version does not make the table stale");
    assert.ok(!readFileSync(join(root, "README.md"), "utf8").includes("1.0.0"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a reference set holding the old assembly is a gap, one holding the new version is not", () => {
  const root = mkdtempSync(join(tmpdir(), "uplink-deps-gap-"));
  try {
    mkdirSync(join(root, "uplinks", "demo", "mod"), { recursive: true });
    writeFileSync(
      join(root, "uplinks", "demo", "uplink.json"),
      JSON.stringify({ mod: { name: "Demo", builtAgainst: "2.0.0.0", assembly: "Demo/Demo.dll" } }),
    );
    writeFileSync(
      join(root, "uplinks", "demo", "mod", "x.csproj"),
      "<Project><HintPath>$(KspGameData)/Demo/Demo.dll</HintPath></Project>",
    );
    const gamedata = join(root, "gamedata");
    assert.equal(referenceGaps("demo", gamedata, root).length, 1, "no assembly at all");
    mkdirSync(join(gamedata, "Demo"), { recursive: true });
    const dll = (version) =>
      Buffer.from(`FileVersion\0\0${version}\0`, "utf16le");
    writeFileSync(join(gamedata, "Demo", "Demo.dll"), dll("1.0.0.0"));
    assert.match(referenceGaps("demo", gamedata, root)[0], /is 1\.0\.0\.0, builtAgainst is 2\.0\.0\.0/);
    writeFileSync(join(gamedata, "Demo", "Demo.dll"), dll("2.0.0.0"));
    assert.deepEqual(referenceGaps("demo", gamedata, root), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a bump of an Uplink with no client rewrites its own README, and leaves a client Uplink's alone", () => {
  const root = mkdtempSync(join(tmpdir(), "uplink-deps-clientless-"));
  try {
    const declare = (name, builtAgainst) => {
      mkdirSync(join(root, "uplinks", name), { recursive: true });
      writeFileSync(
        join(root, "uplinks", name, "uplink.json"),
        JSON.stringify({
          id: name,
          name: "Demo",
          description: "Integrates Demo with Gonogo.",
          repo: "https://github.com/o/r",
          gamedata: "GonogoDemoUplink",
          mod: { name: "Demo", tier: "ckan", builtAgainst },
        }),
      );
    };
    const readme = (name) => join(root, "uplinks", name, "README.md");

    declare("bare", "1.0.0");
    refreshClientlessReadme("bare", root);
    assert.match(readFileSync(readme("bare"), "utf8"), /Built against Demo 1\.0\.0\./);
    declare("bare", "1.1.0");
    refreshClientlessReadme("bare", root);
    assert.match(readFileSync(readme("bare"), "utf8"), /Built against Demo 1\.1\.0\./);

    declare("withclient", "1.0.0");
    mkdirSync(join(root, "uplinks", "withclient", "client"));
    writeFileSync(join(root, "uplinks", "withclient", "client", "package.json"), "{}\n");
    refreshClientlessReadme("withclient", root);
    assert.throws(() => readFileSync(readme("withclient"), "utf8"), /ENOENT/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the newest named release is the last on the list, as its tag, escapes decoded", () => {
  const source = `public static readonly string[] ComparedPluginVersions =
        {
            "2026101016-Lichnerowicz-0-g759238feafbefab3c5382215ed19322048cf8467",
            /* "1999-Commented-0-gabc" */
            "2026120901-Lindel\\u00f6f-0-gefa6ded93dd2453b3b08bccdef79af947648f0b7",
        };`;
  assert.equal(newestNamedTag(source, "ComparedPluginVersions"), "2026120901-Lindelöf");
  assert.throws(() => newestNamedTag(source, "WriteAnalysedPluginVersions"), /not declared/);
});

const principiaUplink = () => {
  const dir = mkdtempSync(join(tmpdir(), "review-"));
  mkdirSync(join(dir, "mod"));
  writeFileSync(
    join(dir, "mod", "PrincipiaSession.cs"),
    'ComparedPluginVersions = { "2026120901-Lindel\\u00f6f-0-gefa6ded9", };',
  );
  return dir;
};

test("a Principia release whose journal.proto differs is reviewed as an interface change", async () => {
  const asked = [];
  const review = await interfaceReview({
    watch: PROTO_WATCH.principia,
    uplinkDir: principiaUplink(),
    version: "2027010101-Newton",
    fetchJson: async (url) => {
      asked.push(url);
      return {
        total_commits: 12,
        files: [
          { filename: "serialization/journal.proto", status: "modified" },
          { filename: "ksp_plugin/plugin.cpp", status: "modified" },
          { filename: "physics/ephemeris.hpp", status: "modified" },
        ],
      };
    },
  });
  assert.equal(asked[0], "https://api.github.com/repos/mockingbirdnest/Principia/compare/2026120901-Lindel%C3%B6f...2027010101-Newton");
  assert.equal(review.changed, true);
  assert.match(review.lines.join("\n"), /Interface changed: `serialization\/journal\.proto`/);
  assert.match(review.lines.join("\n"), /- `ksp_plugin\/plugin\.cpp` \(modified\)/);
  assert.doesNotMatch(review.lines.join("\n"), /ephemeris/);
});

test("a Principia release touching no interface file is reviewed as unchanged, its plugin changes still listed", async () => {
  const review = await interfaceReview({
    watch: PROTO_WATCH.principia,
    uplinkDir: principiaUplink(),
    version: "2027010101-Newton",
    fetchJson: async () => ({ files: [{ filename: "ksp_plugin/plugin.cpp", status: "modified" }] }),
  });
  assert.equal(review.changed, false);
  assert.match(review.lines.join("\n"), /Interface unchanged/);
  assert.match(review.lines.join("\n"), /plugin\.cpp/);
});

test("the interface review reaches both the issue and the pull request", () => {
  const review = ["Interface unchanged: no interface file differs between the two tags."];
  const red = issueBody({ result: result("red", { review }), dependency: "Principia", version: "x", key, branch: "b" });
  const green = prBody({ result: result("green", { review }), dependency: "Principia", version: "x", key });
  for (const body of [red, green]) assert.match(body, /### Interface review\n\nInterface unchanged/);
});

test("a CKAN testing release says so in its title and body", () => {
  assert.match(issueTitle("SCANsat", "SCANsat", "22.1", true), /\(CKAN testing\)$/);
  const body = prBody({ result: result("green", { testing: true }), dependency: "SCANsat", version: "22.1", key });
  assert.match(body, /SCANsat 22\.1 is a testing release on CKAN/);
});


test("a fetched interface file keeps its byte order mark, so the vetted copy is the release's own bytes", () => {
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('syntax = "proto2";\n')]);
  assert.equal(Buffer.from(decodeKeepingBom(bytes.buffer), "utf8").subarray(0, 3).toString("hex"), "efbbbf");
  assert.equal(decodeKeepingBom(new TextEncoder().encode("plain").buffer), "plain");
});
