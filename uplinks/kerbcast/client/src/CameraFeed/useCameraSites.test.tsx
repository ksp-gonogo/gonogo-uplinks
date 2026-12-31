import { act, renderHook, setupStreamFixture } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { KerbcastCameraSite } from "../__generated__/contract.js";
import { useNowForLosses } from "./useCameraSites.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const LOST = [{ siteKey: "vessel:1", centre: "vessel:guid", lostUt: { magnitude: 1000 } }] as unknown as KerbcastCameraSite[];

it("moves the time on only when it looks again, never because the tile happened to draw", async () => {
  const stream = setupStreamFixture();
  const { result, rerender } = renderHook(() => useNowForLosses(LOST), { wrapper: stream.Provider });
  await act(async () => {
    stream.wall.advanceBy(1000);
    stream.emit("comms.delay", { oneWaySeconds: 0 }, { validAt: 1000, deliveredAt: 1000 });
    stream.store.beginFrame();
    await vi.advanceTimersByTimeAsync(500);
  });
  const before = result.current;
  expect(before).toBeCloseTo(1000, 0);

  stream.wall.advanceBy(50);
  rerender();
  expect(result.current).toBe(before);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(result.current).toBeCloseTo((before as number) + 50, 0);
});
