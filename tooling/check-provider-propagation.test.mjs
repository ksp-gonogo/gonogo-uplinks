import assert from "node:assert/strict";
import { test } from "node:test";
import { CLEAN, goneDebt, PLANTED, propagationIn, scan, selfCheck, verdict } from "./check-provider-propagation.mjs";
import { PROPAGATION_DEBT } from "./provider-propagation-debt.mjs";

test("the check sees every planted kind and no clean source", () => {
  assert.equal(selfCheck(), null);
});

test("each planted violation is named by file and function", () => {
  for (const { source, key } of PLANTED) {
    assert.ok(
      propagationIn(source, "x.ts").some((hit) => hit.key === key),
      key,
    );
  }
  for (const source of CLEAN) assert.deepEqual(propagationIn(source, "x.ts"), []);
});

test("a planted violation outside the debt list is reported, and one on it is not", () => {
  const hits = propagationIn(PLANTED[0].source, "uplinks/a/client/src/x.ts");
  assert.match(verdict(1, hits, {}), /uplinks\/a\/client\/src\/x\.ts:2 /);
  assert.equal(verdict(1, hits, Object.fromEntries(hits.map((hit) => [hit.key, "reason"]))), null);
});

test("it is BLIND when it reads nothing", () => {
  assert.match(verdict(scan(undefined, ["missing.ts"]).read, [], {}), /^BLIND/);
});

test("the tree holds nothing outside the debt list and no debt the tree has paid", () => {
  const { read, hits } = scan();
  assert.ok(read > 50, `read ${read} client files`);
  assert.equal(verdict(read, hits, PROPAGATION_DEBT), null);
  assert.deepEqual(goneDebt(hits, PROPAGATION_DEBT), []);
});

test("a stepper call is named by the function it sits in, so a new call beside a debt is not that debt", () => {
  const source = `import { solve } from "@ksp-gonogo/sitrep-sdk";\nfunction known(o) {\n  return solve(o, 1);\n}\nfunction added(o) {\n  return solve(o, 2);\n}\n`;
  const keys = propagationIn(source, "x.ts").map((hit) => hit.key);
  assert.deepEqual(keys, ["x.ts#known", "x.ts#added"]);
  assert.match(verdict(1, propagationIn(source, "x.ts"), { "x.ts#known": "reason" }), /x\.ts:6 added/);
});

test("a stepper imported beside a default import is seen", () => {
  const source = `import sdk, { solve } from "@ksp-gonogo/sitrep-sdk";\nfunction f(o) {\n  return solve(o, 1);\n}\n`;
  assert.deepEqual(propagationIn(source, "x.ts").map((hit) => hit.key), ["x.ts#f"]);
});

test("a stepper passed on by a re-export is seen", () => {
  const named = `export { solve as step } from "@ksp-gonogo/sitrep-sdk";\n`;
  const every = `export * from "@ksp-gonogo/sitrep-sdk";\n`;
  assert.deepEqual(propagationIn(named, "x.ts").map((hit) => hit.key), ["x.ts#export"]);
  assert.deepEqual(propagationIn(every, "x.ts").map((hit) => hit.key), ["x.ts#export"]);
  assert.deepEqual(propagationIn(`export { value } from "@ksp-gonogo/sitrep-sdk";\n`, "x.ts"), []);
});
