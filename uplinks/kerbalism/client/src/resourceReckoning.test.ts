import type { TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import { value } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import { resourceBoundaryCrossings } from "./resourceReckoning.js";

const AMOUNTS: Resources = {
  resources: {
    Food: {
      current: value("units", 100),
      max: value("units", 400),
      active: true,
    },
    Oxygen: {
      current: value("units", 50),
      max: value("units", 50),
      active: true,
    },
  },
  meta: { source: "test" },
};

/** Food draining at 0.1/s, Oxygen in balance, accumulators stamped at UT 900. */
function lifeSupport(overrides: Partial<LifeSupport> = {}): LifeSupport {
  return {
    asOfKerbalismUt: value("ut", 900),
    rates: { Food: value("units/s", -0.1), Oxygen: value("units/s", 0) },
    ...overrides,
  };
}

type Resources = TopicPayload<"vessel.resources">;
type LifeSupport = TopicPayload<"kerbalism.lifesupport">;

describe("the moment a level leaves the range it can occupy", () => {
  it("answers with the UT a draining tank reaches its floor at", () => {
    // 100 units at 0.1/s off the UT 900 stamp: empty at UT 1900.
    expect(resourceBoundaryCrossings(AMOUNTS, lifeSupport())).toEqual([
      { resource: "Food", boundary: "floor", atUt: value("ut", 1900) },
    ]);
  });

  it("answers at the ceiling on the same terms, which is the whole point", () => {
    // 300 units of headroom at 1/s: full at UT 1200. Not a special case of
    // the floor and not spelled as one.
    const filling = lifeSupport({ rates: { Food: value("units/s", 1) } });

    expect(resourceBoundaryCrossings(AMOUNTS, filling)).toEqual([
      { resource: "Food", boundary: "ceiling", atUt: value("ut", 1200) },
    ]);
  });

  it("says nothing where there is no rate to reach a boundary on", () => {
    // Oxygen's measured zero, a resource the craft does not carry, an absent
    // ledger and an absent observation: four absences, one empty answer.
    const irrelevant = lifeSupport({
      rates: { Nitrogen: value("units/s", -1) },
    });

    expect(resourceBoundaryCrossings(AMOUNTS, lifeSupport())).toHaveLength(1);
    expect(resourceBoundaryCrossings(AMOUNTS, irrelevant)).toEqual([]);
    expect(resourceBoundaryCrossings(AMOUNTS, null)).toEqual([]);
    expect(resourceBoundaryCrossings(null, lifeSupport())).toEqual([]);
  });

  it("declines to invent one when Kerbalism published no stamp to anchor it to", () => {
    // The same refusal the model makes: with no anchor there is no moment,
    // and a capture time substituted for it would be a UT nobody measured.
    const unstamped = lifeSupport({ asOfKerbalismUt: undefined });

    expect(resourceBoundaryCrossings(AMOUNTS, unstamped)).toEqual([]);
  });
});

/**
 * Under light time the received edge is a one-way trip behind the craft's
 * present, so a reading that is current on arrival still has that trip to be
 * carried across.
 */
describe("a wear gauge on the same crossing path as a consumable", () => {
  const GAUGES: Resources = {
    resources: {
      _ScrubberLife: {
        current: value("units", 0.25),
        max: value("units", 1),
        active: true,
      },
    },
    meta: { source: "test" },
  };
  const PROFILE = {
    processes: [
      {
        name: "non-regenerative scrubber",
        modifiers: ["_Scrubber"],
        inputs: { _ScrubberLife: value("units/s", 0.001) },
        outputs: {},
      },
    ],
  } as unknown as TopicPayload<"kerbalism.profile">;
  const running = (capacity: number) =>
    lifeSupport({
      rates: {},
      processes: [
        {
          resource: "_Scrubber",
          title: "Scrubber",
          capacity: value("units", capacity),
          running: true,
          broken: false,
        },
      ],
    } as Partial<LifeSupport>);

  it("dates the gauge's floor from the declared drain, times the process capacity", () => {
    // 0.25 units at 0.001 x 2 per second off the UT 900 stamp: empty at UT 1025.
    expect(resourceBoundaryCrossings(GAUGES, running(2), PROFILE)).toEqual([
      { resource: "_ScrubberLife", boundary: "floor", atUt: value("ut", 1025) },
    ]);
  });

  it("gives no time without the profile, rather than a guess", () => {
    expect(resourceBoundaryCrossings(GAUGES, running(2), undefined)).toEqual(
      [],
    );
  });

  it("gives no time when the process capacity is unreadable", () => {
    const unreadable = running(2);
    (unreadable.processes?.[0] as { capacity?: unknown }).capacity = undefined;
    expect(resourceBoundaryCrossings(GAUGES, unreadable, PROFILE)).toEqual([]);
  });
});

/*
 * Food drains from UT 900. A craft in a 900 km orbit starting at the middle of
 * the shadow leaves it after about 330 s, so a rate measured there holds that
 * long; a flat span would have held it for 1200 s.
 */
