import assert from "node:assert/strict";
import { test } from "node:test";
import { problemsFor } from "./check-pilot-build.mjs";

test("reports an Uplink that runs esbuild in its scripts", () => {
  assert.equal(problemsFor([{ rel: "uplinks/x/client/scripts/embed-pilot.mjs", text: 'import { build } from "esbuild";' }]).length, 1);
});

test("reports a committed string that a worker loads as a module", () => {
  assert.equal(problemsFor([{ rel: "uplinks/x/client/src/pilotSource.g.ts", text: "const u = `data:text/javascript,${S}`;" }]).length, 1);
});

test("passes a client that only registers its pilot", () => {
  assert.deepEqual(problemsFor([{ rel: "uplinks/x/client/src/a.ts", text: 'registerPilot({ module: { export: "p" } });' }]), []);
});
