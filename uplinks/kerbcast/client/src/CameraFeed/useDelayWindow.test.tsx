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
    expect(result.current.delayWindowOpen).toBe(true);
    tick(499);
    expect(result.current.delayWindowOpen).toBe(true);
    tick(2);
    expect(result.current.delayWindowOpen).toBe(false);
  });

  it("opens again when the link comes back up", () => {
    const { result, rerender } = renderHook(
      ({ up }) => useDelayWindow(42, up, 500, view),
      { initialProps: { up: true } },
    );
    tick(600);
    expect(result.current.delayWindowOpen).toBe(false);
    rerender({ up: false });
    expect(result.current.delayWindowOpen).toBe(false);
    rerender({ up: true });
    expect(result.current.delayWindowOpen).toBe(true);
  });

  it("says when the span began with a move to another camera", () => {
    const { result, rerender } = renderHook(
      ({ id, up }) => useDelayWindow(id, up, 500, view),
      { initialProps: { id: 42 as number | null, up: true } },
    );
    expect(result.current.movedCamera).toBe(false);
    rerender({ id: null, up: true });
    rerender({ id: 43, up: true });
    expect(result.current).toEqual({ delayWindowOpen: true, movedCamera: true, switchedOn: false });
    rerender({ id: 43, up: false });
    rerender({ id: 43, up: true });
    expect(result.current).toEqual({ delayWindowOpen: true, movedCamera: false, switchedOn: false });
  });

  it("says when the span began with signal delay switched on, and lasts a little past the delay", () => {
    const { result, rerender } = renderHook(
      ({ delay, up }) => useDelayWindow(42, up, delay, view),
      { initialProps: { delay: 0, up: true } },
    );
    tick(10);
    rerender({ delay: 40, up: true });
    expect(result.current).toEqual({ delayWindowOpen: true, movedCamera: false, switchedOn: true });
    tick(42);
    expect(result.current.delayWindowOpen).toBe(true);
    tick(5);
    expect(result.current.delayWindowOpen).toBe(false);

    rerender({ delay: 40, up: false });
    rerender({ delay: 40, up: true });
    expect(result.current).toEqual({ delayWindowOpen: true, movedCamera: false, switchedOn: false });
  });

  it("does not take the first delay a screen hears for signal delay switched on", () => {
    const { result, rerender } = renderHook(
      ({ delay }) => useDelayWindow(42, true, delay, view),
      { initialProps: { delay: null as number | null } },
    );
    tick(1);
    rerender({ delay: 40 });
    expect(result.current).toEqual({ delayWindowOpen: true, movedCamera: false, switchedOn: false });
  });

  it("knows signal delay was switched on though its length is heard a moment later", () => {
    const { result, rerender } = renderHook(
      ({ delay }) => useDelayWindow(42, true, delay, view),
      { initialProps: { delay: 0 as number | null } },
    );
    tick(10);
    rerender({ delay: null });
    tick(1);
    rerender({ delay: 40 });
    expect(result.current.switchedOn).toBe(true);
  });

  it("is never open with no signal delay", () => {
    const { result } = renderHook(() => useDelayWindow(42, true, 0, view));
    expect(result.current.delayWindowOpen).toBe(false);
  });

  it("is not open when the game's present cannot be read", () => {
    const { result } = renderHook(() => useDelayWindow(42, true, 500, undefined));
    expect(result.current.delayWindowOpen).toBe(false);
  });

  it("does not reopen when the delay changes while the feed runs", () => {
    const { result, rerender } = renderHook(
      ({ delay }) => useDelayWindow(42, true, delay, view),
      { initialProps: { delay: 500 } },
    );
    tick(600);
    rerender({ delay: 510 });
    expect(result.current.delayWindowOpen).toBe(false);
  });
});
