import {
  getAugmentsForSlot,
  getContributionsForSlot,
} from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import "./index";

/*
 * The Uplink publishes no `principia.available` Topic: a client gates on the
 * Principia Topics themselves. Anything registered with `requires: "principia"`
 * makes the app subscribe to that Topic, which the mod answers with
 * unknownTopic.
 */
describe("what the Principia client registers", () => {
  it("waits on no availability Topic the Uplink does not publish", () => {
    const registered = [
      ...getAugmentsForSlot("maneuver-planner.sections"),
      ...getAugmentsForSlot("orbit-view.sections"),
      ...getContributionsForSlot("flight-plan.steps"),
    ];
    expect(registered.length).toBeGreaterThan(0);
    expect(
      registered.filter((r) => (r as { requires?: string }).requires),
    ).toEqual([]);
  });
});
