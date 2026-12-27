/**
 * A camera that starts its picture again inside a running feed: nothing read
 * before the restart is shown after it, and nothing read after it is thrown
 * away. Runs the real delayed stream hook, `KerbcastDataSource`, delay pipeline
 * and `ViewClock`; only the WebRTC transport (`MockSidecar`) and the browser's
 * WebCodecs track I/O are faked.
 */

import { act, clearUplinkHandles, renderHook } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { delayedFeedRig } from "../test/delayedFeedRig.js";
import { useHistoryFrame } from "./historyFrame.js";

afterEach(() => {
  clearUplinkHandles();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a camera restarting its picture", () => {
  it.each([
    ["a moment on", 0],
    ["a minute back, on the record", -60],
  ])("shows the frames of a new run %s, and none of those held from the old one", async (_, utShift) => {
    const feed = await delayedFeedRig();
    feed.mount();
    await feed.arrive(0, 0, feed.frame(0));
    await feed.arrive(1, 1, feed.frame(1), utShift);
    await feed.arrive(2, 1, feed.frame(2), utShift);

    expect(await feed.shownAfterTheDelay()).toEqual(["frame 1", "frame 2"]);
  });

  /* A loss of signal ends with a restart at the instant the craft is heard from again. */
  it("drops the frames held from a loss of signal when the new run starts past them, and says nothing", async () => {
    const feed = await delayedFeedRig();
    feed.mount();
    const history = renderHook(() => useHistoryFrame(42));
    for (let n = 0; n < 3; n += 1) await feed.arrive(n, 0, feed.frame(n), { fromRecord: true, utShift: 30 });
    for (let n = 3; n < 6; n += 1) await feed.arrive(n, 1, feed.frame(n), { fromRecord: true, utShift: 60 });
    expect(feed.drawn()).toEqual([]);

    await feed.pass(65);
    expect(await feed.shownAfterTheDelay()).toEqual(["frame 3", "frame 4", "frame 5"]);
    expect(history.result.current.undrawn).toBeNull();
  });

  it("drops what it held when the restart comes on a withheld frame, which dates nothing", async () => {
    const feed = await delayedFeedRig();
    feed.mount();
    await feed.arrive(0, 0, feed.frame(0));
    act(() => feed.stamp(1, 1, { undrawnReason: "withheld" }));
    await feed.arrive(2, 1, feed.frame(2));

    expect(await feed.shownAfterTheDelay()).toEqual(["frame 2"]);
  });

  it("takes the first restart count a feed hears as its own, whatever an earlier watch heard", async () => {
    const feed = await delayedFeedRig();
    feed.stamp(-50, 3);
    feed.mount();
    await feed.arrive(1, 0, feed.frame(1));
    await feed.arrive(2, 0, feed.frame(2));

    expect(await feed.shownAfterTheDelay()).toEqual(["frame 1", "frame 2"]);
  });

  it("shows every frame of a camera that does not restart", async () => {
    const feed = await delayedFeedRig();
    feed.mount();
    await feed.arrive(1, 0, feed.frame(1));
    await feed.arrive(2, 0, feed.frame(2));

    expect(await feed.shownAfterTheDelay()).toEqual(["frame 1", "frame 2"]);
  });
});

describe("a frame of the present in a feed drawn from the record", () => {
  it.each([
    ["in the same run", 0],
    ["starting a new run", 1],
  ])("waits out the signal delay when it arrives %s", async (_, run) => {
    const feed = await delayedFeedRig({ delaySeconds: 4 });
    feed.mount();
    for (let i = 0; i < 10; i += 1) await feed.pass(1);
    feed.stamp(150, 0, { fromRecord: true });
    await feed.arrive(150, 0, feed.frame(150));
    await feed.pass(0.1);
    expect(feed.drawn()).toEqual(["frame 150"]);

    await feed.arrive(275, run, feed.frame(275));
    for (let i = 0; i < 35; i += 1) {
      await feed.pass(0.1);
      expect(feed.drawn()).not.toContain("frame 275");
    }
    for (let i = 0; i < 10; i += 1) await feed.pass(0.1);
    expect(feed.drawn()).toContain("frame 275");
  });
});

describe("a feed going from the present to the record before the record has a picture", () => {
  /* The record frames are of the instant now shown, 3 seconds before the present frames still held. */
  const unbuilt = { utShift: -3, fromRecord: true, undrawnReason: "nearTerrain" } as const;
  const drawnRecord = { utShift: -3, fromRecord: true } as const;

  async function held() {
    const feed = await delayedFeedRig();
    feed.mount();
    for (let n = 0; n < 3; n += 1) await feed.arrive(n, 0, feed.frame(n));
    return feed;
  }

  it("plays the frames it holds", async () => {
    const feed = await held();
    await feed.arrive(4, 1, feed.frame(4), unbuilt);
    await feed.arrive(5, 1, feed.frame(5), unbuilt);

    expect(await feed.shownAfterTheDelay()).toEqual(["frame 0", "frame 1", "frame 2"]);
  });

  it("changes to the record at its first frame with a picture", async () => {
    const feed = await held();
    await feed.arrive(4, 1, feed.frame(4), unbuilt);
    await feed.arrive(6, 1, feed.frame(6), drawnRecord);

    expect(await feed.shownAfterTheDelay()).toEqual(["frame 6"]);
  });

  it("drops the frames it holds when a load starts the record", async () => {
    const feed = await held();
    await feed.arrive(4, 1, feed.frame(4), { ...unbuilt, captureEpoch: 2 });

    expect(await feed.shownAfterTheDelay()).not.toContain("frame 0");
  });

  it("takes the record as it comes once it is past everything held", async () => {
    const feed = await held();
    await feed.shownAfterTheDelay();
    await feed.arrive(200, 1, feed.frame(200), { fromRecord: true, undrawnReason: "nearTerrain" });

    for (let i = 0; i < 12; i += 1) await feed.pass(0.5);
    expect(feed.drawn()).toContain("frame 200");
  });
});

/*
 * A part camera on the present whose part is destroyed, in the order Kerbcast
 * sends it: black frames of the present for a quarter of a second, saying the
 * part is gone or that nothing has been ordered yet; nothing while the record's
 * layers are built; then the record, black while its ground is built.
 */
describe.each(["partAbsent", "withheld"])(
  "a camera that is kept while on the present, sending %s before the record",
  (reason) => {
    /* The record's instant, 3 seconds before the present frames still held. */
    const record = { utShift: -3, fromRecord: true } as const;

    async function crashed() {
      const feed = await delayedFeedRig();
      feed.mount();
      const history = renderHook(() => useHistoryFrame(42));
      for (let n = 0; n < 3; n += 1) await feed.arrive(n, 0, feed.frame(n));
      for (let n = 3; n < 9; n += 1) await feed.arrive(n, 0, feed.frame(n), { undrawnReason: reason });
      return { ...feed, history: history.result };
    }

    async function groundBeingBuilt() {
      const feed = await crashed();
      for (let n = 15; n < 50; n += 1) {
        await feed.arrive(n, 1, feed.frame(n), { ...record, undrawnReason: "nearTerrain" });
      }
      return feed;
    }

    it("plays the frames it holds while the record has no picture", async () => {
      const feed = await groundBeingBuilt();

      expect((await feed.shownAfterTheDelay()).slice(0, 3)).toEqual(["frame 0", "frame 1", "frame 2"]);
    });

    it("changes to the record at its first frame with a picture, showing none of the black ones", async () => {
      const feed = await groundBeingBuilt();
      await feed.arrive(50, 1, feed.frame(50), record);

      expect(await feed.shownAfterTheDelay()).toEqual(["frame 50"]);
    });

    it("says nothing of the black frames before the delay reaches them", async () => {
      const feed = await crashed();

      expect(feed.history.current.undrawn).toBeNull();
    });
  },
);

describe("a kept camera whose record never comes", () => {
  it("plays the frames it holds, then says the part has ended", async () => {
    const feed = await delayedFeedRig();
    feed.mount();
    const history = renderHook(() => useHistoryFrame(42));
    for (let n = 0; n < 3; n += 1) await feed.arrive(n, 0, feed.frame(n));
    for (let n = 3; n < 9; n += 1) await feed.arrive(n, 0, feed.frame(n), { undrawnReason: "partAbsent" });
    expect(history.result.current.undrawn).toBeNull();

    expect((await feed.shownAfterTheDelay()).slice(0, 3)).toEqual(["frame 0", "frame 1", "frame 2"]);
    expect(history.result.current.undrawn).toBe("part-ended");
  });

  it("says the part has ended at once with no signal delay", async () => {
    const feed = await delayedFeedRig({ delaySeconds: 0 });
    feed.mount();
    const history = renderHook(() => useHistoryFrame(42));
    await feed.arrive(0, 0, feed.frame(0));
    await feed.arrive(1, 0, feed.frame(1), { undrawnReason: "partAbsent" });
    await feed.pass(0.1);

    expect(history.result.current.undrawn).toBe("part-ended");
  });
});
