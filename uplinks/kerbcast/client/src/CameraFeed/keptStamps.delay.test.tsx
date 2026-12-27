/**
 * The frame stamps Kerbcast sent for two part cameras as their craft was lost,
 * through the real delayed stream hook, `KerbcastDataSource`, delay pipeline
 * and `ViewClock`.
 */

import { clearUplinkHandles } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { replayKeptStamps } from "../test/replayKeptStamps.js";
import stamps from "../test/keptAtCrashStamps.json" with { type: "json" };

afterEach(() => {
  clearUplinkHandles();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each([
  ["whose record is black while its ground is built", stamps.groundBeingBuilt],
  ["whose record has a picture at once", stamps.recordDrawnAtOnce],
])("a camera kept at a crash, %s", (_, recorded) => {
  it("plays the pictures it holds until the record has one, and never shows a black frame", async () => {
    const { atPartGone, beforeChange, drawn } = await replayKeptStamps(recorded);

    expect(atPartGone.length).toBeGreaterThan(0);
    expect(beforeChange.length).toBeGreaterThanOrEqual(atPartGone.length);
    expect(beforeChange.every((label) => label.startsWith("present"))).toBe(true);
    expect(drawn.filter((label) => label.startsWith("black"))).toEqual([]);
    const change = drawn.findIndex((label) => label.startsWith("record"));
    expect(change).toBeGreaterThan(0);
    expect(drawn.slice(change).every((label) => label.startsWith("record"))).toBe(true);
  }, 30_000);
});
