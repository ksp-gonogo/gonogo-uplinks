/**
 * A camera's end under signal delay, at each seam it could show early: the
 * camera list Kerbcast's client holds, the camera handle's source, the Camera
 * Feed's own labels, and the events this Uplink dates. The real data source,
 * Kerbcast client and widget run against the mock sidecar, over a telemetry
 * stream whose clock the test moves, with a one-way delay of twenty
 * light-minutes. A camera ends at game time T, and nothing on screen may
 * change before T plus the delay.
 */

import { CameraLifecycle, type CameraState } from "@ksp-gonogo/kerbcast";
import { isCameraDestroyed } from "@ksp-gonogo/kerbcast-react";
import { type MockCameraInit, MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import { registerUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearActionHandlers,
  clearUplinkHandles,
  render,
  type StreamFixture,
  setupStreamFixture,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { renderWidget, visibleText } from "@ksp-gonogo/ui-kit/testing";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Registers the camera-feed widget `renderWidget` looks up.
import "./CameraFeed/index.js";
import { HELD_FRAME_SAMPLE_MS } from "./CameraFeed/HeldFrame.js";
import { noteHistoryFrame } from "./CameraFeed/historyFrame.js";
import { resetUnheardCameras } from "./CameraFeed/unheardCameras.js";
import { CameraEndKeeper, END_CHECK_MS } from "./CameraEndKeeper.js";
import { END_REVEAL_MARGIN_SECONDS } from "./cameraEndDue.js";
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
  cameras(): ReturnType<KerbcastDataSource["getClient"]>["cameras"];
}

const cleanups: Array<() => void> = [];

async function rig(delaySeconds = DELAY): Promise<Rig> {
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
  /* The craft being flown's own camera list, which is what says camera 42 and 43 ride it. */
  const heartbeat = () =>
    stream.emit(
      "kerbcast.cameras",
      [{ cameraId: 42 }, { cameraId: 43 }],
      { validAt: ut, deliveredAt: ut },
    );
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

  describe("on the Camera Feed", () => {
    async function feed() {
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
      await r.advance(0);
      /* Past the first signal delay of the feed, where every feed reads no signal. */
      await r.advance(DELAY + 1);
      return { r, text: () => visibleText(tree.container) };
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

    it("changes nothing on screen when the camera is destroyed, until the delay has passed", async () => {
      const { r, text } = await feed();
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

      it("holds the last drawn picture, not static, when the feed has shown one", async () => {
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
          () =>
            ({
              drawImage: () => {},
              createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
              putImageData: () => {},
            }) as unknown as CanvasRenderingContext2D,
        );
        vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(4);
        vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(384);
        vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(216);
        const { text, container } = await feedIn();
        /* What Kerbcast's feed says while its video plays, which jsdom's never does. */
        const signal = container.querySelector("[data-kc-signal]");
        await act(async () => signal?.setAttribute("data-kc-signal", "live"));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(HELD_FRAME_SAMPLE_MS * 2);
        });
        await nearTerrain();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(HELD_FRAME_SAMPLE_MS * 2);
        });
        expect(text()).not.toContain("RECORD");
        expect(container.querySelectorAll("[data-kc-held-frame]").length).toBe(1);
        expect(statics(container)).toBe(0);
        expect(blacks(container)).toBe(0);
      });

      it("gives the record's message over black once the wait passes 5 s", async () => {
        const { text, container } = await feedIn();
        await nearTerrain();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5500);
        });
        expect(text()).toContain("RECORD: CANNOT DISPLAY THIS CRAFT'S FEED");
        expect(blacks(container)).toBe(1);
        expect(statics(container)).toBe(0);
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

    it("changes nothing on screen when the camera leaves Kerbcast's list, until the delay has passed", async () => {
      const { r, text } = await feed();
      const before = text();

      await act(async () => r.sidecar.setCameras([OTHER]));
      await r.advance(DELAY - 1);
      expect(text()).toBe(before);
    });
  });
});
