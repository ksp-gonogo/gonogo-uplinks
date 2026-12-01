import { expect, it } from "vitest";
import { kerbalismFailures } from "./predictionGaps.js";

it("lists random failures only while Kerbalism publishes its reliability", () => {
  expect(kerbalismFailures.requires).toBe("kerbalism");
  expect(
    kerbalismFailures.build({ "kerbalism.reliability": undefined }),
  ).toEqual({ id: "kerbalism.failures" });
  expect(
    kerbalismFailures.build({
      "kerbalism.reliability": { coverage: "modeled" },
    })?.gaps,
  ).toEqual([
    { id: "random-failures", label: "Random failures are not modelled" },
  ]);
});
