import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDelayWindow } from "./useDelayWindow.js";

describe("useDelayWindow", () => {
  let ut = 1000;
  const view = { utNowEstimate: () => ut } as unknown as DelayClockLike;

  beforeEach(() => {
    vi.useFakeTimers();
    ut = 1000;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const tick = (seconds: number) =>
    act(() => {
      ut += seconds;
      vi.advanceTimersByTime(seconds * 1000);
    });

  it("is open from the start of a feed until one signal delay has passed", () => {
    const { result } = renderHook(() => useDelayWindow(42, true, 500, view));
    expect(result.current).toBe(true);
    tick(499);
    expect(result.current).toBe(true);
    tick(2);
    expect(result.current).toBe(false);
  });

  it("opens again when the link comes back up", () => {
    const { result, rerender } = renderHook(
      ({ up }) => useDelayWindow(42, up, 500, view),
      { initialProps: { up: true } },
    );
    tick(600);
    expect(result.current).toBe(false);
    rerender({ up: false });
    expect(result.current).toBe(false);
    rerender({ up: true });
    expect(result.current).toBe(true);
  });

  it("is never open with no signal delay", () => {
    const { result } = renderHook(() => useDelayWindow(42, true, 0, view));
    expect(result.current).toBe(false);
  });

  it("is not open when the game's present cannot be read", () => {
    const { result } = renderHook(() => useDelayWindow(42, true, 500, undefined));
    expect(result.current).toBe(false);
  });

  it("does not reopen when the delay changes while the feed runs", () => {
    const { result, rerender } = renderHook(
      ({ delay }) => useDelayWindow(42, true, delay, view),
      { initialProps: { delay: 500 } },
    );
    tick(600);
    rerender({ delay: 510 });
    expect(result.current).toBe(false);
  });
});
