import { describe, expect, it } from "vitest";
import {
  claimedRuns,
  deviceStateAt,
  scanSpanAt,
  scanSpansOf,
  withinScanSpans,
} from "./scanSpans.js";

const steps = [
  { id: "1", kind: "launch", fromUt: 0, toUt: 100 },
  { id: "2", kind: "wait-time", fromUt: 100, toUt: 4_000 },
  { id: "3", kind: "scansat.scan.altimetry-low", fromUt: 4_000, toUt: 5_000 },
  { id: "4", kind: "wait-time", fromUt: 5_000, toUt: 9_000 },
];

describe("the stretches of a plan that scan", () => {
  it("are the scan steps and nothing else, and none where the plan states no steps", () => {
    expect(scanSpansOf(steps)).toEqual([{ fromUt: 4_000, toUt: 5_000, bit: 1 }]);
    expect(scanSpansOf(undefined)).toEqual([]);
    expect(scanSpansOf(steps.filter((s) => s.kind !== "scansat.scan.altimetry-low"))).toEqual([]);
  });

  it("hold an instant at either end and not outside", () => {
    const spans = scanSpansOf(steps);
    expect(scanSpanAt(spans, 4_000)?.bit).toBe(1);
    expect(scanSpanAt(spans, 5_000)?.bit).toBe(1);
    expect(scanSpanAt(spans, 3_999)).toBeUndefined();
    expect(scanSpanAt(spans, 5_001)).toBeUndefined();
  });

  it("keep only the samples of a track inside them", () => {
    const track = [3_900, 4_000, 4_500, 5_000, 5_100].map((ut) => ({ ut }));
    expect(withinScanSpans(track, scanSpansOf(steps)).map((s) => s.ut)).toEqual([4_000, 4_500, 5_000]);
  });
});

describe("what a scanner claims of a run, given when the run has its device on", () => {
  const ID = "device:7:SCANsat:0";
  const track = (from: number, to: number) =>
    Array.from({ length: (to - from) / 100 + 1 }, (_, i) => ({ ut: from + i * 100 }));
  it("claims the whole step where the run states no such device", () => {
    const [run] = claimedRuns([{ weight: 1, steps, samples: track(3_000, 6_000) }], 1, ID);
    expect(run?.samples.map((s) => s.ut)).toEqual(track(4_000, 5_000).map((s) => s.ut));
  });

  it("claims only the stretch the device is on when it stops itself for want of charge in the middle of the step", () => {
    const devices = [{ id: ID, label: "Scanner", on: [{ fromUt: 3_000, toUt: 4_400 }] }];
    const [run] = claimedRuns([{ weight: 1, steps, samples: track(3_000, 6_000), devices }], 1, ID);
    expect(run?.samples.map((s) => s.ut)).toEqual([4_000, 4_100, 4_200, 4_300, 4_400]);
  });

  it("claims nothing after the moment its state is not known", () => {
    const devices = [
      { id: ID, label: "Scanner", on: [{ fromUt: 3_000, toUt: 4_200 }], unknownFromUt: 4_200 },
    ];
    const [run] = claimedRuns([{ weight: 1, steps, samples: track(3_000, 6_000), devices }], 1, ID);
    expect(Math.max(...(run?.samples ?? []).map((s) => s.ut))).toBe(4_200);
  });

  it("claims nothing from a device the run states that is never on", () => {
    const devices = [{ id: ID, label: "Scanner", on: [] }];
    const [run] = claimedRuns([{ weight: 1, steps, samples: track(3_000, 6_000), devices }], 1, ID);
    expect(run?.samples).toEqual([]);
  });

  it("keeps each run's own answer, since a device stops at a different time in each", () => {
    const early = [{ id: ID, label: "Scanner", on: [{ fromUt: 3_000, toUt: 4_100 }] }];
    const late = [{ id: ID, label: "Scanner", on: [{ fromUt: 3_000, toUt: 4_900 }] }];
    const [a, b] = claimedRuns(
      [
        { weight: 0.5, steps, samples: track(3_000, 6_000), devices: early },
        { weight: 0.5, steps, samples: track(3_000, 6_000), devices: late },
      ],
      1,
      ID,
    );
    expect(a?.samples.length).toBeLessThan(b?.samples.length ?? 0);
  });

  it("says what a run has a device doing at an instant, and nothing where it states none", () => {
    const devices = [
      { id: ID, label: "Scanner", on: [{ fromUt: 100, toUt: 200 }], unknownFromUt: 500 },
    ];
    expect(deviceStateAt(devices, ID, 150)).toBe("on");
    expect(deviceStateAt(devices, ID, 300)).toBe("off");
    expect(deviceStateAt(devices, ID, 500)).toBe("unknown");
    expect(deviceStateAt(devices, "device:9:SCANsat:0", 150)).toBeUndefined();
    expect(deviceStateAt(undefined, ID, 150)).toBeUndefined();
  });
});

describe("what a scanner claims of each run, from that run's own steps", () => {
  const track = (from: number, to: number) =>
    Array.from({ length: (to - from) / 100 + 1 }, (_, i) => ({ ut: from + i * 100, latitude: 0, longitude: 0, altitude: 0 }));
  const short = [
    { id: "1", kind: "launch", fromUt: 0, toUt: 100 },
    { id: "2", kind: "wait-time", fromUt: 100, toUt: 464 },
  ];
  const later = [
    { id: "1", kind: "launch", fromUt: 0, toUt: 100 },
    { id: "3", kind: "scansat.scan.altimetry-low", fromUt: 4_500, toUt: 4_800 },
  ];

  it("claims nothing in a run that never reaches the scan step, and its own stretch in one that does", () => {
    const [a, b] = claimedRuns(
      [
        { weight: 0.5, steps: short, samples: track(0, 5_000) },
        { weight: 0.5, steps: later, samples: track(0, 5_000) },
      ],
      1,
      undefined,
    );
    expect(a?.samples).toEqual([]);
    expect(a?.maybe).toEqual([]);
    expect(b?.samples.map((s) => s.ut)).toEqual(track(4_500, 4_800).map((s) => s.ut));
  });

  it("claims only the steps for a type the scanner takes in", () => {
    const [run] = claimedRuns([{ weight: 1, steps, samples: track(3_000, 6_000) }], 8, undefined);
    expect(run?.samples).toEqual([]);
  });

  it("marks a run whose steps are not stated as not known, never as one that does not scan", () => {
    const [run] = claimedRuns([{ weight: 1, samples: track(0, 300) }], 1, undefined);
    expect(run?.samples).toEqual([]);
    expect(run?.maybe).toHaveLength(4);
  });

  it("puts what lies inside a scan step the flight could not state in maybe, not in the claim", () => {
    const unsure = [
      { id: "1", kind: "launch", fromUt: 0, toUt: 100 },
      { id: "3", kind: "scansat.scan.altimetry-low", fromUt: 4_500, toUt: 4_800, unknown: true },
    ];
    const [run] = claimedRuns([{ weight: 1, steps: unsure, samples: track(0, 5_000) }], 1, undefined);
    expect(run?.samples).toEqual([]);
    expect(run?.maybe.map((s) => s.ut)).toEqual(track(4_500, 4_800).map((s) => s.ut));
  });
});
