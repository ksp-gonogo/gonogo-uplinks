import assert from "node:assert/strict";
import { test } from "node:test";
import { ckanUplinks, pinProblem } from "./check-ckan-pins.mjs";

test("an exact spelling is no problem", () => {
  assert.equal(pinProblem("realfuels", "1:v15.15.0.0", "1:v15.15.0.0"), undefined);
});

test("a missing ckanVersion names the spelling CKAN lists", () => {
  assert.match(pinProblem("kos", undefined, "1:1.6.0.1"), /missing.*1:1\.6\.0\.1/);
});

test("the bare pin is not CKAN's spelling when CKAN adds an epoch or a v", () => {
  assert.match(pinProblem("rp1", "4.7.0.0", "v4.7.0.0"), /is 4\.7\.0\.0.*v4\.7\.0\.0/);
});

test("an older release in CKAN's own spelling is the minimum the Uplink still works with", () => {
  assert.equal(pinProblem("realantennas", "v2.13.0.0", "v2.13.1.0"), undefined);
  assert.equal(pinProblem("kerbcast", "1.13.0", "1.13.2"), undefined);
  assert.equal(pinProblem("rp1", "1:v15.9.0", "1:v15.15.0.0"), undefined);
});

test("a ckanVersion newer than builtAgainst is a problem", () => {
  assert.match(pinProblem("realantennas", "v2.13.2.0", "v2.13.1.0"), /newer than/);
  assert.match(pinProblem("kerbcast", "1.14.0", "1.13.2"), /newer than/);
});

test("an older version in another epoch or without CKAN's v is still a spelling problem", () => {
  assert.match(pinProblem("rp1", "v4.6.0.0", "1:v4.7.0.0"), /CKAN lists the pin as/);
  assert.match(pinProblem("rp1", "4.6.0.0", "v4.7.0.0"), /CKAN lists the pin as/);
});

test("the walk finds every CKAN-listed Uplink and none that players install by hand", () => {
  const names = ckanUplinks();
  assert.ok(names.length >= 12);
  assert.ok(!names.includes("principia"));
});
