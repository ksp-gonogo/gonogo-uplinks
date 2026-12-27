import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import type { CameraSite } from "./cameraSite.js";
import { continuingClock } from "./continuingClock.js";

const clockAt = (edge: number) => ({
  confirmedEdgeUt: () => edge,
  utNowEstimate: () => 5000,
  onFrame: () => () => {},
});

const elsewhere = (
  over: Partial<Extract<CameraSite, { kind: "elsewhere" }>>,
): CameraSite => ({
  kind: "elsewhere",
  clock: clockAt(100),
  link: "unknown",
  inContact: true,
  delaySeconds: 240,
  ...over,
});

describe("continuingClock", () => {
  it("is one clock across a switch away and back", () => {
    const shared: DelayClockLike = clockAt(4760);
    const flown = continuingClock(42, shared, { kind: "active" });
    const away = continuingClock(42, shared, elsewhere({}));
    const heard = continuingClock(42, shared, elsewhere({ link: "live" }));
    const back = continuingClock(42, shared, { kind: "active" });
    expect([away, heard, back]).toEqual([flown, flown, flown]);
    expect(flown).not.toBe(continuingClock(43, shared, { kind: "active" }));
  });

  it("follows the flown craft, then the delay last shown at, then the camera's own Topic", () => {
    const shared: DelayClockLike = clockAt(4000);
    const clock = continuingClock(42, shared, { kind: "active" });
    expect(clock?.confirmedEdgeUt()).toBe(4000);
    continuingClock(42, shared, elsewhere({}));
    expect(clock?.confirmedEdgeUt()).toBe(4760);
    continuingClock(42, shared, elsewhere({ link: "live" }));
    expect(clock?.confirmedEdgeUt()).toBe(100);
  });

  it("reads the camera's own Topic for a craft out of contact", () => {
    const shared: DelayClockLike = clockAt(4000);
    const clock = continuingClock(42, shared, elsewhere({ inContact: false }));
    expect(clock?.confirmedEdgeUt()).toBe(100);
  });
  /* The screen's clock has no edge while it waits for a new craft's delay. */
  it("releases a flown craft's picture at the delay it is shown at while the screen has none", () => {
    const shared: DelayClockLike = clockAt(Number.NEGATIVE_INFINITY);
    const clock = continuingClock(42, shared, {
      kind: "active",
      drawnDelaySeconds: 240,
    });
    expect(clock?.confirmedEdgeUt()).toBe(4760);
  });

  it("hands the delay worker that same delay", () => {
    const shared = {
      ...clockAt(Number.NEGATIVE_INFINITY),
      snapshot: () => ({ delaySeconds: Number.POSITIVE_INFINITY }),
    };
    const clock = continuingClock(42, shared, {
      kind: "active",
      drawnDelaySeconds: 240,
    }) as typeof shared;
    expect(clock.snapshot().delaySeconds).toBe(240);
  });

  it("follows the screen's clock once it has an edge again", () => {
    const shared: DelayClockLike = clockAt(4000);
    const clock = continuingClock(42, shared, {
      kind: "active",
      drawnDelaySeconds: 240,
    });
    expect(clock?.confirmedEdgeUt()).toBe(4000);
  });
});
