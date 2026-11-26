import { describe, expect, it } from "vitest";
import { type BadgeScanner, lightFor, positionAt, SCAN_BADGE, scanBadge } from "./rule.js";

/** The R-EO-1: 50 to 500 km. */
const RADAR: BadgeScanner = { minAlt: 50_000, maxAlt: 500_000, lit: true };
/** The MS-2A: 100 to 750 km. */
const MULTI: BadgeScanner = { minAlt: 100_000, maxAlt: 750_000, lit: true };

describe("the scan badge", () => {
  it("says nothing for a craft with no scanner or a height not known", () => {
    expect(scanBadge([], 200_000)).toBeNull();
    expect(scanBadge([RADAR], undefined)).toBeNull();
  });

  it("compares a height with the scanner's own range, not with the body's", () => {
    expect(scanBadge([RADAR], 77_540)?.label).toBe(SCAN_BADGE.imaging);
    expect(scanBadge([RADAR], 40_000)).toEqual({ label: "TOO LOW", tone: "caution" });
    expect(scanBadge([RADAR], 600_000)).toEqual({ label: "TOO HIGH", tone: "caution" });
    expect(scanBadge([RADAR], 77_540)?.tone).toBe("go");
  });

  it("takes the range's edges as inside it", () => {
    expect(scanBadge([RADAR], 50_000)?.label).toBe("IMAGING");
    expect(scanBadge([RADAR], 500_000)?.label).toBe("IMAGING");
  });

  it("says IMAGING plainly when every scanner is working, and counts them only when some are not", () => {
    expect(scanBadge([RADAR, MULTI], 200_000)?.label).toBe("IMAGING");
    expect(scanBadge([RADAR, MULTI], 60_000)?.label).toBe("IMAGING 1 OF 2");
    expect(scanBadge([RADAR, MULTI], 700_000)?.label).toBe("IMAGING 1 OF 2");
  });

  it("names the direction when no scanner is working and they all miss the same way", () => {
    expect(scanBadge([RADAR, MULTI], 40_000)?.label).toBe("TOO LOW");
    expect(scanBadge([RADAR, MULTI], 800_000)?.label).toBe("TOO HIGH");
  });

  it("says OUT OF RANGE when one scanner is below and another above, and none works", () => {
    const low: BadgeScanner = { minAlt: 300_000, maxAlt: 600_000 };
    const high: BadgeScanner = { minAlt: 10_000, maxAlt: 100_000 };
    expect(scanBadge([low, high], 200_000)).toEqual({ label: "OUT OF RANGE", tone: "caution" });
  });

  it("leaves out a scanner that is switched off, and says so when all are", () => {
    expect(scanBadge([RADAR, { ...MULTI, scanning: false }], 60_000)?.label).toBe("IMAGING");
    expect(scanBadge([{ ...RADAR, scanning: false }], 60_000)).toEqual({ label: "SCANNERS OFF", tone: "neutral" });
  });

  it("does not count a scanner that is in range but has no light", () => {
    expect(scanBadge([{ ...RADAR, lit: false }], 200_000)).toEqual({ label: "NO LIGHT", tone: "neutral" });
    expect(scanBadge([{ ...RADAR, lit: false }, MULTI], 200_000)?.label).toBe("IMAGING 1 OF 2");
    expect(scanBadge([{ ...RADAR, lit: true }], 200_000)?.label).toBe("IMAGING");
  });

  it("says LIGHT UNKNOWN, neutral, when a scanner in range has no known light and none is working", () => {
    const unknown: BadgeScanner = { minAlt: 50_000, maxAlt: 500_000 };
    expect(scanBadge([unknown], 200_000)).toEqual({ label: "LIGHT UNKNOWN", tone: "neutral" });
    expect(scanBadge([unknown, { ...RADAR, lit: false }], 200_000)?.label).toBe("LIGHT UNKNOWN");
  });

  it("counts a scanner of unknown light as not working beside one that is", () => {
    expect(scanBadge([{ minAlt: 50_000, maxAlt: 500_000 }, MULTI], 200_000)?.label).toBe("IMAGING 1 OF 2");
  });

  it("does not let a dark scanner hide that another is out of range", () => {
    expect(scanBadge([{ ...RADAR, lit: false }, { minAlt: 10_000, maxAlt: 20_000 }], 200_000)?.label).toBe("TOO HIGH");
  });
});

describe("the light a scanner has", () => {
  it("is always there for a scanner that needs none, or with SCANsat's daylight check off", () => {
    expect(lightFor(false, true, false)).toBe(true);
    expect(lightFor(true, false, false)).toBe(true);
  });

  it("is what the craft's place says for a scanner that needs it, and not known without that", () => {
    expect(lightFor(true, true, true)).toBe(true);
    expect(lightFor(true, true, false)).toBe(false);
    expect(lightFor(true, true, undefined)).toBeUndefined();
  });
});

describe("where the plan has the craft at an instant", () => {
  const run = (weight: number, lon: number[]) => ({
    weight,
    samples: lon.map((longitude, i) => ({ ut: i * 100, latitude: i, longitude })),
  });

  it("takes the heaviest run, between the two samples either side of the instant", () => {
    expect(positionAt([run(0.2, [0, 10]), run(0.8, [0, 40])], 50)).toEqual({ latitude: 0.5, longitude: 20 });
  });

  it("goes the short way round the antimeridian", () => {
    const at = positionAt([run(1, [170, -170])], 50);
    expect(Math.abs(at?.longitude ?? 0)).toBeCloseTo(180, 5);
  });

  it("says nothing outside the run or for an instant not known", () => {
    expect(positionAt([run(1, [0, 10])], 500)).toBeUndefined();
    expect(positionAt([run(1, [0, 10])], Number.NaN)).toBeUndefined();
    expect(positionAt([], 10)).toBeUndefined();
  });
});

describe("a scanner the plan does not know the state of", () => {
  const sensor: BadgeScanner = { minAlt: 50_000, maxAlt: 500_000, lit: true };

  it("reads NOT KNOWN where no scanner is known to be on, never off and never imaging", () => {
    expect(scanBadge([{ ...sensor, unknown: true }], 200_000)).toEqual({
      label: SCAN_BADGE.notKnown,
      tone: "neutral",
    });
  });

  it("does not count it as working beside one that is", () => {
    expect(scanBadge([sensor, { ...sensor, unknown: true }], 200_000)).toEqual({
      label: "IMAGING 1 OF 2",
      tone: "go",
    });
  });

  it("is outranked by a scanner that is known to be on and has a verdict of its own", () => {
    expect(scanBadge([{ ...sensor, scanning: false }, { ...sensor, unknown: true }], 200_000)?.label).toBe(
      SCAN_BADGE.notKnown,
    );
  });
});
