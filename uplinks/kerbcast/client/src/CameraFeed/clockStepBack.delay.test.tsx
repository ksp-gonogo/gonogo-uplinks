/**
 * The screen's clock corrects itself backwards by a second or two while a
 * picture is on the screen, as it does when the measured signal delay replaces
 * an estimate about one delay after a switch of craft. Telemetry holds still
 * through that, and the picture must too.
 */
import { act, clearUplinkHandles, renderHook } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { delayedFeedRig } from "../test/delayedFeedRig.js";
import { forgetHistoryFrames, useHistoryFrame } from "./historyFrame.js";

afterEach(() => {
  act(() => forgetHistoryFrames());
  clearUplinkHandles();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const DELAY = 26;

/** Frames every fifth of a second from UT 100, drawn from the record, watched until UT 104.9 is on the screen. */
async function playing() {
  const feed = await delayedFeedRig({ delaySeconds: DELAY });
  feed.mount();
  for (let n = 0; n < 1000; n += 5) feed.stamp(n, 0, { fromRecord: true });
  for (let i = 0; i < 30; i += 1) await feed.pass(1);
  const history = renderHook(() => useHistoryFrame(42));
  return { feed, mark: () => history.result.current.fromRecord };
}

describe("a picture on the screen when the clock steps back", () => {
  it.each([1.3, 2.5])("stays, and keeps its record mark, through %s seconds", async (step) => {
    const { feed, mark } = await playing();
    expect(feed.shown.stream).not.toBeNull();
    expect(mark()).toBe(true);

    feed.link.delaySeconds += step;
    for (let i = 0; i < 30; i += 1) {
      await feed.pass(0.1);
      expect(feed.shown.stream).not.toBeNull();
      expect(mark()).toBe(true);
    }
  });

  it("goes when it was let through on another craft's shorter delay", async () => {
    const { feed, mark } = await playing();
    feed.link.delaySeconds += 10;
    await feed.pass(0.1);
    expect(feed.shown.stream).toBeNull();
    expect(mark()).toBe(false);
  });

  it.each([0.6, 2.5])("goes when a quickload sets the game back by %s seconds", async (back) => {
    const { feed, mark } = await playing();
    await feed.quickload(back);
    expect(feed.shown.stream).toBeNull();
    expect(mark()).toBe(false);
  });
});
