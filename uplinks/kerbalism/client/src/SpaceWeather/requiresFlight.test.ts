import { getComponent } from "@ksp-gonogo/sitrep-sdk";
import { expect, it } from "vitest";
import "./index.js";

it("Space Weather declares that it needs a vessel in flight", () => {
  expect(getComponent("space-weather")?.requires).toEqual(["flight"]);
});
