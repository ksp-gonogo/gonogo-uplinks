/**
 * The craft being flown crashes with a Camera Feed on it, sent as the game
 * sends it: from the crash on nothing more of the craft arrives, its link
 * included, no craft is flown, and Kerbcast goes on drawing the camera from its
 * record, whose frames past the crash are empty.
 */
import type { CameraState } from "@ksp-gonogo/kerbcast";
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
import { noteHistoryFrame } from "./CameraFeed/historyFrame.js";
import { resetUnheardCameras } from "./CameraFeed/unheardCameras.js";
import { KerbcastDataSource } from "./KerbcastDataSource.js";

const START = 5000;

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

/** What the screen shows at one second of the game. */
interface Shown {
  ut: number;
  text: string;
  isStatic: boolean;
  isBlack: boolean;
}

/** How the rig's crash is told, beside the silence that follows it. */
interface Crash {
  /** The one-way delay, in seconds. */
  delay: number;
  /** What the tracking station's catalogue says of the craft once the crash has reached it. */
  contact: CatalogContact | "unlisted";
  /** Whether Kerbcast flags the camera's part destroyed. */
  flagged: boolean;
  /** Which craft the game flies after the crash: none, a piece of the wreck, or the crashed craft still. */
  flown: "none" | "debris" | "same";
  /** Whether the craft's camera list says it is empty once the crash has arrived, or says nothing more. */
  list: "empties" | "freezes";
  /** Whether the screen's signal delay is unknown from the crash on, as with a new craft that is never heard. */
  delayUnknown: boolean;
  /** The last instant Kerbcast may draw, when the antenna went before the camera: every later frame is that one again, drawn from the record. */
  heldAt?: number;
  /** The game second the rig starts at. Default 5000. */
  start?: number;
  /** Whether the screen is never given a reading of the craft's link. */
  noLink?: true;
  /** Whether the plugin is one that sends no `kerbcast.recordEnds`. */
  noRecordEnds?: true;
  /** Seconds of the run, counted from its first, through which Kerbcast repeats one drawn picture from the record. */
  repeats?: { from: number; seconds: number };
}

async function rig({ delay, contact, flagged, flown, list, delayUnknown, heldAt, start = START, noLink, noRecordEnds, repeats }: Crash) {
  const sidecar = new MockSidecar();
  sidecar.addCamera({ flightId: 42, cameraName: "Aerocam", vesselName: "Rocket" });
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  registerUplinkHandle("kerbcast", ds);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => MockSidecar.makeOfferResponse([42]));
  const clock = { delaySeconds: delay };
  const stream = setupStreamFixture(clock);
  cleanups.push(() => ds.disconnect());
  await act(async () => {
    await ds.connect();
  });
  await act(async () => {
    sidecar.open();
    sidecar.setConnectionState("connected");
  });
  stream.subscribe("time.warp");
  stream.subscribe("system.uplinks");
  stream.wall.advanceBy(start);
  const widget = renderWidget("camera-feed", {
    instanceId: "crashed",
    config: { flightId: 42, showDebugInfo: false },
    wrapper: ({ children }: { children: ReactNode }) => (
      <stream.Provider>
        <CameraEndKeeper gate={ds.cameraEnds} />
        {children}
      </stream.Provider>
    ),
  });
  /* The flown craft is read with no signal delay, as the plugin declares it. */
  act(() => {
    stream.emit(
      "system.uplinks",
      { delayRoles: { trueNow: ["time.warp", "system.uplinks", "kerbcast.flownCraft", "kerbcast.recordEnds"], heldAtHome: [], trueNowPrefixes: [] } },
      { validAt: start, deliveredAt: start },
    );
  });
  cleanups.push(() => noteHistoryFrame(42, null));
  cleanups.push(widget.unmount);
  const container = widget.container as HTMLElement;

  let ut = start;
  let crashUt = Number.POSITIVE_INFINITY;

  const second = async (): Promise<Shown> => {
    ut += 1;
    const at = { validAt: ut - delay, deliveredAt: ut };
    const now = { validAt: ut, deliveredAt: ut };
    const crashed = ut > crashUt;
    const heard = at.validAt <= crashUt;
    if (crashed && delayUnknown) clock.delaySeconds = Number.POSITIVE_INFINITY;
    await act(async () => {
      stream.wall.advanceBy(1);
      stream.emit("time.warp", { paused: false }, now);
      stream.emit(
        "kerbcast.flownCraft",
        crashed && flown !== "same"
          ? { vesselId: flown === "debris" ? "vessel:b" : null, cameraIds: [] }
          : { vesselId: "vessel:a", cameraIds: [42], delaySeconds: delay },
        now,
      );
      if (heard || list === "empties") {
        stream.emit("kerbcast.cameras", heard ? [{ cameraId: 42, vesselId: "vessel:a" }] : [], at);
      }
      if (heard) {
        stream.emit("comms.delay", { oneWaySeconds: delay }, at);
        if (!noLink) stream.emit("comms.link", { connected: true }, at);
        stream.emit("kerbcast.lens.42", { cameraId: 42, vesselId: "vessel:a" }, at);
      }
      /* The plugin lists an end two seconds after the news that nothing follows it has arrived. */
      if (!noRecordEnds) {
        stream.emit(
          "kerbcast.recordEnds",
          heldAt !== undefined && at.validAt >= heldAt + 2 ? [{ flightId: 42, endUt: heldAt }] : [],
          now,
        );
      }
      const says = heard ? CatalogContact.InContact : contact;
      stream.emit(
        "trackingStation.catalog",
        { entries: says === "unlisted" ? [] : [{ vesselId: "a", contact: says }] },
        at,
      );
      /* Before the crash the camera streams the present and this screen holds it back; after it Kerbcast draws the instant the delay has reached. */
      const second = ut - start;
      const repeating = repeats !== undefined && second >= repeats.from && second < repeats.from + repeats.seconds;
      const recorded = crashed || (repeats !== undefined && second >= repeats.from);
      const drawn = repeating ? start + repeats.from - delay : at.validAt;
      sidecar.fireFrameStamp({
        flightId: 42,
        rtpTimestamp: (ut * 90_000) % 2 ** 32,
        captureUt: heldAt !== undefined && crashed ? Math.min(at.validAt, heldAt) : recorded ? drawn : ut,
        captureEpoch: 1,
        ...(recorded ? { fromRecord: true, restartCounter: 1 } : {}),
        ...(crashed && !heard && heldAt === undefined ? { undrawnReason: "partAbsent" } : {}),
      } as Parameters<MockSidecar["fireFrameStamp"]>[0]);
      stream.store.beginFrame();
      await vi.advanceTimersByTimeAsync(1000);
    });
    /* jsdom decodes no video, so Kerbcast's own word on the picture is set by hand: playing until the empty frames, stopped from there. */
    await act(async () => {
      container
        .querySelector("[data-kc-signal]")
        ?.setAttribute("data-kc-signal", crashed && !heard && heldAt === undefined ? "stalled" : "live");
      await vi.advanceTimersByTimeAsync(0);
    });
    return {
      ut,
      text: visibleText(container),
      isStatic: container.querySelector("[data-kc-lost-signal]") !== null,
      isBlack: container.querySelector("[data-kc-undrawn]") !== null,
    };
  };

  return {
    async play(seconds: number): Promise<Shown[]> {
      const seen: Shown[] = [];
      for (let i = 0; i < seconds; i += 1) seen.push(await second());
      return seen;
    },
    async crash(at?: number): Promise<number> {
      crashUt = at ?? ut;
      if (flagged) {
        await act(async () => {
          sidecar.updateCamera(42, { partDestroyed: true, partEndUt: ut } as Partial<CameraState>);
        });
      }
      return ut;
    },
  };
}

const CASES: Crash[] = [4, 60].flatMap((delay) =>
  ([CatalogContact.Gone, CatalogContact.InContact, CatalogContact.Silent, CatalogContact.Lost, "unlisted"] as const).flatMap(
    (contact) =>
      [true, false].flatMap((flagged) =>
        (["none", "debris", "same"] as const).flatMap((flown) => [
          { delay, contact, flagged, flown, list: "empties" as const, delayUnknown: false },
          { delay, contact, flagged, flown, list: "freezes" as const, delayUnknown: true },
        ]),
      ),
  ),
);

describe("the craft being flown crashes, and nothing more of it is heard", () => {
  it.each(CASES)(
    "says nothing for the delay, then shows static and never bare black: %o",
    async (how) => {
      const r = await rig(how);
      await r.play(how.delay + 10);
      const crashUt = await r.crash();
      const seen = await r.play(how.delay + 40);

      const early = seen.filter((s) => s.ut < crashUt + how.delay);
      expect(early.filter((s) => s.isBlack || /LOST|NO LINK|NO SIGNAL|STALLED/.test(s.text))).toEqual([]);
      /* With a piece of the wreck flown, the camera follows its own Topic, which counts as silent only after five seconds. */
      const settles = how.flown === "debris" ? 8 : 2;
      const after = seen.filter((s) => s.ut >= crashUt + how.delay + settles);
      expect(after.filter((s) => !s.isStatic || s.isBlack)).toEqual([]);
      expect(after.filter((s) => !/LOST|NO LINK|NO SIGNAL/.test(s.text) || /STALLED|STALE|NOT FITTED/.test(s.text))).toEqual([]);
    },
    60_000,
  );
});

/* The recording's numbers: a 55 s delay, nothing drawn past 1177708.74, and no craft flown from there. */
describe("the antenna goes some frames before the camera", () => {
  const EDGE = 1177708.74;
  const held = { delay: 55, start: 1177640, heldAt: EDGE, contact: CatalogContact.InContact, flagged: false, list: "freezes" as const };

  it.each([
    { flown: "none" as const, delayUnknown: true },
    { flown: "none" as const, delayUnknown: true, noLink: true as const },
    { flown: "none" as const, delayUnknown: false, noLink: true as const },
    { flown: "debris" as const, delayUnknown: true },
  ])(
    "shows the held picture as out of contact once the clock has passed it: %o",
    async (how) => {
      const r = await rig({ ...held, ...how });
      await r.play(64);
      await r.crash(EDGE);
      const seen = await r.play(held.delay + 40);

      const early = seen.filter((s) => s.ut < EDGE + held.delay);
      expect(early.filter((s) => /NO LINK|NO SIGNAL|LOST/.test(s.text))).toEqual([]);
      expect(seen.length).toBe(held.delay + 40);
      const after = seen.filter((s) => s.ut >= EDGE + held.delay + 4);
      expect(after.length).toBeGreaterThan(30);
      expect(after.filter((s) => !s.isStatic || !/SIGNAL: NO LINK/.test(s.text))).toEqual([]);
      expect(after.filter((s) => /ONE-WAY|STALLED|STALE|PICTURE HELD/.test(s.text))).toEqual([]);
    },
    60_000,
  );

  it("says nothing of the link when the plugin sends no record ends", async () => {
    const r = await rig({ ...held, flown: "none", delayUnknown: false, noLink: true, noRecordEnds: true });
    await r.play(64);
    await r.crash(EDGE);
    const seen = await r.play(held.delay + 40);

    expect(seen.filter((s) => /NO LINK/.test(s.text))).toEqual([]);
  }, 60_000);
});

describe("a picture repeats itself in full contact", () => {
  it("never reads as a lost link", async () => {
    const r = await rig({
      delay: 4,
      contact: CatalogContact.InContact,
      flagged: false,
      flown: "same",
      list: "freezes",
      delayUnknown: false,
      repeats: { from: 12, seconds: 5 },
    });
    const seen = await r.play(40);

    expect(seen.filter((s) => /NO LINK|LOST/.test(s.text))).toEqual([]);
  }, 60_000);
});
