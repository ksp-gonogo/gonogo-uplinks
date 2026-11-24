import { describe, expect, it } from "vitest";
import {
  scanSpanAt,
  scanSpansOf,
  scannersForSpans,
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

  it("are scanned by the scanners that take in the scan type, and by none that do not", () => {
    const spans = scanSpansOf(steps);
    const radar = { id: "radar", types: 1 };
    const biome = { id: "biome", types: 8 };
    expect(scannersForSpans([radar, biome], spans)).toEqual([radar]);
  });
});
