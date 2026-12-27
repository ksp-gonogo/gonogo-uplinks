import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import { act, renderHook } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it } from "vitest";
import {
  dropPendingHistory,
  forgetHistoryFrames,
  noteStampedHistory,
  releaseHistoryWith,
  useFrameReleased,
  useRecordEndReached,
} from "./historyFrame.js";

const CAMERA = 9;
const STILL = { fromRecord: true, undrawn: null, still: true as const, heldSeconds: null };

/** A clock whose shown instant the test sets. */
function clockAt(edge: number, warpRate = 1) {
  const listeners = new Set<(ut: number) => void>();
  const view: DelayClockLike & { snapshot: () => { warpRate: number } } = {
    snapshot: () => ({ warpRate }),
    confirmedEdgeUt: () => edge,
    onFrame: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  const show = (ut: number) =>
    act(() => {
      edge = ut;
      for (const cb of listeners) cb(ut);
    });
  return { view, show };
}

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  act(() => forgetHistoryFrames());
});

function watch(edge: number, warpRate?: number) {
  const clock = clockAt(edge, warpRate);
  stop = releaseHistoryWith(CAMERA, clock.view);
  const { result } = renderHook(() => useFrameReleased(CAMERA));
  const stamp = (ut: number) => act(() => noteStampedHistory(CAMERA, STILL, ut));
  return { ...clock, stamp, released: () => result.current };
}

describe("a camera's released frame", () => {
  it("is taken back when the signal delay becomes known after it, until the time shown reaches it", () => {
    const { show, stamp, released } = watch(1000);
    stamp(1000);
    expect(released()).toBe(true);

    show(824);
    expect(released()).toBe(false);
    show(999);
    expect(released()).toBe(false);
    show(1000);
    expect(released()).toBe(true);
  });

  it("is taken back by the latest of several alike, not the first", () => {
    const { show, stamp, released } = watch(1000);
    stamp(990);
    stamp(1000);
    show(824);
    show(995);
    expect(released()).toBe(false);
    show(1000);
    expect(released()).toBe(true);
  });

  it("stays when the clock steps back by a fraction of a second", () => {
    const { show, stamp, released } = watch(1000);
    stamp(1000);
    show(999.4);
    expect(released()).toBe(true);
  });

  it("stays through the larger steps back of a clock under time warp", () => {
    const { show, stamp, released } = watch(1000, 100);
    stamp(1000);
    show(980);
    expect(released()).toBe(true);
    show(800);
    expect(released()).toBe(false);
  });

  /* A stream of like frames says nothing new, so only their instants tell which one is on the screen. */
  it("is taken back when the clock ran ahead for a moment and let later frames of the same kind through", () => {
    const { show, stamp, released } = watch(940);
    stamp(930);
    for (let ut = 941; ut <= 1000; ut += 1) stamp(ut);
    expect(released()).toBe(true);

    show(1000);
    show(940);
    expect(released()).toBe(false);
    show(999);
    expect(released()).toBe(false);
    show(1000);
    expect(released()).toBe(true);
  });

  it("gives way to the first frame of an earlier instant the game went back to", () => {
    const { show, stamp, released } = watch(940);
    stamp(930);
    for (let ut = 941; ut <= 1000; ut += 1) stamp(ut);
    show(1000);

    act(() => dropPendingHistory(CAMERA));
    stamp(960);
    show(900);
    expect(released()).toBe(false);
    show(960);
    expect(released()).toBe(true);
  });

  it("stays when the camera stopped sending before the clock ran on", () => {
    const { show, stamp, released } = watch(940);
    stamp(930);
    show(1000);
    show(940);
    expect(released()).toBe(true);
  });
});

describe("a recorded picture and the end its record is listed with", () => {
  const END = 1177708.74;
  const RECORD = { fromRecord: true, undrawn: null, heldSeconds: null };

  function playing(warpRate?: number) {
    const clock = clockAt(END - 10, warpRate);
    stop = releaseHistoryWith(CAMERA, clock.view);
    const { result, rerender } = renderHook(
      ({ endUt }: { endUt?: number }) => useRecordEndReached(CAMERA, endUt),
      { initialProps: {} as { endUt?: number } },
    );
    const stamp = (ut: number) =>
      act(() => noteStampedHistory(CAMERA, RECORD, ut));
    return {
      ...clock,
      stamp,
      list: (endUt?: number) => rerender({ endUt }),
      reached: () => result.current,
    };
  }

  it("has not reached an end while none is listed, however long it stands", () => {
    const { show, stamp, reached } = playing();
    for (let now = END - 10; now < END + 60; now += 1) {
      show(now);
      stamp(Math.min(now, END));
    }
    expect(reached()).toBe(false);
  });

  it("has reached a listed end only once the screen shows that instant", () => {
    const { show, stamp, list, reached } = playing();
    list(END);
    stamp(END - 10);
    stamp(END);
    show(END - 5);
    expect(reached()).toBe(false);
    show(END);
    expect(reached()).toBe(true);
  });

  it("has reached it when frames alike carry the picture there", () => {
    const { show, stamp, list, reached } = playing();
    list(END);
    for (let ut = END - 10; ut <= END; ut += 1) {
      show(ut);
      stamp(ut);
    }
    expect(reached()).toBe(true);
  });

  it("allows the last frame to fall a frame's spacing short under warp", () => {
    const { show, stamp, list, reached } = playing(100);
    list(END);
    stamp(END - 60);
    show(END + 1000);
    expect(reached()).toBe(true);
  });

  it("is where it was after the game has stood paused", () => {
    const { show, stamp, list, reached } = playing();
    list(END);
    show(END - 4);
    stamp(END - 4);
    show(END - 4);
    show(END - 4);
    expect(reached()).toBe(false);
  });
});
