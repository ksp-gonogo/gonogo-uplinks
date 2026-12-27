/**
 * A Camera Feed pinned to a camera on a craft that crashes, with the operator
 * switching to another craft before the signal delay has shown the crash. The
 * footage on its way from the wreck keeps arriving for one delay, so the tile
 * may not read as a lost link before it has run out.
 */
import { CameraLifecycle, type CameraState } from "@ksp-gonogo/kerbcast";
import { MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import { CatalogContact, registerUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearActionHandlers,
  clearUplinkHandles,
  setupStreamFixture,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { renderWidget, visibleText } from "@ksp-gonogo/ui-kit/testing";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "./CameraFeed/index.js";
import { CameraEndKeeper } from "./CameraEndKeeper.js";
import { noteHistoryFrame, noteStampedHistory } from "./CameraFeed/historyFrame.js";
import { noteFrameReceived, resetUnheardCameras } from "./CameraFeed/unheardCameras.js";
import { KerbcastDataSource } from "./KerbcastDataSource.js";

const START = 5000;
/** Seconds of game time each step of the test moves. */
const STEP = 5;
/** Seconds after the crash that the operator switches craft. */
const SWITCH_AFTER = 30;

const cleanups: Array<() => void> = [];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  resetUnheardCameras();
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  clearUplinkHandles();
  clearActionHandlers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** What the tracking station's catalogue says of the craft: its contact, nothing of this craft, or nothing at all yet. */
type Catalogue = "lists" | "omits" | "unheard";

/** How Kerbcast ends the camera: gone from its list, or kept and flagged as past its part. */
type Ending = "removed" | "kept";

async function rig(delaySeconds: number, ending: Ending, catalogue: Catalogue = "lists") {
  const sidecar = new MockSidecar();
  sidecar.addCamera({ flightId: 42, cameraName: "Starboard Cam", vesselName: "plume" });
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  registerUplinkHandle("kerbcast", ds);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => MockSidecar.makeOfferResponse([42]));
  const stream = setupStreamFixture({ delaySeconds });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <stream.Provider>
      <CameraEndKeeper gate={ds.cameraEnds} />
      {children}
    </stream.Provider>
  );
  cleanups.push(() => ds.disconnect());
  await act(async () => {
    await ds.connect();
  });
  await act(async () => {
    sidecar.open();
    sidecar.setConnectionState("connected");
  });
  stream.wall.advanceBy(START);
  const widget = renderWidget("camera-feed", {
    instanceId: "wreck",
    config: { flightId: 42, showDebugInfo: false },
    wrapper: Wrapper,
  });
  cleanups.push(() => noteHistoryFrame(42, null));
  cleanups.push(widget.unmount);
  const container = widget.container as HTMLElement;

  let ut = START;
  let delay = delaySeconds;
  let crashUt: number | null = null;
  let switched = false;
  /* The newest capture time of the wreck's own Topic that has been delivered. */
  let lensSent = 0;
  let endStamped = false;
  /* The last game time heard from the craft before its signal was lost for good. */
  let lostUt = Number.POSITIVE_INFINITY;
  /* How long the catalogue reads the craft silent after its crash before it reads it gone. */
  let silentBeforeGone = 0;

  const step = async (): Promise<string> => {
    ut += STEP;
    const at = { validAt: ut - delay, deliveredAt: ut };
    const crashShown = crashUt !== null && at.validAt >= crashUt;
    /* Nothing sampled after the loss arrives, until the screen is reading the other craft. */
    const unheard = at.validAt > lostUt;
    await act(async () => {
      stream.wall.advanceBy(STEP);
      stream.emit(
        "kerbcast.flownCraft",
        {
          vesselId: switched ? "vessel:b" : "vessel:a",
          cameraIds: crashUt === null ? [42] : [],
        },
        at,
      );
      if (switched || !unheard) {
        stream.emit(
          "kerbcast.cameras",
          switched || crashShown ? [] : [{ cameraId: 42, vesselId: "vessel:a" }],
          at,
        );
        stream.emit("comms.delay", { oneWaySeconds: delay }, at);
      }
      stream.emit("comms.link", { connected: switched || !unheard }, at);
      const silent =
        unheard || (crashUt !== null && crashShown && at.validAt < crashUt + silentBeforeGone);
      const contact = silent
        ? CatalogContact.Silent
        : crashShown
          ? CatalogContact.Gone
          : CatalogContact.InContact;
      if (catalogue !== "unheard") {
        stream.emit(
          "trackingStation.catalog",
          { entries: catalogue === "lists" ? [{ vesselId: "a", contact }] : [] },
          at,
        );
      }
      /* The wreck samples nothing from the crash on; what it sampled before is still on its way. */
      const lensAt = Math.min(at.validAt, (crashUt ?? Number.POSITIVE_INFINITY) - 1, lostUt);
      if (lensAt > lensSent) {
        lensSent = lensAt;
        stream.emit("kerbcast.lens.42", { cameraId: 42 }, { validAt: lensAt, deliveredAt: ut });
      }
      /* The record's own stamp that the part has ended, which travels beside the video. The record stays as far behind as it was at the crash, whatever the delay does afterwards. */
      if (ending === "kept" && !endStamped && crashUt !== null && ut - delaySeconds >= crashUt) {
        endStamped = true;
        noteStampedHistory(42, { fromRecord: true, undrawn: "part-ended", heldSeconds: null }, crashUt);
      }
      stream.store.beginFrame();
      await vi.advanceTimersByTimeAsync(1100);
    });
    /* jsdom decodes no video, so the SDK's own stall flag is set by hand: it is what the tile's words are chosen under. */
    const signal = container.querySelector("[data-kc-signal]");
    if (signal) {
      await act(async () => {
        signal.setAttribute("data-kc-signal", "stalled");
        await vi.advanceTimersByTimeAsync(2500);
      });
    }
    return visibleText(container);
  };

  return {
    async play(seconds: number): Promise<Array<{ ut: number; text: string }>> {
      const seen: Array<{ ut: number; text: string }> = [];
      for (let t = 0; t < seconds; t += STEP) {
        const text = await step();
        seen.push({ ut, text });
      }
      return seen;
    },
    async crash(): Promise<number> {
      crashUt = ut;
      act(() => noteFrameReceived(42));
      await act(async () => {
        sidecar.updateCamera(42, { partDestroyed: true, partEndUt: ut } as Partial<CameraState>);
        if (ending === "removed") sidecar.destroyCamera(42);
      });
      return ut;
    },
    /** The craft passes behind a moon: nothing it samples from now on is heard. */
    loseSignal(): number {
      lostUt = ut;
      return ut;
    },
    /** The catalogue reads the craft silent for `seconds` after its crash before it reads it gone. */
    readSilentBeforeGone(seconds: number) {
      silentBeforeGone = seconds;
    },
    /** The camera as the picker and its folded list of destroyed cameras read it. */
    listed: () => ds.getClient()?.cameras.find((c) => c.flightId === 42),
    switchCraft() {
      switched = true;
    },
    /** The light speed is raised in the settings, so what was on its way arrives at once. */
    cutDelay() {
      delay = 0;
    },
  };
}

/** A crash seen for `delay` seconds later, with the switch of craft in between. */
async function crashThenSwitch(delay: number, ending: Ending) {
  const r = await rig(delay, ending);
  await r.play(delay + 60);
  const crashUt = await r.crash();
  await r.play(SWITCH_AFTER);
  r.switchCraft();
  return { r, crashUt };
}

describe.each([
  [60, "removed"],
  [149, "removed"],
  [60, "kept"],
  [149, "kept"],
] as const)("a crashed craft left behind, %i s of signal delay, its camera %s", (delay, ending) => {
  it("never reads as a lost link before its footage has run out, then reads LOST", async () => {
    const { r, crashUt } = await crashThenSwitch(delay, ending);

    const seen = await r.play(delay - SWITCH_AFTER + 60);

    const early = seen.filter((s) => s.ut < crashUt + delay);
    expect(early.filter((s) => /NO LINK|LOST/.test(s.text))).toEqual([]);
    expect(seen.filter((s) => /NO LINK/.test(s.text))).toEqual([]);
    expect(seen.at(-1)?.text).toMatch(/LOST/);
  }, 60_000);

  it("reads LOST, not a lost link, when the delay is cut to nothing after the switch", async () => {
    const { r } = await crashThenSwitch(delay, ending);
    await r.play(10);
    r.cutDelay();

    /* The record stays as far behind as it was, so it takes the rest of the original delay to run out. */
    const seen = await r.play(delay - SWITCH_AFTER - 10 + 60);

    expect(seen.filter((s) => /NO LINK/.test(s.text))).toEqual([]);
    expect(seen.at(-1)?.text).toMatch(/LOST/);
  }, 60_000);
});

describe.each([
  [60, "removed"],
  [149, "removed"],
  [60, "kept"],
  [149, "kept"],
] as const)("a craft destroyed out of contact, %i s of signal delay, its camera %s", (delay, ending) => {
  it.each([
    ["long after its signal was lost", delay + 30],
    ["ten seconds after its signal was lost, both still on their way", 10],
  ])("stays NO LINK, destroyed %s", async (_name, afterLoss) => {
    const r = await rig(delay, ending);
    await r.play(delay + 60);
    const lostUt = r.loseSignal();
    const before = await r.play(afterLoss);
    await r.crash();
    const between = await r.play(SWITCH_AFTER);
    r.switchCraft();
    const after = await r.play(delay + 90);

    const seen = [...before, ...between, ...after];
    expect(seen.filter((s) => /LOST/.test(s.text))).toEqual([]);
    /* A Topic reads silent only once more than five seconds have passed without a sample. */
    const dark = seen.filter((s) => s.ut > lostUt + delay + 2 * STEP);
    expect(dark.filter((s) => !/NO LINK/.test(s.text))).toEqual([]);
    const early = seen.filter((s) => s.ut < lostUt + delay);
    expect(early.filter((s) => /NO LINK/.test(s.text))).toEqual([]);
    expect(r.listed()).toBeDefined();
    expect(r.listed()?.lifecycle).not.toBe(CameraLifecycle.Destroyed);
  }, 60_000);
});

describe.each([
  [0, "removed"],
  [60, "removed"],
  [149, "removed"],
  [0, "kept"],
  [60, "kept"],
  [149, "kept"],
] as const)("the craft being flown, %i s of signal delay, its camera %s", (delay, ending) => {
  it("stays NO LINK when destroyed out of contact", async () => {
    const r = await rig(delay, ending);
    await r.play(delay + 60);
    const lostUt = r.loseSignal();
    const before = await r.play(delay + 30);
    await r.crash();
    const after = await r.play(2 * delay + 90);

    const seen = [...before, ...after];
    expect(seen.filter((s) => /LOST/.test(s.text))).toEqual([]);
    const dark = seen.filter((s) => s.ut > lostUt + delay + 2 * STEP);
    expect(dark.filter((s) => !/NO LINK/.test(s.text))).toEqual([]);
    expect(r.listed()?.lifecycle).not.toBe(CameraLifecycle.Destroyed);
  }, 60_000);

  it.each([
    ["the catalogue says it is gone", "lists", 0],
    ["the catalogue says it is silent for a moment before gone", "lists", STEP],
    ["the catalogue does not list it", "omits", 0],
    ["no catalogue has arrived", "unheard", 0],
  ] as const)("plays its footage out and then reads LOST when %s", async (_name, catalogue, silentFor) => {
    const r = await rig(delay, ending, catalogue);
    r.readSilentBeforeGone(silentFor);
    await r.play(delay + 60);
    const crashUt = await r.crash();
    const seen = await r.play(delay + 60);

    expect(seen.filter((s) => /NO LINK/.test(s.text))).toEqual([]);
    expect(seen.filter((s) => s.ut < crashUt + delay && /LOST/.test(s.text))).toEqual([]);
    /* The end is shown a short margin after the instant it happened, and the test moves in steps. */
    const settled = seen.filter((s) => s.ut >= crashUt + delay + silentFor + 2 * STEP);
    expect(settled.filter((s) => !/LOST/.test(s.text))).toEqual([]);
  }, 60_000);
});

describe.each([
  [60, "removed"],
  [149, "removed"],
  [60, "kept"],
  [149, "kept"],
] as const)("a crashed craft left behind and read silent for a moment, %i s of signal delay, its camera %s", (delay, ending) => {
  it("never reads as a lost link, then reads LOST", async () => {
    const r = await rig(delay, ending);
    r.readSilentBeforeGone(STEP);
    await r.play(delay + 60);
    await r.crash();
    await r.play(SWITCH_AFTER);
    r.switchCraft();
    const seen = await r.play(delay - SWITCH_AFTER + 60);

    expect(seen.filter((s) => /NO LINK/.test(s.text))).toEqual([]);
    expect(seen.at(-1)?.text).toMatch(/LOST/);
  }, 60_000);
});
