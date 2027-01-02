/**
 * What a delayed camera holds when the game changes scene or loads a save.
 * Kerbcast moves to a new capture epoch for both, and attaches the camera again.
 */
import { CameraKind, type CameraState } from "@ksp-gonogo/kerbcast";
import { clearUplinkHandles } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { delayedFeedRig } from "./test/delayedFeedRig.js";

afterEach(() => {
  clearUplinkHandles();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NETWORK = {
  kind: CameraKind.Command,
  cameraName: "Relay watch",
  vesselName: "Relay watch",
  attach: 1,
  commandCentre: { stationId: "ground:KSC", targets: [], network: { state: "ok", vantages: [] } },
} as unknown as Partial<CameraState> as never;

/* Three frames a second apart still held, then the new epoch: its clock, attach and frames, `shift` seconds off. */
async function newEpoch(shift: number) {
  const feed = await delayedFeedRig({ delaySeconds: 6, camera: NETWORK });
  feed.mount();
  for (const s of [0, 1, 2]) {
    await feed.arrive(s * 25, 0, { ...feed.frame(s * 25), label: `before ${s}` }, { captureEpoch: 1 });
    await feed.pass(1);
  }
  expect(feed.drawn()).toEqual([]);
  await feed.captureClock(103 + shift, 2);
  await feed.change({ attach: 2 });
  for (const s of [3, 4]) {
    await feed.arrive(s * 25, 0, { ...feed.frame(s * 25), label: `after ${s}` }, { captureEpoch: 2, utShift: shift });
  }
  return feed;
}

describe("a delayed camera across a change of scene", () => {
  it("still shows the frames it held when the game's time goes on", async () => {
    const feed = await newEpoch(0);
    const drawn = await feed.shownAfterTheDelay();
    expect(drawn[0]).toBe("before 0");
    expect(drawn).toContain("after 3");
  });

  it.each([1.6, 30])("shows none of them when a load takes the game %s seconds back", async (back) => {
    const feed = await newEpoch(-back);
    const drawn = await feed.shownAfterTheDelay();
    expect(drawn).toContain("after 3");
    expect(drawn.filter((l) => l.startsWith("before"))).toEqual([]);
  });
});
