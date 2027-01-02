/**
 * A camera network renamed while its picture is delayed. Kerbcast rebuilds its
 * camera for the new name and may bring it back on another member. Runs the
 * real delayed stream hook, `KerbcastDataSource`, delay pipeline and clocks;
 * only the WebRTC transport and the browser's track I/O are faked.
 */

import { CameraKind, type CameraState } from "@ksp-gonogo/kerbcast";
import { clearUplinkHandles } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { delayedFeedRig } from "./test/delayedFeedRig.js";

afterEach(() => {
  clearUplinkHandles();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const A = "vessel:1";
const B = "vessel:2";
/** The last second A is on air; the network is renamed after it. */
const RENAMED = 7;
const SECONDS = 22;

const network = (vesselName: string, attach: number, siteKey: string) =>
  ({
    kind: CameraKind.Command,
    cameraName: "Relay",
    vesselName,
    attach,
    commandCentre: { stationId: `ground:${siteKey}`, targets: [], network: { state: "ok", vantages: [] } },
  }) as unknown as CameraState;

/** One frame a second, from A and then from `after`, with what was drawn and how long after it was taken. */
async function renamed(delays: Record<string, number>, after: string, next: CameraState) {
  const feed = await delayedFeedRig({ camera: network("Relay watch", 1, A), siteDelays: delays });
  feed.mount();
  const lag = new Map<number, number>();
  const order: number[] = [];
  for (let s = 0; s < SECONDS; s += 1) {
    if (s === RENAMED + 1) await feed.change(next);
    await feed.arrive(s * 25, 0, { ...feed.frame(s * 25), label: `${s}` }, { siteKey: s <= RENAMED ? A : after });
    await feed.pass(1);
    for (const label of feed.drawn().slice(order.length)) {
      order.push(Number(label));
      lag.set(Number(label), feed.ut() - (100 + Number(label)));
    }
  }
  return { order, lag };
}

/*
 * A frame is drawn at the first of the one-second steps at which it is due. A
 * step takes a few real milliseconds here and the pacer draws at the screen's
 * own rate, so not every frame is drawn.
 */
const STEP = 1;

describe("a network renamed while its picture is delayed", () => {
  it.each([
    ["a nearer", 9, 3],
    ["a farther", 3, 9],
  ])("plays each member's frames at that member's own delay when it comes back on %s one", async (_, a, b) => {
    const { order, lag } = await renamed({ [A]: a, [B]: b }, B, network("Relay eye", 2, B));

    expect(order).toEqual([...new Set(order)].sort((x, y) => x - y));
    const ofA = order.filter((s) => s <= RENAMED);
    for (const s of ofA) {
      expect(lag.get(s), `frame ${s} of A`).toBeGreaterThanOrEqual(a);
      expect(lag.get(s), `frame ${s} of A`).toBeLessThanOrEqual(a + STEP);
    }
    /* What A had sent before the rename, and was still on its way then. */
    expect(ofA.some((s) => s + a > RENAMED + 1)).toBe(true);
    const ofB = order.filter((s) => s > RENAMED);
    expect(ofB.length).toBeGreaterThan(0);
    for (const s of ofB) expect(lag.get(s), `frame ${s} of B`).toBeGreaterThanOrEqual(b);
  });

  it("shows what it held when the network is attached again under the name it had, as after a change of scene", async () => {
    const { order } = await renamed({ [A]: 9 }, A, network("Relay watch", 2, A));
    expect(order.filter((s) => s <= RENAMED).length).toBeGreaterThan(0);
    expect(order.some((s) => s > RENAMED)).toBe(true);
  });
});
