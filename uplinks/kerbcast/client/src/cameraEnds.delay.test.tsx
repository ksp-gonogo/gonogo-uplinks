/**
 * A camera's end under signal delay, at each seam it could show early: the
 * camera list Kerbcast's client holds, the camera handle's source, the Camera
 * Feed's own labels, and the events this Uplink dates. The real data source,
 * Kerbcast client and widget run against the mock sidecar, over a telemetry
 * stream whose clock the test moves, with a one-way delay of twenty
 * light-minutes. A camera ends at game time T, and nothing on screen may
 * change before T plus the delay.
 */

import { CameraKind, CameraLifecycle, type CameraState, KerbcastClient } from "@ksp-gonogo/kerbcast";
import { isCameraDestroyed } from "@ksp-gonogo/kerbcast-react";
import { type MockCameraInit, MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import {
  CatalogContact,
  getComponent,
  logger,
  getUplinkHandle, registerUplinkHandle,
  SettingsProvider,
  SettingsService,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearActionHandlers,
  clearUplinkHandles,
  render,
  type StreamFixture,
  setupStreamFixture,
  within,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { ModalProvider } from "@ksp-gonogo/ui-kit";
import { renderWidget, visibleText } from "@ksp-gonogo/ui-kit/testing";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Registers the camera-feed widget `renderWidget` looks up.
import "./CameraFeed/index.js";
import { NEAR_TERRAIN_LASTING_MAY_BE } from "./CameraFeed/CameraFeed.js";
import { HELD_FRAME_SAMPLE_MS } from "./CameraFeed/HeldFrame.js";
import { noteHistoryFrame } from "./CameraFeed/historyFrame.js";
import { HISTORY_MARK_TEXT } from "./CameraFeed/HistoryMark.js";
import { resetUnheardCameras } from "./CameraFeed/unheardCameras.js";
import { CameraEndKeeper, END_CHECK_MS } from "./CameraEndKeeper.js";
import { END_REVEAL_MARGIN_SECONDS } from "./cameraEndDue.js";
import { STALLED_AFTER_MS } from "./CameraFeed/useFeedSignal.js";
import { KerbcastAvatarAugment } from "./CrewAvatarGate/index.js";
import { KerbcastDataSource } from "./KerbcastDataSource.js";

/** Twenty light-minutes. */
const DELAY = 1200;
/** The game time the stream starts at. */
const START = 5000;

const CAMERA: MockCameraInit = {
  flightId: 42,
  cameraName: "Starboard Cam",
  vesselName: "Kerbal X",
};
const OTHER: MockCameraInit = {
  flightId: 43,
  cameraName: "Port Cam",
  vesselName: "Kerbal X",
};

interface Rig {
  ds: KerbcastDataSource;
  sidecar: MockSidecar;
  stream: StreamFixture;
  Wrapper: (props: { children: ReactNode }) => JSX.Element;
  /** Moves the game on by `seconds` and lets the keeper look. */
  advance(seconds: number): Promise<void>;
  /**
   * The craft being flown is destroyed now: Kerbcast flags camera 42's part
   * destroyed and keeps the camera, and the craft's camera list is empty from
   * this instant. From here the list is sent as the game sends it, each sample
   * held for the signal delay first.
   */
  crash(): Promise<void>;
  cameras(): ReturnType<KerbcastDataSource["getClient"]>["cameras"];
}

const cleanups: Array<() => void> = [];

/** `listDelayed` sends the camera list as the game sends it, each sample one signal delay old. */
async function rig(delaySeconds = DELAY, listDelayed = false): Promise<Rig> {
  const sidecar = new MockSidecar();
  sidecar.addCamera(CAMERA);
  sidecar.addCamera(OTHER);
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
  registerUplinkHandle("kerbcast", ds);
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    MockSidecar.makeOfferResponse([42, 43]),
  );
  const stream = setupStreamFixture({ delaySeconds });
  let ut = START;
  let crashUt: number | null = null;
  /* The craft being flown's own camera list, which is what says camera 42 and 43 ride it. */
  const heartbeat = () => {
    const validAt = crashUt === null && !listDelayed ? ut : ut - delaySeconds;
    stream.emit(
      "kerbcast.cameras",
      crashUt !== null && validAt >= crashUt ? [] : [{ cameraId: 42 }, { cameraId: 43 }],
      { validAt, deliveredAt: ut },
    );
    if (listDelayed) {
      stream.emit("comms.delay", { oneWaySeconds: delaySeconds }, { validAt, deliveredAt: ut });
    }
  };
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <stream.Provider>
      <CameraEndKeeper gate={ds.cameraEnds} />
      {children}
    </stream.Provider>
  );
  const advance = async (seconds: number) => {
    await act(async () => {
      ut += seconds;
      stream.wall.advanceBy(seconds);
      heartbeat();
      stream.store.beginFrame();
    });
    /* A pass of its own, so the keeper checks against what the new frame rendered. */
    await act(async () => {
      await vi.advanceTimersByTimeAsync(END_CHECK_MS * 2);
    });
  };
  cleanups.push(() => ds.disconnect());
  return {
    ds,
    sidecar,
    stream,
    Wrapper,
    advance,
    async crash() {
      crashUt = ut;
      await act(async () =>
        sidecar.updateCamera(42, { partDestroyed: true, partEndUt: ut } as Partial<CameraState>),
      );
      await advance(0);
    },
    cameras: () => ds.getClient().cameras,
    async connect() {
      await act(async () => {
        await ds.connect();
      });
      await act(async () => {
        sidecar.open();
        sidecar.setConnectionState("connected");
      });
      stream.subscribe("kerbcast.cameras");
      stream.wall.advanceBy(START);
      await advance(0);
    },
  } as Rig & { connect(): Promise<void> };
}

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

/** A rig with the keeper mounted and the sidecar connected. */
async function mounted(delaySeconds = DELAY) {
  const r = (await rig(delaySeconds)) as Rig & { connect(): Promise<void> };
  const tree = render(<r.Wrapper>{null}</r.Wrapper>);
  cleanups.push(tree.unmount);
  await r.connect();
  return r;
}

const camera42 = (r: Rig) => r.cameras().find((c) => c.flightId === 42);

describe("a camera's end under signal delay", () => {
  it("keeps a destroyed camera listed as live until the delay has passed its destruction", async () => {
    const r = await mounted();
    const handle = r.ds.getClient().camera(42);
    const sources: Array<MediaStream | null> = [];
    handle.on("stream", (s) => sources.push(s));

    /* Destroyed at T. */
    await act(async () => r.sidecar.destroyCamera(42));
    await r.advance(0);
    expect(camera42(r)?.lifecycle).not.toBe(CameraLifecycle.Destroyed);
    expect(handle.state?.lifecycle).not.toBe(CameraLifecycle.Destroyed);

    await r.advance(DELAY / 2);
    await r.advance(DELAY / 2 - 1);
    expect(camera42(r) && isCameraDestroyed(camera42(r)!)).toBe(false);
    /* Kerbcast's client was never told, so it never cut the camera's source. */
    expect(sources).toEqual([]);

    /* T plus the delay, and the margin the frame pacer may still hold. */
    await r.advance(1 + END_REVEAL_MARGIN_SECONDS);
    expect(camera42(r)?.lifecycle).toBe(CameraLifecycle.Destroyed);
    expect(r.ds.cameraEnds.held()).toEqual([]);
  });

  it("keeps a deleted network playing for its own delay, which is longer than the flown craft's", async () => {
    const CRAFT_DELAY = 3;
    const NETWORK_DELAY = 39;
    const r = await mounted(CRAFT_DELAY);
    const at = () => ({ validAt: START, deliveredAt: START });
    for (const topic of ["commandCentre.roster", "commandCentre.separation", "kerbcast.cameraSites"]) {
      r.stream.subscribe(topic);
    }
    await act(async () => {
      r.sidecar.setCameras([CAMERA, OTHER, {
        flightId: 0xffff0001,
        kind: CameraKind.Command,
        cameraName: "Relay",
        vesselName: "Relay eye",
        commandCentre: { stationId: "ground:vessel:1", targets: [], network: { state: "ok", vantages: [] } },
      } as unknown as MockCameraInit]);
      r.stream.emit("commandCentre.roster", [{ id: "stub", isHome: true }], at());
      r.stream.emit("commandCentre.separation", { pairs: [] }, at());
      r.stream.emit(
        "kerbcast.cameraSites",
        [{ siteKey: "vessel:1", centre: "vessel:a", delaySeconds: value("s", NETWORK_DELAY) }],
        at(),
      );
    });
    await r.advance(1);
    const listed = () => r.cameras().some((c) => c.flightId === 0xffff0001);
    expect(listed()).toBe(true);

    await act(async () => r.sidecar.removeCamera(0xffff0001));
    await r.advance(0);
    await r.advance(CRAFT_DELAY + END_REVEAL_MARGIN_SECONDS + 1);
    expect(listed()).toBe(true);
    await r.advance(NETWORK_DELAY - CRAFT_DELAY - 2);
    expect(listed()).toBe(true);
    await r.advance(2);
    expect(listed()).toBe(false);
  });

  it("keeps a camera that left Kerbcast's list listed until the delay has passed", async () => {
    const r = await mounted();

    await act(async () => r.sidecar.removeCamera(42));
    await r.advance(DELAY - 1);
    expect(r.cameras().map((c) => c.flightId)).toEqual([42, 43]);

    await r.advance(1 + END_REVEAL_MARGIN_SECONDS);
    expect(r.cameras().map((c) => c.flightId)).toEqual([43]);
  });

  it("does not release the slot of a camera that left the list before the delay has passed", async () => {
    const r = await mounted();
    await act(async () => r.ds.subscribeCamera(42));
    const unsubscribes = () =>
      r.sidecar.commands.filter((c) => c.type === "unsubscribe").length;

    await act(async () => r.sidecar.removeCamera(42));
    await r.advance(DELAY - 1);
    expect(unsubscribes()).toBe(0);

    await r.advance(1 + END_REVEAL_MARGIN_SECONDS);
    expect(unsubscribes()).toBe(1);
  });

  it("keeps the game leaving flight from the screen until the delay has passed and every camera's end is shown", async () => {
    const r = await mounted();

    await act(async () => {
      r.sidecar.setCameras([]);
      r.sidecar.fireSceneState(false);
    });
    await r.advance(DELAY - 1);
    expect(r.ds.getClient().inFlight).not.toBe(false);
    expect(r.cameras().map((c) => c.flightId)).toEqual([42, 43]);

    await r.advance(1 + END_REVEAL_MARGIN_SECONDS);
    await r.advance(0);
    expect(r.cameras()).toEqual([]);
    expect(r.ds.getClient().inFlight).toBe(false);
  });

  it("shows an end as it arrives where no telemetry stream is mounted to delay it", async () => {
    const r = (await rig()) as Rig & { connect(): Promise<void> };
    const tree = render(<CameraEndKeeper gate={r.ds.cameraEnds} />);
    cleanups.push(tree.unmount);
    await r.connect();

    await act(async () => r.sidecar.destroyCamera(42));

    expect(camera42(r)?.lifecycle).toBe(CameraLifecycle.Destroyed);
  });

  it("reveals the signal-lost event one delay after the destruction, not two", async () => {
    const r = await mounted();
    await act(async () =>
      r.sidecar.fireSettingsState({
        throttleMainScreen: false,
        captureUt: START,
        captureEpoch: 1,
      } as Parameters<MockSidecar["fireSettingsState"]>[0]),
    );

    await act(async () => r.sidecar.destroyCamera(42));

    /* The event is dated at the destruction, whatever the gate holds. */
    const kinds = (viewUt: number) =>
      r.ds.revealedEvents(viewUt).map((e) => e.kind);
    expect(kinds(START - 1)).toEqual([]);
    expect(kinds(START + 5)).toEqual(["signal-lost"]);
  });

  describe("a kerbal's face camera", () => {
    const JEB = "Jebediah Kerman";
    const FACE: MockCameraInit = {
      flightId: 50,
      kind: CameraKind.Kerbal,
      cameraName: JEB,
      vesselName: "Kerbal X",
    };

    /** The crew face of a kerbal aboard craft A, which is flown and whose telemetry arrives `craftDelay` late, on a screen at `delaySeconds`. */
    async function face(delaySeconds = DELAY, craftDelay = delaySeconds) {
      const r = (await rig(delaySeconds)) as Rig & { connect(): Promise<void> };
      const tree = render(
        <r.Wrapper>
          <SettingsProvider service={new SettingsService()}>
            <ModalProvider>
              <KerbcastAvatarAugment crewName={JEB} crewIndex={0} />
            </ModalProvider>
          </SettingsProvider>
        </r.Wrapper>,
      );
      cleanups.push(tree.unmount);
      r.sidecar.addCamera(FACE);
      await r.connect();
      const game = () => r.stream.wall.now();
      const flies = (vesselId: string, delay: number) =>
        act(async () => {
          r.stream.emit(
            "kerbcast.flownCraft",
            { vesselId, cameraIds: [42, 43], delaySeconds: delay, loadCount: 0 },
            { validAt: game(), deliveredAt: game() },
          );
        });
      const contact = (state: CatalogContact) =>
        act(async () => {
          r.stream.emit(
            "trackingStation.catalog",
            { entries: [{ vesselId: "a", contact: state }] },
            { validAt: game(), deliveredAt: game() },
          );
        });
      await flies("vessel:a", craftDelay);
      await act(async () => {
        r.stream.emit(
          "vessel.crew",
          { count: 1, crew: [{ name: JEB }], meta: { source: "vessel:a" } },
          { validAt: game() - craftDelay, deliveredAt: game() },
        );
      });
      await contact(CatalogContact.InContact);
      await r.advance(craftDelay + 1);
      const ended = () => {
        const camera = r.cameras().find((c) => c.flightId === 50);
        return camera === undefined || isCameraDestroyed(camera);
      };
      expect(ended()).toBe(false);
      return { r, ended, flies, contact };
    }

    it("shows a kerbal's death one delay after it, while the craft is in contact", async () => {
      const { r, ended } = await face();

      await act(async () => r.sidecar.destroyCamera(50));
      await r.advance(DELAY - 1);
      expect(ended()).toBe(false);

      await r.advance(1 + END_REVEAL_MARGIN_SECONDS);
      expect(ended()).toBe(true);
    });

    it("does not show the death of a kerbal whose craft is out of contact until contact returns", async () => {
      const { r, ended, contact } = await face();

      await contact(CatalogContact.Silent);
      await act(async () => r.sidecar.destroyCamera(50));
      await r.advance(DELAY + END_REVEAL_MARGIN_SECONDS);
      await r.advance(DELAY);
      expect(ended()).toBe(false);

      await contact(CatalogContact.InContact);
      await r.advance(1);
      expect(ended()).toBe(true);
    });

    it("shows a death aboard the craft left behind at that craft's delay, not the nearer flown craft's", async () => {
      const { r, ended, flies } = await face(10, DELAY);

      await flies("vessel:b", 10);
      await act(async () => r.sidecar.destroyCamera(50));
      await r.advance(DELAY - 1);
      expect(ended()).toBe(false);

      await r.advance(1 + END_REVEAL_MARGIN_SECONDS);
      expect(ended()).toBe(true);
    });

    it("shows a death at once with no signal delay, whatever the craft's contact", async () => {
      const { r, ended, contact } = await face(0);

      await contact(CatalogContact.Silent);
      await act(async () => r.sidecar.destroyCamera(50));
      await r.advance(END_REVEAL_MARGIN_SECONDS);
      expect(ended()).toBe(true);
    });
  });

  describe("on the Camera Feed", () => {
    /* `withPicture` gives camera 42 a video that plays, in a browser that can delay it. */
    async function feed(
      delaySeconds = DELAY,
      listDelayed = false,
      pinned: number | null = 42,
      withPicture = false,
    ) {
      const r = (await rig(delaySeconds, listDelayed)) as Rig & { connect(): Promise<void> };
      await r.connect();
      if (withPicture) {
        const client = getUplinkHandle<KerbcastDataSource>("kerbcast")?.getClient();
        if (!client) throw new Error("no Kerbcast client");
        vi.stubGlobal("RTCRtpScriptTransform", class {});
        vi.stubGlobal(
          "Worker",
          class {
            onmessage = null;
            postMessage() {}
          },
        );
        Object.defineProperty(client, "encodedTransformPath", {
          configurable: true,
          get: () => "script",
        });
        /* jsdom decodes nothing, so a picture is a video whose time moves. */
        vi.spyOn(HTMLMediaElement.prototype, "currentTime", "get").mockImplementation(() =>
          performance.now(),
        );
      }
      const tree = renderWidget("camera-feed", {
        instanceId: "camera-feed-end",
        config: { flightId: pinned, showDebugInfo: false },
        wrapper: r.Wrapper,
      });
      /* Cleared after the feed unmounts, so no mounted feed hears it. */
      cleanups.push(() => noteHistoryFrame(42, null));
      cleanups.push(tree.unmount);
      await r.advance(0);
      /* Past the first signal delay of the feed, where every feed reads no signal. */
      await r.advance(delaySeconds + 1);
      if (withPicture) {
        const camera = getUplinkHandle<KerbcastDataSource>("kerbcast")
          ?.getClient()
          .camera(42) as unknown as {
          _setHasSource(has: boolean): void;
          _setOutput(stream: MediaStream): void;
        };
        await act(async () => {
          camera._setHasSource(true);
          camera._setOutput({ getTracks: () => [], getVideoTracks: () => [] } as unknown as MediaStream);
        });
        await r.advance(2);
      }
      return { r, text: () => visibleText(tree.container), container: tree.container };
    }

    async function feedIn() {
      const r = (await rig()) as Rig & { connect(): Promise<void> };
      await r.connect();
      const tree = renderWidget("camera-feed", {
        instanceId: "camera-feed-end",
        config: { flightId: 42, showDebugInfo: false },
        wrapper: r.Wrapper,
      });
      /* Cleared after the feed unmounts, so no mounted feed hears it. */
      cleanups.push(() => noteHistoryFrame(42, null));
      cleanups.push(tree.unmount);
      await r.advance(DELAY + 1);
      return { r, container: tree.container, text: () => visibleText(tree.container) };
    }

    it("marks a picture rebuilt from game data when the delay releases it, not when its stamp arrives", async () => {
      const { r } = await feed(DELAY, false, 42, true);
      const mark = () => within(document.body).queryByRole("img", { name: HISTORY_MARK_TEXT });
      const camera = getUplinkHandle<KerbcastDataSource>("kerbcast")
        ?.getClient()
        .camera(42) as unknown as {
        _setHasSource(has: boolean): void;
        _setOutput(stream: MediaStream): void;
      };

      const captureUt = START + DELAY + 1;
      await act(async () =>
        r.sidecar.fireFrameStamp({
          flightId: 42,
          rtpTimestamp: 9000,
          captureUt,
          captureEpoch: 1,
          fromRecord: true,
        } as Parameters<MockSidecar["fireFrameStamp"]>[0]),
      );
      const delayedEdge = () => r.stream.wall.now() - DELAY;
      await r.advance(DELAY - 10);
      expect(mark()).toBeNull();

      /* The clock releases on its own poll, so the second it shows in is waited for, never counted to. */
      for (let second = 0; second < 20 && mark() === null; second += 1) await r.advance(1);
      expect(mark()).not.toBeNull();
      expect(delayedEdge()).toBeGreaterThanOrEqual(captureUt);
    });

    it("changes nothing on screen when the camera is destroyed, until the delay has passed", async () => {
      const { r, text } = await feed();
      /* This harness attaches no video, so the feed says so once the camera is
         no longer just selected. */
      await act(() => vi.advanceTimersByTimeAsync(STALLED_AFTER_MS));
      const before = text();
      expect(before).not.toMatch(/SIGNAL LOST|NO SIGNAL|NO CAMERA/);

      await act(async () => r.sidecar.destroyCamera(42));
      await r.advance(0);
      expect(text()).toBe(before);
      await r.advance(DELAY - 1);
      expect(text()).toBe(before);

      await r.advance(1 + END_REVEAL_MARGIN_SECONDS);
      await r.advance(0);
      expect(text()).toContain("LOST");
      expect(text()).not.toMatch(/NO SIGNAL|KERBCAST|NO CAMERA/);
    });

    it("reads LOST for a destroyed camera that then leaves Kerbcast's list", async () => {
      const { r, text } = await feed();

      await act(async () => r.sidecar.destroyCamera(42));
      await act(async () => r.sidecar.setCameras([OTHER]));
      await r.advance(DELAY + END_REVEAL_MARGIN_SECONDS);
      await r.advance(0);
      expect(text()).toContain("LOST");
      expect(text()).not.toContain("NO SIGNAL");
    });

    it("reads NO SIGNAL once the delay has shown the camera leave Kerbcast's list, as when its craft unloads", async () => {
      const { r, text } = await feed();

      await act(async () => r.sidecar.setCameras([OTHER]));
      await r.advance(DELAY + END_REVEAL_MARGIN_SECONDS);
      await r.advance(0);
      expect(text()).toContain("NO SIGNAL");
      expect(text()).not.toContain("LOST");
    });

    it("reads NO SIGNAL once the delay has shown the game leave flight", async () => {
      const { r, text } = await feed();

      await act(async () => {
        r.sidecar.setCameras([]);
        r.sidecar.fireSceneState(false);
      });
      await r.advance(DELAY + END_REVEAL_MARGIN_SECONDS);
      await r.advance(0);
      expect(text()).not.toContain("LOST");
    });

    it("stays on screen when the craft being flown is destroyed", () => {
      expect(getComponent("camera-feed")?.heldOpenBy).toContain("crash-ending");
    });

    it("opened after the crash and before its signal arrives, plays the fall and then reads LOST for good", async () => {
      const r = (await rig()) as Rig & { connect(): Promise<void> };
      await r.connect();
      await r.advance(DELAY * 2);
      await r.crash();
      await r.advance(DELAY / 2);

      const tree = renderWidget("camera-feed", {
        instanceId: "camera-feed-late",
        config: { flightId: 42, showDebugInfo: false },
        wrapper: r.Wrapper,
      });
      cleanups.push(() => noteHistoryFrame(42, null));
      cleanups.push(tree.unmount);
      const text = () => visibleText(tree.container);
      const shows = (undrawn: "part-ended" | null) =>
        act(async () => noteHistoryFrame(42, { fromRecord: true, undrawn, heldSeconds: null }));
      const count = (selector: string) => tree.container.querySelectorAll(selector).length;

      await r.advance(0);
      await shows(null);
      expect(text()).not.toMatch(/NO TELEMETRY|NO LINK|LOST/);
      await r.advance(DELAY / 2 - 1);
      expect(text()).not.toMatch(/NO TELEMETRY|NO LINK|LOST/);

      await r.advance(1 + END_REVEAL_MARGIN_SECONDS);
      await shows("part-ended");
      for (const later of [0, 1, 10, DELAY]) {
        await r.advance(later);
        expect(text()).toContain("LOST");
        expect(text()).not.toMatch(/NO SIGNAL|NO LINK|NO TELEMETRY/);
        /* Static, never black: nothing more can come from the camera. */
        expect(count("[data-kc-undrawn]")).toBe(0);
        expect(count("[data-kc-lost-signal]")).toBe(1);
      }

      /* Closed and opened again, as on a change of tab. */
      tree.unmount();
      const again = renderWidget("camera-feed", {
        instanceId: "camera-feed-again",
        config: { flightId: 42, showDebugInfo: false },
        wrapper: r.Wrapper,
      });
      cleanups.push(again.unmount);
      await r.advance(1);
      await shows("part-ended");
      expect(visibleText(again.container)).toContain("LOST");
    });

    describe("a camera Kerbcast keeps past its part, drawn from the record", () => {
      /* Where feed() leaves the game. */
      const NOW = START + DELAY + 1;

      async function partEnds(partDestroyed: boolean | undefined) {
        const f = await feed();
        await act(async () =>
          f.r.sidecar.updateCamera(42, {
            partDestroyed,
            partEndUt: NOW,
          } as Partial<CameraState>),
        );
        await f.r.advance(0);
        /* What the record shows once its shown time passes the part's end. */
        const showRecordEnd = () =>
          act(async () =>
            noteHistoryFrame(42, {
              fromRecord: true,
              undrawn: "part-ended",
              heldSeconds: null,
            }),
          );
        return { ...f, showRecordEnd };
      }

      it("reads LOST when Kerbcast flags the part destroyed, once the delay has reached it", async () => {
        const { r, text, showRecordEnd } = await partEnds(true);
        await showRecordEnd();
        expect(text()).not.toContain("LOST");
        expect(text()).toContain("NO SIGNAL");

        await r.advance(DELAY + 1);
        await r.advance(0);
        expect(text()).toContain("LOST");
        expect(text()).not.toContain("NO SIGNAL");
      });

      it("reads NO SIGNAL when the part ended another way, as when its craft unloads", async () => {
        const { r, text, showRecordEnd } = await partEnds(false);
        await r.advance(DELAY + 1);
        await showRecordEnd();
        await r.advance(0);
        expect(text()).toContain("NO SIGNAL");
        expect(text()).not.toContain("LOST");
      });

      it("reads NO SIGNAL from a Kerbcast that sends no such flag", async () => {
        const { r, text, showRecordEnd } = await partEnds(undefined);
        await r.advance(DELAY + 1);
        await showRecordEnd();
        await r.advance(0);
        expect(text()).toContain("NO SIGNAL");
        expect(text()).not.toContain("LOST");
      });
    });

    describe("a past frame near ground Kerbcast is still building", () => {
      const nearTerrain = () =>
        act(async () =>
          noteHistoryFrame(42, { fromRecord: true, undrawn: "near-terrain", heldSeconds: null }),
        );
      const statics = (c: HTMLElement) => c.querySelectorAll("[data-kc-lost-signal]").length;
      const blacks = (c: HTMLElement) => c.querySelectorAll("[data-kc-undrawn]").length;

      it("holds static with no words, not the record's message, for a short wait", async () => {
        const { text, container } = await feedIn();
        await nearTerrain();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(4000);
        });
        expect(text()).not.toContain("RECORD");
        expect(statics(container)).toBe(1);
        expect(blacks(container)).toBe(0);
      });

      it("gives the record's message over static, never black, once the wait passes 5 s", async () => {
        const { text, container } = await feedIn();
        await nearTerrain();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5500);
        });
        expect(text()).toContain("RECORD: CANNOT DISPLAY THIS CRAFT'S FEED");
        expect(blacks(container)).toBe(0);
        expect(statics(container)).toBe(1);
      });

      it("logs, once the wait passes 5 s, that the ground may be loading or held by Kerbcast's four-craft limit", async () => {
        const tagged = logger.tag("kerbcast:history");
        const info = vi.spyOn(tagged, "info");
        const infos = () =>
          (info.mock.calls as Array<[string, Record<string, unknown> | undefined]>).filter(([m]) =>
            m.startsWith("camera picture"),
          );
        await feedIn();
        await nearTerrain();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(4000);
        });
        expect(infos().map(([m]) => m)).toEqual(["camera picture not drawn"]);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1500);
        });
        expect(infos().map(([m]) => m)).toEqual([
          "camera picture not drawn",
          "camera picture still not drawn near the ground",
        ]);
        expect(infos()[1]?.[1]).toMatchObject({ reason: "near-terrain", mayBe: NEAR_TERRAIN_LASTING_MAY_BE });
      });

      it("starts the wait again after a drawn frame", async () => {
        const { text } = await feedIn();
        await nearTerrain();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(4000);
        });
        await act(async () =>
          noteHistoryFrame(42, { fromRecord: true, undrawn: null, heldSeconds: null }),
        );
        await nearTerrain();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(4000);
        });
        expect(text()).not.toContain("RECORD");
      });
    });

    /* What Kerbcast and this Uplink's mod say when the pilot switches to a craft far away, or loads a save. */
    async function elsewhereNow(r: Rig, loadCount: number, delaySeconds: number) {
      await act(async () => {
        r.stream.emit(
          "kerbcast.flownCraft",
          { vesselId: "vessel:b", cameraIds: [43], delaySeconds, loadCount },
          { validAt: START, deliveredAt: START },
        );
        r.sidecar.setCameras([OTHER]);
        r.sidecar.fireSettingsState({
          throttleMainScreen: false,
          captureUt: START + 341,
          captureEpoch: 2,
        } as Parameters<MockSidecar["fireSettingsState"]>[0]);
      });
      await r.advance(0);
    }

    async function lostBefore() {
      const { r, text } = await feed(240, true);
      await act(async () => {
        r.stream.emit(
          "kerbcast.flownCraft",
          { vesselId: "vessel:a", cameraIds: [42, 43], delaySeconds: 240, loadCount: 0 },
          { validAt: START, deliveredAt: START },
        );
        r.sidecar.fireSettingsState({
          throttleMainScreen: false,
          captureUt: START + 241,
          captureEpoch: 1,
        } as Parameters<MockSidecar["fireSettingsState"]>[0]);
      });
      r.stream.subscribe("kerbcast.flownCraft");
      await act(async () => r.sidecar.destroyCamera(42));
      await r.advance(100);
      return { r, text };
    }

    it("reads LOST one delay after the loss, not at a far switch made while it was on its way", async () => {
      const { r, text } = await lostBefore();

      await elsewhereNow(r, 0, 240);
      expect(text()).not.toContain("LOST");
      await r.advance(139);
      expect(text()).not.toContain("LOST");

      await r.advance(1 + END_REVEAL_MARGIN_SECONDS);
      await r.advance(0);
      expect(text()).toContain("LOST");
    });

    it("shows the loss at once when a game is loaded", async () => {
      const { r, text } = await lostBefore();

      await elsewhereNow(r, 1, 240);
      await r.advance(0);

      expect(r.ds.cameraEnds.held()).toEqual([]);
    });

    /* Kerbcast lists only the flown craft's part cameras, so the ones left behind leave the list at the switch. */
    async function nearSwitch(
      pinned: number | null,
      cameraName: string,
      delaySeconds = 240,
      /* When the switch is said to have happened, which the stream's clock then reads. */
      heardAt = START,
    ) {
      const { r, text, container } = await feed(delaySeconds, true, pinned);
      const flown = (vesselId: string, cameraIds: number[]) =>
        r.stream.emit(
          "kerbcast.flownCraft",
          { vesselId, cameraIds, delaySeconds, loadCount: 0 },
          { validAt: START, deliveredAt: heardAt },
        );
      await act(async () => {
        flown("vessel:a", [42, 43]);
        r.sidecar.fireSettingsState({
          throttleMainScreen: false,
          captureUt: START + delaySeconds + 1,
          captureEpoch: 1,
        } as Parameters<MockSidecar["fireSettingsState"]>[0]);
      });
      await r.advance(1);
      expect(text()).toContain("Starboard Cam");
      await act(async () => {
        /* The craft left behind is still in contact, so its pictures go on arriving from the record. */
        r.stream.emit(
          "trackingStation.catalog",
          { entries: [{ vesselId: "a", contact: CatalogContact.InContact }] },
          { validAt: START, deliveredAt: heardAt },
        );
        flown("vessel:b", [44]);
        r.sidecar.setCameras([{ flightId: 44, cameraName, vesselName: "Lander" }]);
        r.sidecar.fireSettingsState({
          throttleMainScreen: false,
          captureUt: START + delaySeconds + 2,
          captureEpoch: 2,
        } as Parameters<MockSidecar["fireSettingsState"]>[0]);
      });
      await r.advance(0);
      /* Long enough for every wait the feed makes before it moves off a missing camera. */
      const settle = () =>
        act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
      return { r, text, settle, container };
    }

    it("moves a tile that chose its camera by itself to the new craft's camera at the switch", async () => {
      const { text } = await nearSwitch(null, "Lander Cam");

      expect(text()).toContain("Lander Cam");
      expect(text()).not.toContain("Starboard Cam");
    });

    const statics = (c: HTMLElement) => c.querySelectorAll("[data-kc-lost-signal]").length;

    /* A switch to a craft with crew and no part camera, as Kerbcast lists it: the kerbals' faces and the ground camera. */
    async function toCraftWithNoCamera(pinned: number | null = null) {
      const f = await nearSwitch(pinned, "Lander Cam");
      const { r } = f;
      await act(async () => {
        r.stream.emit(
          "kerbcast.flownCraft",
          { vesselId: "vessel:c", cameraIds: [], delaySeconds: 240, loadCount: 0 },
          { validAt: START + 1, deliveredAt: START + 1 },
        );
        r.sidecar.setCameras([
          { flightId: 61, kind: "kerbal", cameraName: "Jebediah Kerman", vesselName: "Robot" },
          { flightId: 90, kind: "command", cameraName: "Launchpad camera", vesselName: "Robot" },
        ] as MockCameraInit[]);
      });
      await r.advance(1);
      return f;
    }

    it("leaves the old craft's picture at once for static when the new craft has no camera, then says so", async () => {
      const { text, container, settle } = await toCraftWithNoCamera();

      expect(text()).not.toMatch(/Lander Cam|Starboard Cam|Port Cam/);
      expect(container.querySelector("video")).toBeNull();
      expect(statics(container)).toBe(1);

      await settle();
      expect(statics(container)).toBe(0);
      expect(text()).toContain("No camera feeds");
    });

    it("never takes the ground camera for a craft with crew and no part camera, even once the old one's end is shown", async () => {
      const { r, text, settle } = await toCraftWithNoCamera();
      await r.advance(240 + END_REVEAL_MARGIN_SECONDS);
      await r.advance(0);
      await settle();

      expect(text()).not.toMatch(/Launchpad camera|Lander Cam|Starboard Cam/);
      expect(text()).toContain("No camera feeds");
    });

    it("covers the wait for the new craft's camera with static and shows it once it is listed", async () => {
      const { r, text, container } = await toCraftWithNoCamera();
      await act(async () => {
        r.stream.emit(
          "kerbcast.flownCraft",
          { vesselId: "vessel:c", cameraIds: [62], delaySeconds: 240, loadCount: 0 },
          { validAt: START + 2, deliveredAt: START + 2 },
        );
      });
      await r.advance(1);
      expect(statics(container)).toBe(1);
      expect(text()).not.toMatch(/No camera feeds|Lander Cam/);

      await act(async () =>
        r.sidecar.setCameras([{ flightId: 62, cameraName: "Robot Cam", vesselName: "Robot" }]),
      );
      await r.advance(1);
      expect(text()).toContain("Robot Cam");
    });

    it("gives the message way to the picture when the new craft's camera is listed after the wait", async () => {
      const { r, text, container, settle } = await toCraftWithNoCamera();
      await settle();
      expect(text()).toContain("No camera feeds");

      await act(async () => {
        r.stream.emit(
          "kerbcast.flownCraft",
          { vesselId: "vessel:c", cameraIds: [62], delaySeconds: 240, loadCount: 0 },
          { validAt: START + 2, deliveredAt: START + 2 },
        );
        r.sidecar.setCameras([{ flightId: 62, cameraName: "Robot Cam", vesselName: "Robot" }]);
      });
      await r.advance(1);
      expect(text()).toContain("Robot Cam");
      expect(text()).not.toContain("No camera feeds");
      expect(container.querySelector("video")).not.toBeNull();
    });

    it("goes from a craft with no camera back to the camera it last showed on the other craft", async () => {
      const { r, text, settle } = await toCraftWithNoCamera();
      await settle();
      await act(async () => {
        r.stream.emit(
          "kerbcast.flownCraft",
          { vesselId: "vessel:a", cameraIds: [41, 42], delaySeconds: 240, loadCount: 0 },
          { validAt: START + 2, deliveredAt: START + 2 },
        );
        r.sidecar.setCameras([
          { flightId: 41, cameraName: "Turret Cam", vesselName: "Kerbal X" },
          CAMERA,
        ]);
      });
      await r.advance(1);

      expect(text()).toContain("Starboard Cam");
      expect(text()).not.toMatch(/Turret Cam|No camera feeds|Launchpad/);
    });

    it("leaves a pinned tile on its camera when the new craft has none, through the load and after", async () => {
      const { r, text, settle } = await toCraftWithNoCamera(42);
      expect(text()).toContain("Starboard Cam");
      await settle();
      await r.advance(240 + END_REVEAL_MARGIN_SECONDS);
      await settle();

      expect(text()).toContain("Starboard Cam");
      expect(text()).not.toMatch(/Launchpad camera|No camera feeds/);
    });

    it("does not take the ground camera for a saved camera the page has not seen listed yet", async () => {
      const { text, settle } = await toCraftWithNoCamera(999);
      await settle();

      expect(text()).not.toContain("Launchpad camera");
    });

    it("does not read NO SIGNAL while the picture of the camera just moved to is slow to start", async () => {
      let packets = 0;
      vi.spyOn(KerbcastClient.prototype, "inboundVideoStats").mockImplementation(
        async () =>
          new Map([42, 43, 44].map((id) => [id, { packetsReceived: (packets += 10) }])) as never,
      );
      const { text, settle, container } = await nearSwitch(null, "Lander Cam", 60, START + 61);
      const video = container.querySelector("[data-kc-signal]");
      if (!video) throw new Error("the feed draws no video");
      /* jsdom decodes no video, so the SDK's own stall flag is set by hand. */
      await act(async () => {
        video.setAttribute("data-kc-signal", "stalled");
      });
      await settle();

      expect(text()).toContain("Lander Cam");
      expect(text()).not.toMatch(/NO SIGNAL|VIDEO STALLED/);
    });

    /* Back to the first craft, which lists a camera ahead of the one the tile showed there. */
    async function andBack(cameras: MockCameraInit[]) {
      const f = await nearSwitch(null, "Lander Cam");
      await act(async () => {
        f.r.stream.emit(
          "kerbcast.flownCraft",
          { vesselId: "vessel:a", cameraIds: cameras.map((c) => c.flightId), delaySeconds: 240, loadCount: 0 },
          { validAt: START + 1, deliveredAt: START + 1 },
        );
        f.r.sidecar.setCameras(cameras);
      });
      await f.r.advance(1);
      await f.settle();
      return f;
    }
    const TURRET: MockCameraInit = { flightId: 41, cameraName: "Turret Cam", vesselName: "Kerbal X" };

    it("returns a tile that chose its camera to the one it last showed on the craft", async () => {
      const { text } = await andBack([TURRET, CAMERA]);

      expect(text()).toContain("Starboard Cam");
      expect(text()).not.toContain("Turret Cam");
    });

    it("takes another camera of the craft when the one it last showed there is no longer listed", async () => {
      const { text } = await andBack([TURRET]);

      expect(text()).toContain("Turret Cam");
    });

    const words = /STALLED|STALE|NO SIGNAL/;

    it.each([16, 240])(
      "ends a pinned camera's feed at the switch under %i s of delay: static at once, words after five seconds",
      async (delaySeconds) => {
        const { r, text, settle, container } = await nearSwitch(42, "Lander Cam", delaySeconds);

        for (let waited = 0; waited < 4; waited += 1) {
          expect(statics(container)).toBe(1);
          expect(text()).not.toMatch(words);
          await r.advance(1);
        }
        await settle();

        expect(text()).toContain("Starboard Cam");
        expect(text()).toContain("NO SIGNAL");
        expect(text()).not.toMatch(/STALLED|STALE/);
        expect(statics(container)).toBe(1);

        /* The delay reaching the switch changes nothing on screen. */
        await r.advance(delaySeconds + END_REVEAL_MARGIN_SECONDS);
        await settle();
        expect(text()).toContain("NO SIGNAL");
        expect(statics(container)).toBe(1);
      },
    );

    it("keeps the words of a pinned camera left behind when its end arrives one delay later", async () => {
      const { r, text } = await nearSwitch(42, "Lander Cam", 16);
      const seen: boolean[] = [];
      for (let second = 0; second < 60; second += 1) {
        await r.advance(1);
        seen.push(text().includes("NO SIGNAL"));
      }

      /* Once said, the words stand through the camera leaving the list. */
      expect(seen).toContain(true);
      expect(seen.slice(seen.indexOf(true))).not.toContain(false);
      expect(text()).not.toContain("Commit");
    }, 60_000);

    it("keeps the words of a pinned camera left behind while no craft is flown for a moment", async () => {
      const { r, text, settle } = await nearSwitch(42, "Lander Cam", 16);
      await settle();
      await r.advance(30);
      await settle();
      expect(text()).toContain("NO SIGNAL");

      const flown = async (vesselId: string | null) => {
        await act(async () => {
          r.stream.emit(
            "kerbcast.flownCraft",
            { vesselId, cameraIds: [], delaySeconds: 16, loadCount: 0 } as never,
            { validAt: r.stream.wall.now(), deliveredAt: r.stream.wall.now() },
          );
        });
        const seen: string[] = [];
        for (let second = 0; second < 30; second += 1) {
          await r.advance(1);
          seen.push(text());
        }
        return seen;
      };
      const seen = [...(await flown(null)), ...(await flown("vessel:b"))];

      expect(seen.filter((words) => !words.includes("NO SIGNAL"))).toEqual([]);
    }, 60_000);

    it.each([16, 240])(
      "comes back to a pinned camera under %i s of delay on static, with no black and no stall",
      async (delaySeconds) => {
        const { r, text, container, settle } = await nearSwitch(42, "Lander Cam", delaySeconds);
        await settle();

        await act(async () => {
          r.stream.emit(
            "kerbcast.flownCraft",
            { vesselId: "vessel:a", cameraIds: [42, 43], delaySeconds, loadCount: 0 },
            { validAt: START + 2, deliveredAt: START + 2 },
          );
          r.sidecar.setCameras([{ flightId: 42 }, { flightId: 43 }] as MockCameraInit[]);
        });
        for (let waited = 0; waited < 4; waited += 1) {
          await r.advance(waited === 0 ? 0 : 1);
          expect(statics(container)).toBe(1);
          expect(text()).not.toMatch(words);
          expect(container.querySelector("[data-kc-held-frame]")).toBeNull();
        }
      },
    );

    it("does not move a pinned tile to a camera of another name after its own has gone", async () => {
      const { r, text, settle } = await nearSwitch(42, "Lander Cam");

      await r.advance(240 + END_REVEAL_MARGIN_SECONDS);
      await r.advance(0);
      await settle();

      expect(text()).toContain("Starboard Cam");
      expect(text()).not.toContain("Lander Cam");
    });

    it("changes nothing on screen when the camera leaves Kerbcast's list, until the delay has passed", async () => {
      const { r, text } = await feed();
      const before = text();

      await act(async () => r.sidecar.setCameras([OTHER]));
      await r.advance(DELAY - 1);
      expect(text()).toBe(before);
    });
  });
});
