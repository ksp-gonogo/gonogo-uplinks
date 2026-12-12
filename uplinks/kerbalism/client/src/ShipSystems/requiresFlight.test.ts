import { getComponent } from "@ksp-gonogo/sitrep-sdk";
import { expect, it } from "vitest";
import "./index.js";

it("Ship Systems declares that it needs a vessel in flight", () => {
  expect(getComponent("ship-systems")?.requires).toEqual(["flight"]);
});
