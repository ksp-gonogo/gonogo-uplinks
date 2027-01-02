import {
  clearActionHandlers,
  clearAugments,
  clearUplinkHandles,
  getAugmentsForSlot,
} from "@ksp-gonogo/sitrep-sdk/testing";
/**
 * Tests for the `CameraFeed` component.
 *
 * Two halves:
 *  - the "SIGNAL LOST" overlay + zoom / pan / resize / CommNet feedback
 *    controls (carried over from the original kerbcast smoke);
 *  - the camera-selection layer (picker, Next/Previous buttons, the
 *    `next-camera` / `prev-camera` serial-input actions, status indicator
 *    and empty state) that mirrors the OCISLY `CameraFeed`.
 *
 * Everything drives the real `KerbcastDataSource` + real `useKerbcastCameras`
 * / `useKerbcastStream` hooks through the SDK's canonical `MockSidecar`
 * (`@ksp-gonogo/kerbcast/testing`): the protocol-level fake that owns a camera
 * registry and speaks the full kerbcast wire protocol. The only thing faked is
 * the WebRTC transport, because jsdom can't produce a real `MediaStream`.
 * Multi-camera scenarios are expressed by populating the sidecar's registry
 * (`addCamera` / `setCameras`); state changes go through `updateCamera` /
 * `destroyCamera`; client commands are inspected via the parsed `commands`
 * array.
 */

import type {
  CameraState,
  CameraKind,
  CameraLifecycle,
  CrewLocation,
  Layer,
} from "@ksp-gonogo/kerbcast";
import { type MockCameraInit, MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import type { ComponentProps } from "@ksp-gonogo/sitrep-sdk";
import {
  CatalogContact,
  clearRegistry,
  CommandErrorCode,
  dispatchAction,
  getComponent,
  registerAugment,
  registerComponent,
  registerUplinkHandle,
} from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  fireEvent,
  render,
  type StreamFixture,
  screen,
  setupStreamFixture,
  waitFor,
  within,
} from "@ksp-gonogo/sitrep-sdk/testing";

import {
  expectNoA11yViolations,
  renderWidget,
  visibleText,
  WidgetHost,
} from "@ksp-gonogo/ui-kit/testing";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { KERBCAST_RELEASE_GRACE_MS } from "@ksp-gonogo/kerbcast-react";
import { KerbcastDataSource } from "../KerbcastDataSource.js";
import {
  CameraFeed,
  type CameraFeedConfig,
  type CameraOverlayContext,
} from "./CameraFeed.js";
// Side-effect import: `registerComponent` lives in ./index, not ./CameraFeed,
// and `renderWidget`/`WidgetHost` look the widget up by id.
import "./index.js";
import { cameraTopic } from "./cameraSite.js";
import { noteHistoryFrame } from "./historyFrame.js";
import { FOLLOW_SETTLE_MS } from "./useFollowedPartCamera.js";
import { CameraFeedConfigPanel } from "./CameraFeedConfigPanel.js";
import { STALLED_AFTER_MS } from "./useFeedSignal.js";
import { PICTURE_TRAILS_STAMPS_MS } from "./useFirstPicture.js";

// ---------------------------------------------------------------------------
// Render helper, CameraFeed calls useActionInput, which reads its instance
// ID from the enclosing dashboard item. Rendering the component bare throws
// ("must be used inside a DashboardItemContext.Provider"), so every
// test goes through this wrapper. Mirrors CameraFeed/index.test.tsx's
// renderFeed(). The instanceId is also what dispatchAction() targets when a
// test drives the serial-input path directly.
// ---------------------------------------------------------------------------

const TEST_INSTANCE_ID = "camera-feed-test";

// Sources created during a test are torn down in afterEach AFTER the widget is
// unmounted, so the CameraFeed is already gone when disconnect() fires.
// Disconnecting a live source while the widget is still mounted triggers
// useKerbcastStream state updates outside act(), which is always a test bug.
const createdSources: Array<{ disconnect: () => void }> = [];

// Rendered trees, tracked so afterEach can unmount them BEFORE disconnecting
// sources. RTL's auto-cleanup runs after this file's afterEach, so it can't be
// relied on to unmount first: the render helpers below push their unmount here.
const renderedTrees: Array<() => void> = [];

// Fill the config defaults so individual tests only spell out the fields they
// care about (flightId, and occasionally showDebugInfo).
function fullConfig(config: Partial<CameraFeedConfig>): CameraFeedConfig {
  return { flightId: null, showDebugInfo: false, ...config };
}

function renderFeed(
  config: Partial<CameraFeedConfig>,
): ReturnType<typeof render> {
  const result = renderWidget("camera-feed", {
    instanceId: TEST_INSTANCE_ID,
    config: fullConfig(config),
  });
  renderedTrees.push(result.unmount);
  return result;
}

// ---------------------------------------------------------------------------
// Comms-topic test double for the CommNet-degrade + signal-delay/quality
// badge tests below: those three reads (signalStrength/connected/
// signalDelay) are native topics, so they need a mounted stream fixture.
// ---------------------------------------------------------------------------

/* jsdom decodes nothing, so a picture is a video whose time moves. */
function videoPlays() {
  vi.spyOn(HTMLMediaElement.prototype, "currentTime", "get").mockImplementation(() =>
    performance.now(),
  );
}

/* Gives camera 42 a video that plays, and waits for the static to lift. */
async function showPicture(ds: KerbcastDataSource, stream: StreamFixture) {
  videoPlays();
  allowReceiverDelay(ds);
  const handle = ds.getClient().camera(42) as unknown as {
    _setHasSource(has: boolean): void;
    _setOutput(stream: MediaStream | null): void;
    _setStalled(stalled: boolean): void;
  };
  await act(async () => {
    /* The camera rides the craft being flown, so that craft's delay is the feed's. */
    stream.emit("kerbcast.cameras", [{ cameraId: 42 }]);
    emitComms(stream, { signalDelay: 0 });
    handle._setHasSource(true);
    handle._setOutput({ getTracks: () => [], getVideoTracks: () => [] } as unknown as MediaStream);
    handle._setStalled(false);
  });
  await waitFor(() => expect(document.querySelector("[data-kc-lost-signal]")).toBeNull());
}

function renderFeedWithComms(
  config: Partial<CameraFeedConfig>,
  stream: StreamFixture,
): ReturnType<typeof render> {
  const result = renderWidget("camera-feed", {
    instanceId: TEST_INSTANCE_ID,
    config: fullConfig(config),
    wrapper: stream.Provider,
  });
  renderedTrees.push(result.unmount);
  return result;
}

/**
 * Fans a partial `{ signalStrength, connected, signalDelay }` fixture out to
 * the three native topics CameraFeed actually reads: `vessel.comms`
 * (`.signalStrength`), `comms.link` (`.connected`), `comms.delay`
 * (`.oneWaySeconds`), one field at a time.
 */
function emitComms(
  stream: StreamFixture,
  fixture: {
    signalStrength?: number;
    connected?: boolean;
    signalDelay?: number;
  },
): void {
  if (fixture.signalStrength !== undefined) {
    stream.emit("vessel.comms", { signalStrength: fixture.signalStrength });
  }
  if (fixture.connected !== undefined) {
    stream.emit("comms.link", { connected: fixture.connected });
  }
  if (fixture.signalDelay !== undefined) {
    stream.emit("comms.delay", { oneWaySeconds: fixture.signalDelay });
  }
}

// A stateful wrapper that holds `config` in React state and feeds its own
// setter back as `onConfigChange`. Lets selection tests assert the *real*
// round-trip: pick a camera (picker, Next/Prev button, or a dispatched
// serial action) → onConfigChange persists flightId → the widget re-renders
// against the new selection: rather than just spying on the callback.
function renderStatefulFeed(
  initial: Partial<CameraFeedConfig>,
  stream?: StreamFixture,
): ReturnType<typeof render> {
  function Harness() {
    const [config, setConfig] = useState<CameraFeedConfig>(fullConfig(initial));
    return (
      // `WidgetHost` rather than `renderWidget`: the config has to CHANGE in
      // response to `onConfigChange`, and `renderWidget` owns a static one.
      <WidgetHost widgetId="camera-feed" instanceId={TEST_INSTANCE_ID}>
        <CameraFeed
          config={config}
          id={TEST_INSTANCE_ID}
          onConfigChange={(next) => setConfig(next as CameraFeedConfig)}
        />
      </WidgetHost>
    );
  }
  const result = render(<Harness />, { wrapper: stream?.Provider });
  renderedTrees.push(result.unmount);
  return result;
}

/**
 * The layers this widget draws across the whole picture that would take a
 * click meant for the camera arrows. Those sit in Kerbcast's action bar, at
 * layer 3 of the same stacking context, and it shows only while the pointer
 * reaches the feed beneath.
 */
function layersOverTheArrows(container: HTMLElement): string[] {
  return [...container.querySelectorAll<HTMLElement>("[style]")]
    .filter(({ style }) => style.position === "absolute" && style.inset.startsWith("0"))
    .filter(({ style }) => style.pointerEvents !== "none")
    .map((el) => el.outerHTML.slice(0, 200));
}

// Note: importing KerbcastDataSource class directly (not the barrel index)
// avoids the module-level registerUplinkHandle() side effect. Tests register
// their own instance explicitly via registerUplinkHandle() in each fixture.

// ---------------------------------------------------------------------------
// Camera-state fixture factory: the sidecar's CameraState has ~25 fields;
// most tests only care about a handful, so this fills the rest with sane
// "active, no-zoom, no-pan" defaults and lets callers override.
// ---------------------------------------------------------------------------

type CameraStateLike = Record<string, unknown> & { flightId: number };

function makeCamera(overrides: CameraStateLike): CameraStateLike {
  return {
    lifecycle: "active",
    partName: "mumech.MuMechModuleHullCamera",
    partTitle: "Hullcam Mk1",
    cameraName: "Camera",
    vesselName: "Kerbal X",
    layers: ["NEAR", "SCALED"],
    operatorLayers: ["NEAR", "SCALED"],
    renderWidth: 384,
    renderHeight: 384,
    operatorWidth: 384,
    operatorHeight: 384,
    supportsZoom: false,
    fov: 60,
    fovMin: 10,
    fovMax: 90,
    supportsPan: false,
    panYaw: 0,
    panPitch: 0,
    panYawMin: 0,
    panYawMax: 0,
    panPitchMin: 0,
    panPitchMax: 0,
    encoderBitrateBps: 1_500_000,
    targetBitrateBps: 0,
    degradeLevel: 0,
    ...overrides,
  };
}

// Translate a loose `CameraStateLike` (string enum values, ~25 fields) into the
// SDK's `MockCameraInit`. Every field is mapped through (not a subset) so the
// resulting camera matches the old fixture exactly and `buildCamera`'s differing
// defaults (e.g. `supportsZoom: true`, `fov: 60`, `layers: [Near]`) never leak
// in. The enum-typed fields are cast (their runtime string values already match
// the enum members); the rest are plain number/string/boolean pass-through.
function toInit(c: CameraStateLike): MockCameraInit {
  return {
    flightId: c.flightId,
    lifecycle: c.lifecycle as CameraLifecycle | undefined,
    kind: c.kind as CameraKind | undefined,
    crewLocation: c.crewLocation as CrewLocation | undefined,
    partName: c.partName as string | undefined,
    partTitle: c.partTitle as string | undefined,
    cameraName: c.cameraName as string | undefined,
    vesselName: c.vesselName as string | undefined,
    layers: c.layers as Layer[] | undefined,
    operatorLayers: c.operatorLayers as Layer[] | undefined,
    renderWidth: c.renderWidth as number | undefined,
    renderHeight: c.renderHeight as number | undefined,
    operatorWidth: c.operatorWidth as number | undefined,
    operatorHeight: c.operatorHeight as number | undefined,
    supportsZoom: c.supportsZoom as boolean | undefined,
    fov: c.fov as number | undefined,
    fovMin: c.fovMin as number | undefined,
    fovMax: c.fovMax as number | undefined,
    supportsPan: c.supportsPan as boolean | undefined,
    panYaw: c.panYaw as number | undefined,
    panPitch: c.panPitch as number | undefined,
    panYawMin: c.panYawMin as number | undefined,
    panYawMax: c.panYawMax as number | undefined,
    panPitchMin: c.panPitchMin as number | undefined,
    panPitchMax: c.panPitchMax as number | undefined,
    encoderBitrateBps: c.encoderBitrateBps as number | undefined,
    targetBitrateBps: c.targetBitrateBps as number | undefined,
    degradeLevel: c.degradeLevel as number | undefined,
  };
}

// A fetch impl for the connect handshake: the SDK client's POST `/offer`
// → an SDP answer carrying the given flightIds, so the client opens a track for
// every camera it's about to learn about. `makeOfferResponse` is called per
// invocation because a `Response` body is single-use.
function kerbcastFetch(
  cameras: number[],
): (input: RequestInfo | URL) => Promise<Response> {
  return async () => MockSidecar.makeOfferResponse(cameras);
}

// ---------------------------------------------------------------------------
// Global ResizeObserver stub: jsdom doesn't ship one. The resize-observer
// describe block installs a controllable version in its own beforeEach; all
// other tests just need a no-op stub so the component mounts without error.
// ---------------------------------------------------------------------------

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

// ---------------------------------------------------------------------------
// Test setup / teardown
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockImplementation(kerbcastFetch([42]));
});

// Module-load registration happens ONCE, and this file's `clearRegistry()`
// below wipes it along with the data sources it is actually there to reset. So
// the definition is captured while it exists and put back before each test,
// which is what keeps `renderWidget`'s lookup working past the first case.
const CAMERA_FEED_DEF = getComponent("camera-feed");

beforeEach(() => {
  if (CAMERA_FEED_DEF) registerComponent(CAMERA_FEED_DEF);
});

afterEach(() => {
  // Unmount every rendered tree first so the widget is gone before disconnect()
  // fires (RTL auto-cleanup runs after this hook, too late for that ordering).
  for (const unmount of renderedTrees) unmount();
  renderedTrees.length = 0;
  // Disconnect tracked sources AFTER unmount so the widget is unmounted first.
  for (const ds of createdSources) ds.disconnect();
  createdSources.length = 0;
  clearActionHandlers(); // tests share one instanceId: handlers would leak
  clearRegistry(); // resets all registries: tests register their own instance
  clearUplinkHandles(); // resets the narrow uplink-handle registry too
  clearAugments(); // wipe any test augment so it never leaks into other suites
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Test fixture: builds and registers a KerbcastDataSource with a fake
// transport, connects it, opens the control channel, and pushes an initial
// camera snapshot. Defaults to a single active "Starboard Cam" (flightId 42)
// matching the original single-camera fixture; pass `cameras` for the
// multi-camera selection scenarios.
// ---------------------------------------------------------------------------

async function buildConnectedSource(
  cameras: CameraStateLike[] = [
    makeCamera({ flightId: 42, cameraName: "Starboard Cam" }),
  ],
): Promise<{ ds: KerbcastDataSource; sidecar: MockSidecar }> {
  const sidecar = new MockSidecar();
  for (const c of cameras) {
    sidecar.addCamera(toInit(c));
  }
  const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());

  registerUplinkHandle("kerbcast", ds);

  // Keep the /offer answer's `cameras` array in sync with the snapshot so the
  // client opens a track for every flightId it's about to learn about.
  vi.spyOn(globalThis, "fetch").mockImplementation(
    kerbcastFetch(cameras.map((c) => c.flightId)),
  );

  await act(async () => {
    await ds.connect();
  });

  // Complete the WebRTC handshake: open() fires the channel-open handler and
  // pushes hello + camera-snapshot (built from the cameras added above).
  await act(async () => {
    sidecar.open();
    sidecar.setConnectionState("connected");
  });

  createdSources.push(ds);
  return { ds, sidecar };
}

/** Gives the page a browser that can delay video on the receiver. Undo with `vi.unstubAllGlobals`. */
function allowReceiverDelay(ds: KerbcastDataSource): void {
  vi.stubGlobal("RTCRtpScriptTransform", class {});
  vi.stubGlobal(
    "Worker",
    class {
      onmessage = null;
      postMessage() {}
    },
  );
  Object.defineProperty(ds.getClient(), "encodedTransformPath", {
    configurable: true,
    get: () => "script",
  });
}

/**
 * Holds a camera's handle on a stand-in stream for the rest of the test. jsdom
 * makes no tracks, so the slot binding that follows a mount would otherwise
 * report none and replace it.
 */
function holdStream(
  ds: KerbcastDataSource,
  flightId: number,
  id: string,
): MediaStream {
  const stream = {
    id,
    getTracks: () => [],
    getVideoTracks: () => [],
  } as unknown as MediaStream;
  const handle = ds.getClient().camera(flightId);
  Object.defineProperty(handle, "mediaStream", {
    configurable: true,
    get: () => stream,
  });
  const on = handle.on.bind(handle);
  vi.spyOn(handle, "on").mockImplementation(((
    event: Parameters<typeof on>[0],
    cb: Parameters<typeof on>[1],
  ) => (event === "stream" ? () => {} : on(event, cb))) as typeof on);
  return stream;
}

// ---------------------------------------------------------------------------
// Camera selection: picker, Next/Previous, serial actions, empty/status
// ---------------------------------------------------------------------------

describe("CameraFeed: camera selection", () => {
  const TWO_CAMERAS = [
    makeCamera({
      flightId: 42,
      cameraName: "Starboard Cam",
      vesselName: "Kerbal X",
    }),
    makeCamera({
      flightId: 43,
      cameraName: "Nose Cam",
      vesselName: "Kerbal X",
    }),
    makeCamera({
      flightId: 44,
      cameraName: "Tail Cam",
      vesselName: "Kerbal X",
    }),
  ];

  it("excludes kerbal face cameras from the picker (facecam kind separation)", async () => {
    // Kerbal face cams get their own crew surfaces (CrewStatus's avatar
    // augment, eventually a dedicated facecam wall) and should never also show
    // up in this general part-camera picker and auto-latch.
    await buildConnectedSource([
      ...TWO_CAMERAS,
      makeCamera({
        flightId: 99,
        kind: "kerbal",
        cameraName: "Jebediah Kerman",
        vesselName: "Kerbal X",
      }),
    ]);

    renderFeed({ flightId: null });

    fireEvent.click(screen.getByRole("button", { name: /starboard cam/i }));
    const labels = screen
      .getAllByRole("menuitemradio")
      .map((item) => item.textContent);
    expect(labels).toEqual([
      "Starboard Cam (Kerbal X)",
      "Nose Cam (Kerbal X)",
      "Tail Cam (Kerbal X)",
    ]);
  });

  it("lists a launchpad command camera by its name beside the part cameras", async () => {
    await buildConnectedSource([
      ...TWO_CAMERAS,
      makeCamera({
        flightId: 90,
        kind: "command",
        cameraName: "Launchpad camera",
        vesselName: "Kerbal X",
        commandCentre: {
          stationId: "ground:LaunchPad",
          nodeName: "LaunchPad",
          displayName: "Launchpad",
          body: "Kerbin",
          latitude: -0.0972,
          longitude: -74.5577,
          altitude: 75,
          targetPersistentId: 0,
        },
      }),
    ]);

    renderFeed({ flightId: null });

    fireEvent.click(screen.getByRole("button", { name: /starboard cam/i }));
    const labels = screen
      .getAllByRole("menuitemradio")
      .map((item) => item.textContent);
    expect(labels).toEqual([
      "Starboard Cam (Kerbal X)",
      "Nose Cam (Kerbal X)",
      "Tail Cam (Kerbal X)",
      "Launchpad camera (Kerbal X)",
    ]);
  });

  describe("a command camera is never chosen by the feed itself", () => {
    const COMMAND_CAMERA = makeCamera({
      flightId: 90,
      kind: "command",
      cameraName: "Launchpad camera",
      vesselName: "Kerbal X",
    });

    it("shows the first part camera when the command camera is registered first", async () => {
      await buildConnectedSource([COMMAND_CAMERA, ...TWO_CAMERAS]);

      renderFeed({ flightId: null });

      expect(screen.getByRole("heading", { name: "Starboard Cam" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /starboard cam/i }));
      const labels = screen
        .getAllByRole("menuitemradio")
        .map((item) => item.textContent);
      expect(labels.at(-1)).toBe("Launchpad camera (Kerbal X)");
    });

    it("shows no camera when the command camera is the only live one", async () => {
      await buildConnectedSource([COMMAND_CAMERA]);

      renderFeed({ flightId: null });

      expect(document.querySelector("video")).toBeNull();
      expect(screen.queryByRole("heading", { name: "Launchpad camera" })).toBeNull();
    });

    it("shows the command camera once it is picked", async () => {
      await buildConnectedSource([COMMAND_CAMERA, ...TWO_CAMERAS]);

      renderFeed({ flightId: 90 });

      expect(screen.getByRole("heading", { name: "Launchpad camera" })).toBeTruthy();
    });

    it("steps onto the command camera with the next button", async () => {
      await buildConnectedSource([COMMAND_CAMERA, ...TWO_CAMERAS]);

      renderStatefulFeed({ flightId: 44 });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
      });

      expect(screen.getByRole("heading", { name: "Launchpad camera" })).toBeTruthy();
    });
  });

  it("lists a camera of a kind it does not know, since kinds are open-ended", async () => {
    await buildConnectedSource([
      ...TWO_CAMERAS,
      makeCamera({
        flightId: 91,
        kind: "orbital-relay",
        cameraName: "Some other camera",
        vesselName: "Kerbal X",
      }),
    ]);

    renderFeed({ flightId: null });

    fireEvent.click(screen.getByRole("button", { name: /starboard cam/i }));
    expect(
      screen
        .getAllByRole("menuitemradio")
        .map((item) => item.textContent),
    ).toContain("Some other camera (Kerbal X)");
  });

  it("lists a ground-station camera from the sidecar registry beside the part cameras", async () => {
    await buildConnectedSource([
      ...TWO_CAMERAS,
      makeCamera({
        flightId: 92,
        kind: "groundStation",
        cameraName: "Tracking Station",
        vesselName: "Kerbal X",
      }),
    ]);

    renderFeed({ flightId: null });

    fireEvent.click(screen.getByRole("button", { name: /starboard cam/i }));
    expect(
      screen
        .getAllByRole("menuitemradio")
        .map((item) => item.textContent),
    ).toContain("Tracking Station (Kerbal X)");
  });

  it("lists every available camera in the menu", async () => {
    await buildConnectedSource(TWO_CAMERAS);

    renderFeed({ flightId: null });

    // The title is the menu trigger; open it to reveal the camera list.
    fireEvent.click(screen.getByRole("button", { name: /starboard cam/i }));

    const labels = screen
      .getAllByRole("menuitemradio")
      .map((item) => item.textContent);
    expect(labels).toEqual([
      "Starboard Cam (Kerbal X)",
      "Nose Cam (Kerbal X)",
      "Tail Cam (Kerbal X)",
    ]);
  });

  describe("picker order with destroyed cameras", () => {
    const MIXED = [
      makeCamera({
        flightId: 41,
        cameraName: "Booster Cam 1",
        vesselName: "Kerbal X",
        lifecycle: "destroyed",
      }),
      makeCamera({
        flightId: 42,
        cameraName: "Probe Nose",
        vesselName: "Wave Probe",
      }),
      makeCamera({
        flightId: 43,
        cameraName: "Starboard Cam",
        vesselName: "Kerbal X",
      }),
      makeCamera({
        flightId: 44,
        cameraName: "Booster Cam 2",
        vesselName: "Kerbal X",
        lifecycle: "destroyed",
      }),
      makeCamera({
        flightId: 45,
        cameraName: "Probe Aft",
        vesselName: "Wave Probe",
      }),
    ];

    function menuLabels(): Array<string | null> {
      return screen
        .getAllByRole("menuitemradio")
        .map((item) => item.textContent);
    }

    it("lists live cameras grouped by craft and leaves unselected lost ones out", async () => {
      await buildConnectedSource(MIXED);
      renderFeed({ flightId: 43 });

      fireEvent.click(screen.getByRole("button", { name: /starboard cam/i }));

      expect(menuLabels()).toEqual([
        "Starboard Cam (Kerbal X)",
        "Probe Nose (Wave Probe)",
        "Probe Aft (Wave Probe)",
      ]);
    });

    it("keeps a selected lost camera at the end under SIGNAL LOST", async () => {
      await buildConnectedSource(MIXED);
      renderFeed({ flightId: 41 });

      fireEvent.click(screen.getByRole("button", { name: /booster cam 1/i }));

      expect(menuLabels()).toEqual([
        "Starboard Cam (Kerbal X)",
        "Probe Nose (Wave Probe)",
        "Probe Aft (Wave Probe)",
        "Booster Cam 1 (Kerbal X) - signal lost",
      ]);
      expect(screen.getByRole("status", { name: "Signal lost" })).toBeTruthy();
    });

    it("collapses the other lost cameras into one section that selects them", async () => {
      await buildConnectedSource(MIXED);
      renderStatefulFeed({ flightId: 43 });

      fireEvent.click(screen.getByRole("button", { name: /2 signal lost/i }));
      const lost = screen
        .getAllByRole("menuitem")
        .map((item) => item.textContent);
      expect(lost).toEqual([
        "Booster Cam 1 (Kerbal X)",
        "Booster Cam 2 (Kerbal X)",
      ]);

      fireEvent.click(
        screen.getByRole("menuitem", { name: /booster cam 2/i }),
      );

      expect(screen.getByRole("status", { name: "Signal lost" })).toBeTruthy();
      expect(
        screen.getByRole("heading", { name: "Booster Cam 2" }),
      ).toBeTruthy();
      // The picked one is now the held camera, so only the other stays folded.
      expect(screen.getByRole("button", { name: /1 signal lost/i })).toBeTruthy();
    });

    it("shows no lost section when every camera is live", async () => {
      await buildConnectedSource([MIXED[1], MIXED[2]]);
      renderFeed({ flightId: 43 });

      expect(screen.queryByRole("button", { name: /signal lost/i })).toBeNull();
    });

    it("still lists lost cameras when no camera is live", async () => {
      await buildConnectedSource([MIXED[0], MIXED[3]]);
      renderFeed({ flightId: null });

      fireEvent.click(screen.getByRole("button", { name: /booster cam 1/i }));

      expect(menuLabels()).toEqual([
        "Booster Cam 1 (Kerbal X) - signal lost",
        "Booster Cam 2 (Kerbal X) - signal lost",
      ]);
    });
  });

  it("disambiguates same-named cameras (e.g. docking ports) by part title", async () => {
    // Hullcam names every docking-port camera "NavCam", colliding with the
    // dedicated NavCam. The colliding pair gets its part title appended; the
    // non-colliding camera (and the NavCam whose title equals its name) stay
    // plain.
    await buildConnectedSource([
      makeCamera({
        flightId: 42,
        cameraName: "NavCam",
        vesselName: "Kerbal X",
        partTitle: "NavCam",
      }),
      makeCamera({
        flightId: 43,
        cameraName: "NavCam",
        vesselName: "Kerbal X",
        partTitle: "Clamp-O-Tron Docking Port Jr.",
      }),
      makeCamera({
        flightId: 44,
        cameraName: "Tail Cam",
        vesselName: "Kerbal X",
        partTitle: "Some Other Part",
      }),
    ]);

    renderFeed({ flightId: null });

    fireEvent.click(screen.getByRole("button", { name: /navcam/i }));
    const labels = screen
      .getAllByRole("menuitemradio")
      .map((item) => item.textContent);
    expect(labels).toEqual([
      "NavCam (Kerbal X)",
      "NavCam - Clamp-O-Tron Docking Port Jr. (Kerbal X)",
      "Tail Cam (Kerbal X)",
    ]);
  });

  it("auto-selects the first available camera when flightId is null", async () => {
    await buildConnectedSource(TWO_CAMERAS);

    renderFeed({ flightId: null });

    // Title reflects the first camera; the menu marks it as the checked item.
    expect(screen.getByRole("heading", { name: "Starboard Cam" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /starboard cam/i }));
    const checked = screen.getByRole("menuitemradio", { checked: true });
    expect(checked.textContent).toBe("Starboard Cam (Kerbal X)");
  });

  it("honours an explicitly-configured non-top camera", async () => {
    await buildConnectedSource(TWO_CAMERAS);

    // flightId 44 is the THIRD camera, not the top of the list.
    renderFeed({ flightId: 44 });

    expect(screen.getByRole("heading", { name: "Tail Cam" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /tail cam/i }));
    const checked = screen.getByRole("menuitemradio", { checked: true });
    expect(checked.textContent).toBe("Tail Cam (Kerbal X)");
  });

  it("selecting a different camera in the menu persists the choice and switches", async () => {
    await buildConnectedSource(TWO_CAMERAS);

    renderStatefulFeed({ flightId: 42 });

    expect(screen.getByRole("heading", { name: "Starboard Cam" })).toBeTruthy();

    // Open the menu and pick a different camera.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /starboard cam/i }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitemradio", { name: /nose cam/i }));
    });

    // Stateful harness persisted the new flightId → widget re-rendered.
    expect(screen.getByRole("heading", { name: "Nose Cam" })).toBeTruthy();
    // Selecting a camera closes the menu.
    expect(screen.queryByRole("menu")).toBeNull();

    // Re-open: the menu now marks the newly-chosen camera as checked.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /nose cam/i }));
    });
    expect(
      screen.getByRole("menuitemradio", { checked: true }).textContent,
    ).toBe("Nose Cam (Kerbal X)");
  });

  it("Next button advances to the next camera and wraps round", async () => {
    await buildConnectedSource(TWO_CAMERAS);

    renderStatefulFeed({ flightId: 42 });

    const next = screen.getByRole("button", { name: /next camera/i });

    await act(async () => {
      fireEvent.click(next);
    });
    expect(screen.getByRole("heading", { name: "Nose Cam" })).toBeTruthy();

    await act(async () => {
      fireEvent.click(next);
    });
    expect(screen.getByRole("heading", { name: "Tail Cam" })).toBeTruthy();

    // Wrap: third → first.
    await act(async () => {
      fireEvent.click(next);
    });
    expect(screen.getByRole("heading", { name: "Starboard Cam" })).toBeTruthy();
  });

  it("Next button clears the previous camera's picture until the new stream binds", async () => {
    const { ds } = await buildConnectedSource(TWO_CAMERAS);
    const previous = holdStream(ds, 42, "previous-camera");

    const { container } = renderStatefulFeed({ flightId: 42 });
    await act(async () => {});
    const video = container.querySelector("video") as HTMLVideoElement;
    expect(video.srcObject).toBe(previous);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
    });

    expect(video.srcObject).toBeNull();
  });

  it("keeps the picture of a camera whose stream is already up when the tile mounts", async () => {
    const { ds } = await buildConnectedSource([
      makeCamera({ flightId: 77, cameraName: "Hull Cam" }),
    ]);
    const live = holdStream(ds, 77, "hull-camera");

    const { container } = renderStatefulFeed({ flightId: 77 });
    await act(async () => {});

    const video = container.querySelector("video") as HTMLVideoElement;
    expect(video.srcObject).toBe(live);
  });

  describe("stale badges on a new stream", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    /* What Kerbcast's handle reports as its video arrives and stops, which jsdom never does. */
    interface Arrival {
      _setHasSource(has: boolean): void;
      _setStalled(stalled: boolean): void;
    }

    async function newStream() {
      const { ds } = await buildConnectedSource(TWO_CAMERAS);
      vi.useFakeTimers();
      const view = renderStatefulFeed({ flightId: 42 });
      await act(async () => {});
      const handle = ds.getClient().camera(42) as unknown as Arrival;
      await act(async () => {
        handle._setHasSource(true);
        handle._setStalled(true);
      });
      const wait = (ms: number) =>
        act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });
      const header = () => within(view.container).queryByText("STALE");
      const onPicture = () => screen.queryByRole("status", { name: "Feed stale" });
      return { handle, wait, header, onPicture };
    }

    it("does not call a camera stale before its first picture has arrived", async () => {
      const { wait, header, onPicture } = await newStream();

      expect(onPicture()).toBeNull();
      await wait(3000);
      expect(onPicture()).toBeNull();
      expect(header()).toBeNull();
    });

    /* A camera that was shown before can still hold its earlier video, stopped,
       when it is selected again, and reports nothing as the tile takes it up. */
    it("does not call a camera stale the moment it is selected again", async () => {
      const { ds } = await buildConnectedSource(TWO_CAMERAS);
      const handle = ds.getClient().camera(42) as unknown as Arrival;
      await act(async () => {
        handle._setHasSource(true);
        handle._setStalled(true);
      });
      vi.useFakeTimers();
      renderStatefulFeed({ flightId: 42 });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });

      expect(screen.queryByRole("status", { name: "Feed stale" })).toBeNull();
    });

    it("does not say there is no video while a camera just selected gets its picture", async () => {
      const stream = setupStreamFixture();
      await buildConnectedSource(TWO_CAMERAS);
      vi.useFakeTimers();
      renderStatefulFeed({ flightId: 42 }, stream);
      await act(async () => {
        stream.emit("kerbcast.cameras", [{ cameraId: 42, vesselId: "v" }]);
      });
      const wait = (ms: number) =>
        act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });

      await wait(1000);
      expect(screen.queryByText("KERBCAST: NO VIDEO")).toBeNull();
      await wait(2000);
      expect(screen.getByText("KERBCAST: NO VIDEO")).toBeTruthy();
    });

    it("does not call a picture stale for a pause shorter than the header badge waits for", async () => {
      const { handle, wait, header, onPicture } = await newStream();
      videoPlays();
      await act(async () => {
        (handle as unknown as { _setOutput(stream: MediaStream): void })._setOutput({ getTracks: () => [], getVideoTracks: () => [] } as unknown as MediaStream);
        handle._setStalled(false);
      });

      for (let pause = 0; pause < 3; pause++) {
        await act(async () => handle._setStalled(true));
        await wait(STALLED_AFTER_MS - 1);
        expect(onPicture()).toBeNull();
        expect(header()).toBeNull();
        await act(async () => handle._setStalled(false));
        await wait(500);
      }

      await act(async () => handle._setStalled(true));
      await wait(STALLED_AFTER_MS);
      expect(onPicture()).not.toBeNull();
      expect(header()).not.toBeNull();
    });

    it("calls a camera stale once a picture that had arrived stops", async () => {
      const { handle, wait, header, onPicture } = await newStream();

      videoPlays();
      await act(async () => {
        (handle as unknown as { _setOutput(stream: MediaStream): void })._setOutput({ getTracks: () => [], getVideoTracks: () => [] } as unknown as MediaStream);
        handle._setStalled(false);
      });
      await wait(1000);
      await act(async () => handle._setStalled(true));
      await wait(3000);
      expect(onPicture()).not.toBeNull();
      expect(header()).not.toBeNull();
    });
  });

  describe("the wait for a camera's first picture", () => {
    afterEach(async () => {
      await act(async () => noteHistoryFrame(42, null));
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    /* Kerbcast's handle, driven in the order it reports a source: attached, its output set, no frame yet, then one. */
    interface Arrival {
      _setHasSource(has: boolean): void;
      _setOutput(stream: MediaStream | null): void;
      _setStalled(stalled: boolean): void;
    }
    const output = {
      getTracks: () => [],
      getVideoTracks: () => [],
    } as unknown as MediaStream;

    async function mounted(stream?: StreamFixture, flightId: number | null = 42) {
      const { ds, sidecar } = await buildConnectedSource(TWO_CAMERAS);
      if (stream) {
        allowReceiverDelay(ds);
      }
      vi.useFakeTimers();
      const view = renderStatefulFeed({ flightId }, stream);
      await act(async () => {});
      if (stream) {
        await act(async () => {
          stream.emit("kerbcast.cameras", [{ cameraId: 42 }, { cameraId: 43 }]);
          emitComms(stream, { signalStrength: 1, connected: true, signalDelay: 0 });
          await vi.advanceTimersByTimeAsync(50);
        });
      }
      const arrival = (flightId: number) =>
        ds.getClient().camera(flightId) as unknown as Arrival;
      const attach = (flightId: number) =>
        act(async () => {
          arrival(flightId)._setHasSource(true);
          arrival(flightId)._setStalled(false);
          arrival(flightId)._setOutput(output);
        });
      const stalled = async (flightId: number, is: boolean) => {
        await act(async () => arrival(flightId)._setStalled(is));
        /* A stall ends with frames, which take a moment to be seen. */
        if (!is) await act(async () => void (await vi.advanceTimersByTimeAsync(250)));
      };
      const wait = (ms: number) =>
        act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });
      const staticDrawn = () =>
        view.container.querySelector("[data-kc-lost-signal]") !== null;
      const record = (undrawn: "near-terrain" | "withheld" | "no-record" | null) =>
        act(async () =>
          noteHistoryFrame(42, { fromRecord: true, undrawn, heldSeconds: null }),
        );
      const mark = () => view.container.querySelector("[data-kc-history-mark]");
      return { ds, sidecar, view, attach, stalled, wait, staticDrawn, record, mark };
    }

    describe("with telemetry late", () => {
      /* Kerbcast's clock is sent once a second, well ahead of the telemetry on this screen. */
      async function late() {
        const tile = await mounted(setupStreamFixture());
        const lasts = async (seconds: number) => {
          for (let second = 0; second < seconds; second += 1) {
            await act(async () =>
              tile.sidecar.fireSettingsState({
                throttleMainScreen: false,
                captureUt: 1_000_000_000,
                captureEpoch: 1,
                timeWarpRate: 1,
              }),
            );
            await tile.wait(1000);
          }
        };
        const words = () => screen.queryByText(/TELEMETRY .* LATE/);
        return { ...tile, lasts, words };
      }

      it("is on static behind the words before the first picture", async () => {
        const { ds, stalled, lasts, words, staticDrawn } = await late();
        await act(async () => {
          const handle = ds.getClient().camera(42) as unknown as Arrival;
          handle._setHasSource(true);
          handle._setOutput(output);
        });
        await stalled(42, true);
        await lasts(8);

        expect(words()).not.toBeNull();
        expect(staticDrawn()).toBe(true);
      });

      it("is on static when a shown picture's video is replaced by one with no frame", async () => {
        const { ds, attach, stalled, lasts, words, staticDrawn } = await late();
        videoPlays();
        await attach(42);
        await lasts(6);
        expect(staticDrawn()).toBe(false);

        await act(async () => {
          const handle = ds.getClient().camera(42) as unknown as Arrival;
          handle._setHasSource(false);
          handle._setHasSource(true);
          handle._setOutput({ getTracks: () => [], getVideoTracks: () => [] } as unknown as MediaStream);
        });
        await stalled(42, true);
        await lasts(5);

        expect(words()).not.toBeNull();
        expect(staticDrawn()).toBe(true);
      });
    });

    describe("a shown picture whose video is emptied while the feed is stalled", () => {
      const media = (container: HTMLElement, type: string) =>
        act(async () => {
          container.querySelector("video")?.dispatchEvent(new Event(type));
        });

      it("holds the last still until the new video has a frame", async () => {
        const tile = await firstPicture();
        const { container } = tile.view;
        const still = () => container.querySelector("[data-kc-held-frame]") !== null;
        copyableVideo(container);
        await tile.arrives(42);
        await tile.wait(3000);
        await tile.stalled(42, true);
        await tile.wait(3000);
        expect(still()).toBe(false);

        await media(container, "emptied");
        expect(still()).toBe(true);
        expect(tile.staticDrawn()).toBe(false);

        await media(container, "loadeddata");
        expect(still()).toBe(false);
      });

      it("is on static where no still was kept", async () => {
        const tile = await firstPicture();
        const { container } = tile.view;
        await tile.arrives(42);
        await tile.wait(3000);
        await tile.stalled(42, true);
        await tile.wait(3000);

        await media(container, "emptied");
        expect(tile.staticDrawn()).toBe(true);

        await media(container, "loadeddata");
        expect(tile.staticDrawn()).toBe(false);
      });
    });

    describe("signal delay switched on over a playing picture", () => {
      const DELAY = 37.5;

      /* The browser empties the video at the switch, and the first delayed frame is one whole delay behind it. */
      async function switchedOn({ still }: { still: boolean }) {
        const stream = setupStreamFixture();
        const tile = await mounted(stream);
        const { container } = tile.view;
        const passes = async (seconds: number) => {
          for (let second = 0; second < seconds; second += 1) {
            await act(async () => {
              stream.wall.advanceBy(1);
              stream.store.beginFrame();
              await vi.advanceTimersByTimeAsync(1000);
            });
          }
        };
        if (still) copyableVideo(container);
        await act(async () => {
          stream.wall.advanceBy(1000);
          stream.emit("comms.delay", { oneWaySeconds: 0 }, { validAt: 1000, deliveredAt: 1000 });
        });
        await tile.attach(42);
        await tile.stalled(42, true);
        await tile.stalled(42, false);
        await passes(3);
        expect(tile.staticDrawn()).toBe(false);

        const media = (type: string) =>
          act(async () => void container.querySelector("video")?.dispatchEvent(new Event(type)));
        await act(async () => {
          const now = stream.wall.now();
          stream.emit("comms.delay", { oneWaySeconds: DELAY }, { validAt: now, deliveredAt: now });
        });
        await media("emptied");
        const shows = () => ({
          still: container.querySelector("[data-kc-held-frame]") !== null,
          static: tile.staticDrawn(),
          words: /NO SIGNAL|NO LINK|STALLED|STALE/.exec(container.textContent ?? "")?.[0] ?? null,
        });
        return { tile, passes, media, shows };
      }

      it("holds the last picture for the whole delay with no words, then plays on", async () => {
        const { tile, passes, media, shows } = await switchedOn({ still: true });
        const held = { still: true, static: false, words: null };
        expect(shows()).toEqual(held);
        await passes(3);
        expect(shows()).toEqual(held);
        await tile.stalled(42, true);
        await passes(35);
        expect(shows()).toEqual(held);

        await media("loadeddata");
        await tile.stalled(42, false);
        expect(shows()).toEqual({ still: false, static: false, words: null });
      });

      it("is on static with no words where no still was kept, never black", async () => {
        const { tile, passes, shows } = await switchedOn({ still: false });
        await tile.stalled(42, true);
        await passes(20);
        expect(shows()).toEqual({ still: false, static: true, words: null });
      });

      it("says the video has stalled once the delay is long past with no picture", async () => {
        const { tile, passes, shows } = await switchedOn({ still: true });
        await tile.stalled(42, true);
        await passes(DELAY + 10);
        expect(shows()).toMatchObject({ still: true, static: false });
        expect(shows().words).not.toBeNull();
      });
    });

    /* A <video> jsdom can be made to copy from, so the tile holds a last picture. */
    function copyableVideo(container: HTMLElement) {
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
        (() => ({
          drawImage: () => {},
          createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData: () => {},
        })) as never,
      );
      const video = container.querySelector("video") as HTMLVideoElement;
      for (const [name, value] of [["readyState", 4], ["videoWidth", 64], ["videoHeight", 64]] as const) {
        Object.defineProperty(video, name, { value, configurable: true });
      }
    }

    /* What the tile has over the picture while there is none to show: static, never a held copy or bare black. */
    const blackShows = (container: HTMLElement) =>
      container.querySelector("[data-kc-held-frame]") !== null;

    async function firstPicture() {
      const tile = await mounted(setupStreamFixture());
      const staticOnly = () => {
        expect(tile.staticDrawn()).toBe(true);
        expect(blackShows(tile.view.container)).toBe(false);
      };
      const arrives = async (flightId: number) => {
        await tile.attach(flightId);
        await tile.stalled(flightId, true);
        await tile.stalled(flightId, false);
      };
      return { ...tile, staticOnly, arrives };
    }

    /* The element's frame callbacks, and stamps arriving on the control channel: `present` puts one frame on screen. */
    function presentedFrames(tile: Awaited<ReturnType<typeof firstPicture>>) {
      const video = tile.view.container.querySelector("video") as HTMLVideoElement;
      /* The feed's other watchers ask for frames too, so each callback is kept. */
      const waiting = new Map<number, (now: number, metadata: object) => void>();
      let asked = 0;
      Object.assign(video, {
        requestVideoFrameCallback: (cb: (now: number, metadata: object) => void) => {
          waiting.set(++asked, cb);
          return asked;
        },
        cancelVideoFrameCallback: (handle: number) => {
          waiting.delete(handle);
        },
      });
      const message = (type: string, content: object) =>
        act(async () => {
          (tile.ds as unknown as { observeSlotMessage(m: object): void }).observeSlotMessage({
            type,
            content,
          });
        });
      const bind = (mid: string, flightId: number) => message("slot-map", { mid, flightId });
      const stamp = (rtpTimestamp: number, undrawn?: "nearTerrain", flightId = 42) =>
        act(async () => {
          (tile.ds as unknown as { observeSlotMessage(m: object): void }).observeSlotMessage({
            type: "frame-stamp",
            content: {
              flightId,
              rtpTimestamp,
              captureUt: rtpTimestamp / 90_000,
              captureEpoch: 0,
              ...(undrawn ? { undrawnReason: undrawn } : {}),
            },
          });
        });
      /* A frame as Kerbcast stamps it, at an instant and restart count of its own. */
      const stampAt = (
        rtpTimestamp: number,
        captureUt: number,
        fields: { restartCounter?: number; captureEpoch?: number; undrawnReason?: string; fromRecord?: boolean } = {},
      ) => message("frame-stamp", { flightId: 42, rtpTimestamp, captureUt, captureEpoch: 0, ...fields });
      const present = (metadata: { rtpTimestamp?: number }) =>
        act(async () => {
          const due = [...waiting.values()];
          waiting.clear();
          for (const cb of due) cb(performance.now(), metadata);
        });
      return { bind, stamp, stampAt, present, message };
    }

    describe("the first picture after the link or the power was lost", () => {
      const LOST_UT = 1000;
      /* A frame every 40 ms of game time, on timestamps that never go back. */
      const TICKS = 3600;

      /* A feed with a picture on screen at LOST_UT - 1, whose telemetry and stamps the test dates. */
      async function flying() {
        const stream = setupStreamFixture();
        const tile = await mounted(stream);
        const frames = presentedFrames(tile as Awaited<ReturnType<typeof firstPicture>>);
        const link = (connected: boolean, ut: number, timelineEpoch = 0) =>
          act(async () => {
            stream.emit("comms.link", { connected }, { validAt: ut, deliveredAt: ut, timelineEpoch });
            stream.store.beginFrame();
          });
        const charge = (current: number, ut: number) =>
          act(async () => {
            const at = { validAt: ut, deliveredAt: ut };
            stream.emit("vessel.identity", { name: "Kerbal X" }, at);
            stream.emit(
              "vessel.resources",
              { resources: { ElectricCharge: { current, max: 100, active: true } } },
              at,
            );
            stream.store.beginFrame();
          });
        let rtp = 9000;
        /* One frame dated `ut`, stamped and then on screen. */
        const frame = async (ut: number, fields: Parameters<typeof frames.stampAt>[2] = {}) => {
          rtp += TICKS;
          await frames.stampAt(rtp, ut, fields);
          await frames.present({ rtpTimestamp: rtp });
        };
        /* The game's clock on this screen moves on, with no reading of the link. */
        const clock = async (ut: number) => {
          const by = ut - stream.wall.now();
          if (by > 0) stream.wall.advanceBy(by);
          await act(async () => stream.store.beginFrame());
        };
        await clock(LOST_UT - 1);
        await link(true, LOST_UT - 1);
        await tile.attach(42);
        await frame(LOST_UT - 1);
        await tile.wait(PICTURE_TRAILS_STAMPS_MS * 2);
        await frame(LOST_UT - 0.9);
        expect(tile.staticDrawn()).toBe(false);
        /* A quickload back to `ut`: the mod says everything again on the new timeline. */
        const load = async (ut: number) => {
          await act(async () => {
            const at = { validAt: ut, deliveredAt: ut, timelineEpoch: 1 };
            stream.emit("kerbcast.cameras", [{ cameraId: 42 }, { cameraId: 43 }], at);
            stream.emit("comms.delay", { oneWaySeconds: 0 }, at);
          });
          await link(true, ut, 1);
          await tile.wait(50);
        };
        return { ...tile, stream, frames, link, charge, frame, clock, load };
      }

      it("keeps static through the frames Kerbcast held at the loss until one from after the return is on screen", async () => {
        const feed = await flying();
        const { link, frame, clock, wait, staticDrawn } = feed;

        await clock(LOST_UT);
        await link(false, LOST_UT);
        expect(staticDrawn()).toBe(true);
        /* Kerbcast's clock is pinned at the loss and it goes on sending that one picture, drawn. */
        const pinned = { restartCounter: 6, fromRecord: true };
        for (let i = 0; i < 10; i++) await frame(LOST_UT + 0.26, pinned);

        await clock(1800);
        await link(true, 1800);
        for (let i = 0; i < 15; i++) {
          await frame(LOST_UT + 0.26, pinned);
          await wait(100);
          expect(staticDrawn()).toBe(true);
        }

        /* The new run starts with the ground still being built, and only then has a picture. */
        const current = { restartCounter: 7, fromRecord: true };
        await clock(1803);
        for (let i = 0; i < 10; i++) {
          await frame(1800.31 + i / 25, { ...current, undrawnReason: "nearTerrain" });
          await wait(100);
          expect(staticDrawn()).toBe(true);
        }
        await frame(1801, current);
        expect(staticDrawn()).toBe(false);
      });

      it("lifts static after a short loss on the first frame from the return, with no restart", async () => {
        const { link, frame, clock, staticDrawn } = await flying();
        await clock(LOST_UT);
        await link(false, LOST_UT);
        await frame(1010);
        await clock(1060);
        await link(true, 1060);
        await frame(1059.96);
        expect(staticDrawn()).toBe(true);
        await frame(1060);
        expect(staticDrawn()).toBe(false);
      });

      it("does not let a frame it cannot identify lift static while the last stamp is from before the return", async () => {
        const { link, frames, clock, wait, staticDrawn } = await flying();
        await clock(LOST_UT);
        await link(false, LOST_UT);
        await frames.stampAt(900_000, LOST_UT + 0.26);
        await clock(1800);
        await link(true, 1800);
        for (let i = 0; i < 4; i++) {
          await frames.present({});
          await wait(PICTURE_TRAILS_STAMPS_MS);
        }
        expect(staticDrawn()).toBe(true);

        await frames.stampAt(903_600, 1800);
        await frames.present({});
        await wait(PICTURE_TRAILS_STAMPS_MS - 100);
        expect(staticDrawn()).toBe(true);
        await wait(200);
        expect(staticDrawn()).toBe(false);
      });

      it("lifts static on a presented frame alone where Kerbcast stamps no frames", async () => {
        const stream = setupStreamFixture();
        const tile = await mounted(stream);
        await act(async () =>
          (tile.ds as unknown as { observeSlotMessage(m: object): void }).observeSlotMessage({
            type: "hello",
            content: {},
          }),
        );
        const link = (connected: boolean) =>
          act(async () => {
            stream.emit("comms.link", { connected });
            await vi.advanceTimersByTimeAsync(50);
          });
        await tile.attach(42);
        const frames = presentedFrames(tile as Awaited<ReturnType<typeof firstPicture>>);
        await tile.stalled(42, true);
        await tile.stalled(42, false);
        await frames.present({});
        await tile.wait(PICTURE_TRAILS_STAMPS_MS + 100);
        expect(tile.staticDrawn()).toBe(false);

        await link(false);
        await link(true);
        expect(tile.staticDrawn()).toBe(true);
        await frames.present({});
        await tile.wait(PICTURE_TRAILS_STAMPS_MS + 100);
        expect(tile.staticDrawn()).toBe(false);
      });

      it("waits for a released stamp from the return where the browser reports no frames", async () => {
        const { view, link, frames, clock, wait, staticDrawn } = await flying();
        await clock(LOST_UT);
        await link(false, LOST_UT);
        await frames.stampAt(900_000, LOST_UT + 0.26);
        Object.assign(view.container.querySelector("video") as HTMLVideoElement, {
          requestVideoFrameCallback: undefined,
        });
        videoPlays();
        await clock(1800);
        await link(true, 1800);
        await wait(PICTURE_TRAILS_STAMPS_MS * 3);
        expect(staticDrawn()).toBe(true);
        await frames.stampAt(903_600, 1800);
        await wait(PICTURE_TRAILS_STAMPS_MS + 250);
        expect(staticDrawn()).toBe(false);
      });

      it("keeps static on another camera of the craft picked just after the return", async () => {
        const { link, frames, attach, clock, wait, staticDrawn } = await flying();
        await clock(LOST_UT);
        await link(false, LOST_UT);
        await clock(1800);
        await link(true, 1800);
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
        });
        await attach(43);
        const on43 = async (rtpTimestamp: number, captureUt: number) => {
          await frames.message("frame-stamp", {
            flightId: 43,
            rtpTimestamp,
            captureUt,
            captureEpoch: 0,
          });
          await frames.present({ rtpTimestamp });
          await frames.present({ rtpTimestamp });
        };
        await on43(1_800_000, LOST_UT + 0.26);
        /* Long enough for the feed to count as receiving, and for a frame that cannot be dated to have been taken. */
        await wait(PICTURE_TRAILS_STAMPS_MS * 2);
        await on43(1_801_800, LOST_UT + 0.26);
        await wait(PICTURE_TRAILS_STAMPS_MS * 2);
        expect(staticDrawn()).toBe(true);
        await on43(1_803_600, 1800.04);
        expect(staticDrawn()).toBe(false);
      });

      it("keeps static after the power returns until a frame from then is on screen", async () => {
        const { charge, frame, clock, staticDrawn } = await flying();
        await clock(LOST_UT);
        await charge(0, LOST_UT);
        expect(staticDrawn()).toBe(true);
        await frame(LOST_UT + 0.2);
        await clock(1100);
        await charge(40, 1100);
        await frame(LOST_UT + 0.2);
        expect(staticDrawn()).toBe(true);
        await frame(1100.04);
        expect(staticDrawn()).toBe(false);
      });

      it("keeps static through a switch to a craft in contact, until a frame from its own craft's return", async () => {
        const { stream, link, frame, clock, wait, staticDrawn } = await flying();
        const craft = (flown: "a" | "b", contact: CatalogContact, ut: number) =>
          act(async () => {
            const at = { validAt: ut, deliveredAt: ut };
            const cameraIds = flown === "a" ? [42, 43] : [];
            stream.emit("kerbcast.flownCraft", { vesselId: `vessel:${flown}`, cameraIds }, at);
            stream.emit(
              "kerbcast.cameras",
              cameraIds.map((cameraId) => ({ cameraId, vesselId: "vessel:a" })),
              at,
            );
            stream.emit("trackingStation.catalog", { entries: [{ vesselId: "a", contact }] }, at);
            stream.store.beginFrame();
          });
        await craft("a", CatalogContact.InContact, LOST_UT - 0.5);
        await clock(LOST_UT);
        await link(false, LOST_UT);
        await craft("a", CatalogContact.Silent, LOST_UT);
        await frame(LOST_UT + 0.26);

        await clock(1200);
        await craft("b", CatalogContact.Silent, 1200);
        await link(true, 1200);
        await frame(LOST_UT + 0.26);
        await wait(PICTURE_TRAILS_STAMPS_MS * 2);
        expect(staticDrawn()).toBe(true);

        await clock(1800);
        await craft("b", CatalogContact.InContact, 1800);
        await frame(LOST_UT + 0.26);
        await wait(PICTURE_TRAILS_STAMPS_MS * 2);
        await frame(LOST_UT + 0.26);
        expect(staticDrawn()).toBe(true);
        await frame(1800.04);
        expect(staticDrawn()).toBe(false);
      });

      it("keeps static after a quickload while the video still presents a frame from before it", async () => {
        const { load, frame, frames, wait, staticDrawn } = await flying();
        await load(500);
        expect(staticDrawn()).toBe(true);
        /* The element still holds the last picture, and presents it again as its stream comes back. */
        await frames.stampAt(500_000, 500.0, { captureEpoch: 1 });
        await frames.present({ rtpTimestamp: 9000 + 2 * TICKS });
        await wait(PICTURE_TRAILS_STAMPS_MS * 2);
        expect(staticDrawn()).toBe(true);
        await frame(500.04, { captureEpoch: 1 });
        expect(staticDrawn()).toBe(false);
      });

      it("draws no copy of the picture from before a quickload while the video has stalled", async () => {
        const { load, stalled, wait, staticDrawn, view } = await flying();
        copyableVideo(view.container);
        await wait(3000);
        await load(500);
        await stalled(42, true);
        await wait(10_000);
        expect(blackShows(view.container)).toBe(false);
        expect(staticDrawn()).toBe(true);
      });

      it("keeps the picture through a change of scene, which takes no time back", async () => {
        const { load, frame, clock, staticDrawn } = await flying();
        await clock(LOST_UT + 1);
        await load(LOST_UT + 1);
        expect(staticDrawn()).toBe(false);
        await frame(LOST_UT + 1, { captureEpoch: 1 });
        expect(staticDrawn()).toBe(false);
      });

      it("takes no frame of the abandoned timeline after a quickload during the loss", async () => {
        const { link, load, frame, clock, staticDrawn } = await flying();
        await clock(LOST_UT);
        await link(false, LOST_UT);
        await frame(LOST_UT + 0.26);
        await load(500);
        await frame(LOST_UT + 0.26);
        expect(staticDrawn()).toBe(true);
        await frame(500.04, { captureEpoch: 1 });
        expect(staticDrawn()).toBe(false);
      });

      it("shows the loaded game's picture when a quickload comes before the first picture after a return", async () => {
        const { link, load, frame, clock, staticDrawn } = await flying();
        await clock(LOST_UT);
        await link(false, LOST_UT);
        await clock(1800);
        await link(true, 1800);
        await frame(LOST_UT + 0.26);
        await load(500);
        await frame(LOST_UT + 0.26);
        expect(staticDrawn()).toBe(true);
        await frame(500.04, { captureEpoch: 1 });
        expect(staticDrawn()).toBe(false);
      });

      it("keeps static when the camera connection is made again during the loss", async () => {
        const { link, frame, frames, clock, wait, staticDrawn } = await flying();
        await clock(LOST_UT);
        await link(false, LOST_UT);
        await frames.message("hello", { frameStamps: true });
        await clock(1800);
        await link(true, 1800);
        await frames.present({});
        await wait(PICTURE_TRAILS_STAMPS_MS / 2);
        await frame(LOST_UT + 0.26);
        await wait(PICTURE_TRAILS_STAMPS_MS * 2);
        expect(staticDrawn()).toBe(true);
        await frame(1800.04);
        expect(staticDrawn()).toBe(false);
      });

      it("says nothing over the static for five seconds after a return, however long the loss was", async () => {
        const { link, stalled, clock, wait, staticDrawn } = await flying();
        await clock(LOST_UT);
        await link(false, LOST_UT);
        await wait(60_000);
        await clock(1800);
        await link(true, 1800);
        await stalled(42, true);
        await wait(4000);
        expect(staticDrawn()).toBe(true);
        expect(screen.queryByText(/VIDEO STALLED|CAMERA: WAITING|^STALE$/)).toBeNull();
      });
    });

    describe("a picture still settling onto a slow link", () => {
      async function settlingFeed() {
        const tile = await firstPicture();
        const link = { packets: 0, dead: false };
        vi.spyOn(tile.ds.getClient(), "inboundVideoStats").mockImplementation(async () => {
          if (!link.dead) link.packets += 10;
          return new Map([42, 43].map((id) => [id, { packetsReceived: link.packets }])) as never;
        });
        /* One clean moment of picture, then the frames stop again. */
        const frame = async (flightId = 42) => {
          await tile.stalled(flightId, false);
          await tile.wait(1000);
          expect(tile.staticDrawn()).toBe(false);
          await tile.stalled(flightId, true);
        };
        const stallWords = () => screen.queryAllByText(/VIDEO STALLED|^STALE$/);
        const waiting = () => screen.queryByText("CAMERA: WAITING");
        const firstFrameAfterLongWait = async () => {
          await tile.record("withheld");
          await tile.attach(42);
          await tile.stalled(42, true);
          await tile.wait(30_000);
          await tile.record(null);
          await frame();
        };
        return { ...tile, link, frame, stallWords, waiting, firstFrameAfterLongWait };
      }

      it("is on static, never VIDEO STALLED, while the first frames come 12 s apart, then plays", async () => {
        const feed = await settlingFeed();
        await feed.firstFrameAfterLongWait();

        for (let sparse = 0; sparse < 3; sparse++) {
          await feed.wait(3000);
          feed.staticOnly();
          expect(feed.stallWords()).toHaveLength(0);
          await feed.wait(5000);
          expect(feed.waiting()).toBeTruthy();
          expect(feed.stallWords()).toHaveLength(0);
          await feed.wait(4000);
          await feed.frame();
        }

        await feed.stalled(42, false);
        await feed.wait(1000);
        expect(feed.staticDrawn()).toBe(false);
        expect(feed.waiting()).toBeNull();
      });

      it("holds CAMERA: WAITING back until the static of a later stop has lasted", async () => {
        const feed = await settlingFeed();
        await feed.firstFrameAfterLongWait();
        await feed.wait(3000);
        feed.staticOnly();
        expect(feed.waiting()).toBeNull();
      });

      it("says VIDEO STALLED for a picture that ran 5 s clean and then stopped", async () => {
        const feed = await settlingFeed();
        await feed.arrives(42);
        await feed.wait(2000);
        expect(feed.staticDrawn()).toBe(false);
        await feed.wait(4000);
        await feed.stalled(42, true);
        await feed.wait(3000);
        expect(feed.stallWords().length).toBeGreaterThan(0);
        expect(feed.waiting()).toBeNull();
      });

      it("does not call packets that stop altogether a wait", async () => {
        const feed = await settlingFeed();
        await feed.firstFrameAfterLongWait();
        feed.link.dead = true;
        await feed.wait(8000);
        expect(feed.waiting()).toBeNull();
        expect(screen.getByText(/NOTHING FROM KERBCAST|NOT SENDING VIDEO/)).toBeTruthy();
      });

      it("says VIDEO STALLED on a link still bad 90 s after the first frame", async () => {
        const feed = await settlingFeed();
        await feed.firstFrameAfterLongWait();
        for (let waited = 0; waited < 80; waited += 10) {
          await feed.wait(9000);
          expect(feed.stallWords()).toHaveLength(0);
          await feed.frame();
        }
        await feed.wait(15_000);
        expect(screen.getByText("VIDEO STALLED")).toBeTruthy();
      });

      it("says VIDEO STALLED when packets arrive for 90 s and no frame ever decodes", async () => {
        const feed = await settlingFeed();
        await feed.attach(42);
        await feed.stalled(42, true);
        await feed.wait(3000);
        await feed.wait(60_000);
        expect(feed.waiting()).toBeTruthy();
        expect(feed.stallWords()).toHaveLength(0);
        await feed.wait(30_000);
        expect(screen.getByText("VIDEO STALLED")).toBeTruthy();
        expect(feed.waiting()).toBeNull();
      });

      it("keeps CAMERA: WAITING however long undrawn frames go on decoding", async () => {
        const feed = await settlingFeed();
        await feed.record("withheld");
        await feed.attach(42);
        await feed.wait(200_000);
        feed.staticOnly();
        expect(feed.waiting()).toBeTruthy();
        expect(feed.stallWords()).toHaveLength(0);
      });

      /* Stamps as Kerbcast sends them through a wait, for instants the screen has not reached. */
      async function stamps(
        feed: Awaited<ReturnType<typeof settlingFeed>>,
        seconds: number,
        undrawn: "noRecord" | "withheld" | null,
      ) {
        for (let sent = 0; sent < seconds; sent += 4) {
          await act(async () => {
            (feed.ds as unknown as { observeSlotMessage(m: object): void }).observeSlotMessage({
              type: "frame-stamp",
              content: {
                flightId: 42,
                rtpTimestamp: 90_000 * (1_000_000 + sent),
                captureUt: 1_000_000 + sent,
                captureEpoch: 0,
                ...(undrawn ? { undrawnReason: undrawn } : {}),
              },
            });
          });
          await feed.wait(4000);
        }
      }
      const staleBadge = () => screen.queryByRole("status", { name: "Feed stale" });

      it("shows CAMERA: WAITING and no badge through 18 minutes of undrawn stamps with nothing decoded", async () => {
        const feed = await settlingFeed();
        await feed.attach(42);
        await feed.stalled(42, true);
        await stamps(feed, 18 * 60, "withheld");
        feed.staticOnly();
        expect(feed.waiting()).toBeTruthy();
        expect(feed.stallWords()).toHaveLength(0);
        expect(staleBadge()).toBeNull();
      }, 60_000);

      it("says VIDEO STALLED after 90 s of drawn stamps with nothing decoded, counted from the first of them", async () => {
        const feed = await settlingFeed();
        await feed.attach(42);
        await feed.stalled(42, true);
        await stamps(feed, 120, "noRecord");
        await stamps(feed, 40, null);
        expect(feed.stallWords()).toHaveLength(0);
        await stamps(feed, 60, null);
        expect(screen.getByText("VIDEO STALLED")).toBeTruthy();
      });

      it("says VIDEO STALLED after 90 s with no stamps and no frames", async () => {
        const feed = await settlingFeed();
        await feed.attach(42);
        await feed.stalled(42, true);
        await stamps(feed, 120, "noRecord");
        await feed.wait(11_000);
        await feed.wait(3000);
        await feed.wait(100_000);
        expect(screen.getByText("VIDEO STALLED")).toBeTruthy();
      });

      it("settles again on a switch to another camera", async () => {
        const feed = await settlingFeed();
        await feed.attach(42);
        await feed.wait(6000);
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
        });
        await feed.arrives(43);
        await feed.wait(2000);
        expect(feed.staticDrawn()).toBe(false);
        await feed.stalled(43, true);
        await feed.wait(3000);
        await feed.wait(6000);
        expect(feed.waiting()).toBeTruthy();
        expect(feed.stallWords()).toHaveLength(0);
      });
    });

    const FRAME_MS = 33;

    describe("a camera that never delivers a frame", () => {
      const words = /STALLED|STALE/;

      async function chosen(delaySeconds: number) {
        const stream = setupStreamFixture();
        const tile = await mounted(stream);
        if (delaySeconds > 0) {
          await act(async () => {
            emitComms(stream, { signalStrength: 1, connected: true, signalDelay: delaySeconds });
            await vi.advanceTimersByTimeAsync(50);
          });
        }
        await tile.attach(42);
        await tile.stalled(42, true);
        await tile.stalled(42, false);
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
        });
        await tile.attach(43);
        const held = () => tile.view.container.querySelector("[data-kc-held-frame]");
        return { ...tile, held, words: () => tile.view.container.textContent ?? "" };
      }

      it.each([
        [100, 0],
        [600, 0],
        [3000, 0],
        [100, 16],
        [600, 16],
        [3000, 16],
      ])(
        "keeps its static, stall reported %i ms after the video attaches, under %i s of delay",
        async (after, delaySeconds) => {
          const tile = await chosen(delaySeconds);
          await tile.wait(after);
          await tile.stalled(43, true);
          for (let at = after; at < 30_000; at += 250) {
            await tile.wait(250);
            expect(tile.staticDrawn()).toBe(true);
            expect(tile.held()).toBeNull();
            if (at + 250 < 4_500) expect(tile.words()).not.toMatch(words);
          }
          expect(tile.words()).toMatch(words);
        },
      );
    });

    it("does not take a frame of the camera left for one of a camera nothing has been stamped for", async () => {
      const tile = await firstPicture();
      const { bind, stamp, present } = presentedFrames(tile);
      await bind("0", 42);
      await tile.arrives(42);
      await stamp(1_000);
      await present({ rtpTimestamp: 1_000 });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
      });
      await tile.attach(43);
      await bind("0", 43);

      /* The element still presents what the track last carried. */
      for (const rtp of [1_000, 4_000, undefined]) {
        await present(rtp === undefined ? {} : { rtpTimestamp: rtp });
        await tile.wait(PICTURE_TRAILS_STAMPS_MS + 100);
        expect(tile.staticDrawn()).toBe(true);
      }

      await stamp(9_000, undefined, 43);
      await present({ rtpTimestamp: 9_000 });
      await present({ rtpTimestamp: 9_000 });
      expect(tile.staticDrawn()).toBe(false);
    });

    describe("after a change of camera, when the element may still hold the one left", () => {
      async function switched() {
        const tile = await firstPicture();
        await tile.arrives(42);
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
        });
        const withheld = (undrawn: "withheld" | null) =>
          act(async () => noteHistoryFrame(43, { fromRecord: true, undrawn, heldSeconds: null }));
        await withheld("withheld");
        await tile.arrives(43);
        const frames = presentedFrames(tile);
        await withheld(null);
        return { tile, ...frames };
      }

      it("waits for a second frame of the new camera before lifting the static", async () => {
        const { tile, stamp, present } = await switched();
        await stamp(1000, undefined, 43);
        await stamp(4000, undefined, 43);

        await present({ rtpTimestamp: 1000 });
        tile.staticOnly();

        await present({ rtpTimestamp: 4000 });
        expect(tile.staticDrawn()).toBe(false);
      });

      it("takes no frame from before the camera was put on its slot, however long ago it last drew", async () => {
        const { tile, bind, stamp, present } = await switched();
        await bind("0", 43);
        await stamp(1000, undefined, 43);
        await bind("0", 42);
        await bind("0", 43);
        await stamp(900_000, undefined, 43);

        for (const rtp of [500_000, 503_000, 506_000]) await present({ rtpTimestamp: rtp });
        await tile.wait(1000);
        tile.staticOnly();
      });
    });

    describe("a pinned camera whose craft stops being flown", () => {
      async function flying() {
        const stream = setupStreamFixture();
        const tile = await mounted(stream);
        const fly = (vesselId: string, cameraIds: number[]) =>
          act(async () => {
            stream.emit("kerbcast.flownCraft", { vesselId, cameraIds });
            /* The link to the craft left stays up, as between two craft near each other. */
            stream.emit(cameraTopic(42), { cameraId: 42, vesselId: "vessel:a" });
            stream.emit("kerbcast.cameras", [
              { cameraId: 42, vesselId: "vessel:a" },
              { cameraId: 43, vesselId: "vessel:b" },
            ]);
            await vi.advanceTimersByTimeAsync(20);
          });
        await fly("vessel:a", [42]);
        await tile.attach(42);
        await tile.stalled(42, true);
        await tile.stalled(42, false);
        expect(tile.staticDrawn()).toBe(false);
        return { ...tile, fly };
      }
      const words = () => screen.queryByText(/STALLED|STALE|NO SIGNAL/);

      it("is on static at once when its frames stop, with no words for five seconds", async () => {
        const { fly, stalled, wait, staticDrawn } = await flying();
        await fly("vessel:b", [43]);
        await stalled(42, true);

        for (let waited = 0; waited < 4; waited += 1) {
          expect(staticDrawn()).toBe(true);
          expect(words()).toBeNull();
          await wait(1000);
        }
        await wait(2000);
        expect(screen.getByText("NO SIGNAL")).toBeTruthy();
        expect(screen.queryByText(/STALLED|STALE/)).toBeNull();
        expect(staticDrawn()).toBe(true);
      });

      it("keeps its picture while frames still arrive", async () => {
        const { fly, wait, staticDrawn } = await flying();
        await fly("vessel:b", [43]);
        await wait(3000);
        expect(staticDrawn()).toBe(false);
      });

      it("is on static, not stalled or stale, when it comes back and has no frame yet", async () => {
        const { sidecar, fly, attach, stalled, wait, staticDrawn } = await flying();
        await fly("vessel:b", [43]);
        await act(async () => {
          sidecar.removeCamera(42);
          await vi.advanceTimersByTimeAsync(20_000);
        });

        await act(async () => {
          sidecar.setCameras(TWO_CAMERAS.map(toInit));
          await vi.advanceTimersByTimeAsync(20);
        });
        await fly("vessel:a", [42]);
        await attach(42);
        await stalled(42, true);
        for (let waited = 0; waited < 4; waited += 1) {
          expect(staticDrawn()).toBe(true);
          expect(words()).toBeNull();
          await wait(1000);
        }

        await stalled(42, false);
        expect(staticDrawn()).toBe(false);
      });
    });

    it.each([200, 1200])(
      "drops the static at the first drawn frame on screen, when the video trails the stamps by %i ms",
      async (lagMs) => {
        const tile = await firstPicture();
        const { arrives, wait, staticDrawn, staticOnly, record } = tile;
        await record("withheld");
        await arrives(42);
        const { stamp, present } = presentedFrames(tile);
        await stamp(3000, "nearTerrain");
        await stamp(6000, "nearTerrain");
        await record("near-terrain");
        await stamp(9000);
        await record(null);
        for (let at = 0; at < lagMs; at += FRAME_MS) {
          await present({ rtpTimestamp: at % 2 === 0 ? 3000 : 6000 });
          await wait(FRAME_MS);
          staticOnly();
        }
        await present({ rtpTimestamp: 9000 });
        expect(staticDrawn()).toBe(false);
      },
    );

    describe("what lifts the static is a frame of the camera on screen", () => {
      async function switched() {
        const tile = await firstPicture();
        await tile.arrives(42);
        const frames = presentedFrames(tile);
        await frames.present({});
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
        });
        return { ...tile, ...frames };
      }

      it("holds the static after a switch for as long as no frame is presented", async () => {
        const { arrives, wait, staticOnly } = await switched();
        await arrives(43);
        for (let waited = 0; waited < 20; waited += 1) {
          await wait(1000);
          staticOnly();
        }
      });

      it("holds the static while the video stalls after the stamps say drawn", async () => {
        const tile = await firstPicture();
        const { arrives, wait, staticOnly, record } = tile;
        await record("near-terrain");
        await arrives(42);
        const { stamp } = presentedFrames(tile);
        await stamp(9000);
        await record(null);
        for (let waited = 0; waited < 20; waited += 1) {
          await wait(1000);
          staticOnly();
        }
      });

      it("never uncovers a frame of the camera before", async () => {
        const { view, arrives, wait, staticOnly, present } = await switched();
        await arrives(43);
        /* The element is still on the stream of the camera before. */
        const video = view.container.querySelector("video") as HTMLVideoElement;
        const own = video.srcObject;
        video.srcObject = { getVideoTracks: () => [] } as unknown as MediaStream;
        await present({});
        await wait(2000);
        staticOnly();
        video.srcObject = own;
      });

      it("takes no frame from a stream that has stalled", async () => {
        const { arrives, stalled, wait, staticOnly, present } = await switched();
        await arrives(43);
        await stalled(43, true);
        await present({});
        await wait(2000);
        staticOnly();
      });

      it("waits out a frame that cannot be identified from when it is presented", async () => {
        const { arrives, wait, staticDrawn, staticOnly, present } = await switched();
        await arrives(43);
        await wait(3000);
        await present({});
        await present({});
        await wait(600);
        staticOnly();
        await wait(200);
        expect(staticDrawn()).toBe(false);
      });

      it("lifts at once for a frame its stamp says is drawn", async () => {
        const tile = await firstPicture();
        const { staticDrawn, attach } = tile;
        const frames = presentedFrames(tile);
        await attach(42);
        await frames.stamp(9000);
        await tile.wait(200);
        await frames.present({ rtpTimestamp: 9000 });
        expect(staticDrawn()).toBe(false);
      });

      it("waits for the video to move where there is no frame callback", async () => {
        let at = 0;
        vi.spyOn(HTMLMediaElement.prototype, "currentTime", "get").mockImplementation(() => at);
        const { arrives, wait, staticDrawn, staticOnly } = await firstPicture();
        await arrives(42);
        await wait(5000);
        staticOnly();
        at = 1;
        await wait(200);
        expect(staticDrawn()).toBe(false);
      });
    });

    describe("a frame with no picture after the first one", () => {
      async function showing() {
        const tile = await firstPicture();
        const frames = presentedFrames(tile);
        await tile.arrives(42);
        await frames.stamp(3000);
        await frames.present({ rtpTimestamp: 3000 });
        expect(tile.staticDrawn()).toBe(false);
        return { ...tile, ...frames };
      }

      it("is under static for exactly the frames stamped near terrain", async () => {
        const { wait, staticDrawn, staticOnly, record, stamp, present } = await showing();
        await stamp(6000, "nearTerrain");
        await record("near-terrain");
        /* The video trails the stamps, and what it still shows is drawn. */
        await present({ rtpTimestamp: 3000 });
        expect(staticDrawn()).toBe(false);
        await present({ rtpTimestamp: 6000 });
        staticOnly();
        await wait(1000);
        staticOnly();
        await stamp(9000);
        await record(null);
        await present({ rtpTimestamp: 6000 });
        staticOnly();
        await present({ rtpTimestamp: 9000 });
        expect(staticDrawn()).toBe(false);
      });

      it("stays on static, never black, while the clock stands on such a frame", async () => {
        const { wait, staticDrawn, staticOnly, record, stamp, present } = await showing();
        await stamp(6000, "nearTerrain");
        await record("near-terrain");
        await present({ rtpTimestamp: 6000 });
        staticOnly();
        expect(screen.queryByText(/RECORD:/)).toBeNull();
        for (let waited = 0; waited < 42; waited += 1) {
          await wait(1000);
          await present({ rtpTimestamp: 6000 });
        }
        expect(staticDrawn()).toBe(true);
        expect(screen.getByText("RECORD: CANNOT DISPLAY THIS CRAFT'S FEED")).toBeTruthy();
      });

      it("hides a frame it cannot identify while the stamps say there is no picture", async () => {
        const { wait, staticDrawn, staticOnly, record, present } = await showing();
        await record("near-terrain");
        await present({});
        staticOnly();
        await record(null);
        await present({});
        await wait(600);
        staticOnly();
        await wait(200);
        expect(staticDrawn()).toBe(false);
      });
    });

    it("takes the picture as shown a moment after the stamps say so, where a frame names no RTP timestamp", async () => {
      const tile = await firstPicture();
      const { arrives, wait, staticDrawn, staticOnly, record } = tile;
      await record("near-terrain");
      await arrives(42);
      const { present } = presentedFrames(tile);
      await record(null);
      await present({});
      await wait(600);
      staticOnly();
      await present({});
      await wait(200);
      expect(staticDrawn()).toBe(false);
    });

    it("shows static with no words for any reason with no picture until it has lasted, before any picture", async () => {
      const { arrives, wait, staticOnly, record } = await firstPicture();
      await arrives(42);
      await record("withheld");
      await wait(3000);
      await record("no-record");
      staticOnly();
      expect(screen.queryByText(/RECORD:/)).toBeNull();
      await wait(2100);
      expect(screen.queryByText(/RECORD:/)).toBeNull();
      await wait(28_000);
      expect(screen.getByText("RECORD: CANNOT DISPLAY THIS CRAFT'S FEED")).toBeTruthy();
    });

    it("keeps CAMERA: WAITING up until a reason that follows a long wait has itself lasted", async () => {
      const { arrives, wait, staticOnly, record } = await firstPicture();
      await arrives(42);
      await record("withheld");
      await wait(25_000);
      expect(screen.getByText("CAMERA: WAITING")).toBeTruthy();

      await record("no-record");
      await wait(2000);
      staticOnly();
      expect(screen.queryByText(/RECORD:/)).toBeNull();
      expect(screen.getByText("CAMERA: WAITING")).toBeTruthy();

      await wait(29_000);
      expect(screen.getByText("RECORD: CANNOT DISPLAY THIS CRAFT'S FEED")).toBeTruthy();
      expect(screen.queryByText("CAMERA: WAITING")).toBeNull();
    });

    it("starts a reason's wait again on a switch back to a camera whose record has had it all along", async () => {
      const { arrives, wait, staticOnly } = await firstPicture();
      await arrives(42);
      await act(async () =>
        noteHistoryFrame(43, { fromRecord: true, undrawn: "no-record", heldSeconds: null }),
      );
      await wait(10_000);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
      });
      await wait(2000);
      staticOnly();
      expect(screen.queryByText(/RECORD:/)).toBeNull();

      await wait(29_000);
      expect(screen.getByText("RECORD: CANNOT DISPLAY THIS CRAFT'S FEED")).toBeTruthy();
      await act(async () => noteHistoryFrame(43, null));
    });

    it("gives a record with no entry 30 s before the first picture, on static and CAMERA: WAITING", async () => {
      const { arrives, wait, staticOnly, record } = await firstPicture();
      await record("no-record");
      await arrives(42);
      await wait(3000);
      staticOnly();
      expect(screen.queryByText("CAMERA: WAITING")).toBeNull();
      await wait(3000);
      staticOnly();
      expect(screen.getByText("CAMERA: WAITING")).toBeTruthy();
      expect(screen.queryByText(/RECORD:/)).toBeNull();
      await wait(22_000);
      expect(screen.queryByText(/RECORD:/)).toBeNull();
      await wait(3000);
      expect(screen.getByText("RECORD: CANNOT DISPLAY THIS CRAFT'S FEED")).toBeTruthy();
      expect(screen.queryByText("CAMERA: WAITING")).toBeNull();
    });

    it("holds static with no words for a new reason after a picture has been shown", async () => {
      const tile = await firstPicture();
      await tile.arrives(42);
      await tile.record(null);
      await tile.wait(2000);
      expect(tile.staticDrawn()).toBe(false);

      await tile.record("no-record");
      await tile.wait(2000);
      tile.staticOnly();
      expect(screen.queryByText(/RECORD:/)).toBeNull();

      await tile.wait(3100);
      expect(screen.getByText("RECORD: CANNOT DISPLAY THIS CRAFT'S FEED")).toBeTruthy();
    });

    it("stays on static from a withheld frame through near terrain until the picture has had time to reach the screen", async () => {
      const { arrives, wait, staticDrawn, staticOnly, record } = await firstPicture();
      await record("withheld");
      await arrives(42);
      staticOnly();
      await record("near-terrain");
      staticOnly();
      await wait(600);
      await record(null);
      staticOnly();
      /* The video trails the stamps that date it. */
      await wait(600);
      staticOnly();
      await wait(1000);
      expect(staticDrawn()).toBe(false);
    });

    it("draws the static, not the picture from before, while a load is near terrain", async () => {
      const { view, arrives, wait, staticDrawn, staticOnly, record } = await firstPicture();
      await arrives(42);
      copyableVideo(view.container);
      await record(null);
      await wait(2000);
      expect(staticDrawn()).toBe(false);

      await record("withheld");
      staticOnly();
      await record("near-terrain");
      staticOnly();
      await record(null);
      staticOnly();
      await wait(2000);
      expect(staticDrawn()).toBe(false);
    });

    it("says why once near terrain has lasted, before any picture", async () => {
      const { arrives, wait, staticDrawn, record } = await firstPicture();
      await arrives(42);
      await record("near-terrain");
      await wait(5100);
      expect(screen.getByText("RECORD: CANNOT DISPLAY THIS CRAFT'S FEED")).toBeTruthy();
      expect(staticDrawn()).toBe(true);
    });

    it("stays on static from the ground still loading to the first picture decoded", async () => {
      const { attach, stalled, wait, staticDrawn, record, mark } = await mounted();
      await record("near-terrain");
      await attach(42);
      await stalled(42, true);
      await wait(900);
      expect(staticDrawn()).toBe(true);

      await record(null);
      expect(staticDrawn()).toBe(true);
      expect(mark()).toBeNull();
      await wait(1000);
      expect(staticDrawn()).toBe(true);

      await stalled(42, false);
      videoPlays();
      await wait(1000);
      expect(staticDrawn()).toBe(false);
      expect(mark()).not.toBeNull();
    });

    it("is on static from the moment another camera is chosen to its first picture", async () => {
      const { attach, stalled, wait, staticDrawn } = await mounted(setupStreamFixture());
      await attach(42);
      await stalled(42, true);
      await stalled(42, false);
      expect(staticDrawn()).toBe(false);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
      });
      expect(staticDrawn()).toBe(true);
      await attach(43);
      expect(staticDrawn()).toBe(true);
      await stalled(43, true);
      await wait(600);
      expect(staticDrawn()).toBe(true);
      await stalled(43, false);
      expect(staticDrawn()).toBe(false);
    });

    it("is on static when the video is attached anew with no gap between", async () => {
      const { attach, stalled, wait, staticDrawn } = await mounted();
      await attach(42);
      await stalled(42, true);
      await stalled(42, false);
      await wait(5000);

      await attach(42);
      await stalled(42, true);
      expect(staticDrawn()).toBe(true);
      await stalled(42, false);
      expect(staticDrawn()).toBe(false);
    });

    it("keeps the last picture, not static, when a picture that had arrived stops", async () => {
      const { attach, stalled, wait, staticDrawn } = await mounted();
      await attach(42);
      await stalled(42, true);
      await stalled(42, false);
      await wait(5000);

      await stalled(42, true);
      await wait(1000);
      expect(staticDrawn()).toBe(false);
    });

    it("is on static from a reload of the page to the first picture, under a signal delay", async () => {
      const stream = setupStreamFixture({ delaySeconds: 26 });
      stream.wall.advanceBy(100);
      const { attach, stalled, wait, staticDrawn, record, mark } = await mounted(stream);
      await act(async () => {
        stream.emit(
          "kerbcast.flownCraft",
          { vesselId: "vessel:a", cameraIds: [42, 43] },
          { validAt: 74, deliveredAt: 100 },
        );
        stream.store.beginFrame();
      });
      expect(staticDrawn()).toBe(true);
      await attach(42);
      expect(staticDrawn()).toBe(true);
      await stalled(42, true);
      await record(null);
      await wait(1900);
      expect(staticDrawn()).toBe(true);
      expect(mark()).toBeNull();

      await stalled(42, false);
      expect(staticDrawn()).toBe(false);
    });

    it("is on static through two quick switches of craft until the last one's picture", async () => {
      const stream = setupStreamFixture();
      const { attach, stalled, wait, staticDrawn } = await mounted(stream, null);
      const fly = (vesselId: string, cameraIds: number[]) =>
        act(async () => {
          stream.emit("kerbcast.flownCraft", { vesselId, cameraIds });
          await vi.advanceTimersByTimeAsync(20);
        });
      await fly("vessel:a", [42]);
      await attach(42);
      await stalled(42, true);
      await stalled(42, false);
      expect(staticDrawn()).toBe(false);

      await fly("vessel:b", [43]);
      expect(staticDrawn()).toBe(true);
      await attach(43);
      await stalled(43, true);
      expect(staticDrawn()).toBe(true);

      await fly("vessel:a", [42]);
      expect(staticDrawn()).toBe(true);
      await attach(42);
      await stalled(42, true);
      await wait(600);
      expect(staticDrawn()).toBe(true);
      await stalled(42, false);
      expect(staticDrawn()).toBe(false);
    });

    it("is on static through two quick switches that each meet near terrain first", async () => {
      const stream = setupStreamFixture();
      const { view, attach, stalled, wait, staticDrawn } = await mounted(stream, null);
      const fly = (vesselId: string, cameraIds: number[]) =>
        act(async () => {
          stream.emit("kerbcast.flownCraft", { vesselId, cameraIds });
          await vi.advanceTimersByTimeAsync(20);
        });
      const facts = (flightId: number, undrawn: "near-terrain" | null) =>
        act(async () =>
          noteHistoryFrame(flightId, { fromRecord: true, undrawn, heldSeconds: null }),
        );
      const arrives = async (flightId: number) => {
        await attach(flightId);
        await stalled(flightId, true);
        await stalled(flightId, false);
      };
      const staticOnly = () => {
        expect(staticDrawn()).toBe(true);
        expect(blackShows(view.container)).toBe(false);
      };

      await fly("vessel:b", [43]);
      await facts(43, "near-terrain");
      await arrives(43);
      staticOnly();
      await fly("vessel:a", [42]);
      staticOnly();
      await facts(42, "near-terrain");
      await arrives(42);
      staticOnly();
      await facts(42, null);
      await wait(600);
      staticOnly();
      await wait(1000);
      expect(staticDrawn()).toBe(false);
      await facts(43, null);
    });

    it("stays on static when the picture is still to come once the tile says the feed has stalled", async () => {
      const { view, attach, stalled, wait, staticDrawn } = await mounted(setupStreamFixture());
      await attach(42);
      await stalled(42, true);
      await wait(5000);

      expect(screen.getByText(/STALLED/)).toBeTruthy();
      expect(staticDrawn()).toBe(true);
      expect(view.container.querySelector("[data-kc-undrawn]")).toBeNull();

      await stalled(42, false);
      await wait(100);
      expect(staticDrawn()).toBe(false);
    });

    it("stays on static when the picture is still to come after a switch, with none before it either", async () => {
      const { attach, stalled, wait, staticDrawn } = await mounted(setupStreamFixture());
      await attach(42);
      await stalled(42, true);
      await wait(120_000);
      expect(staticDrawn()).toBe(true);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
      });
      await attach(43);
      await stalled(43, true);
      for (let waited = 0; waited < 30; waited += 1) {
        await wait(1000);
        expect(staticDrawn()).toBe(true);
      }
    });

    it("names a camera that gets no video at all, over the static", async () => {
      const { wait, staticDrawn } = await mounted(setupStreamFixture());

      await wait(1000);
      expect(staticDrawn()).toBe(true);
      await wait(2000);
      expect(screen.getByText("KERBCAST: NO VIDEO")).toBeTruthy();
      expect(staticDrawn()).toBe(true);
    });
  });

  describe("a paused game", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("calls a picture that stops neither stale nor stalled", async () => {
      const stream = setupStreamFixture();
      const { ds } = await buildConnectedSource(TWO_CAMERAS);
      const view = renderStatefulFeed({ flightId: 42 }, stream);
      await act(async () => {
        stream.emit("time.warp", { paused: true, warpRate: 1 });
      });
      const handle = ds.getClient().camera(42) as unknown as {
        _setHasSource(has: boolean): void;
        _setStalled(stalled: boolean): void;
      };
      vi.useFakeTimers();
      const wait = (ms: number) =>
        act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });
      await act(async () => handle._setHasSource(true));
      await wait(1000);
      await act(async () => handle._setStalled(true));
      await wait(3000);

      expect(within(view.container).queryByText("STALE")).toBeNull();
      expect(screen.queryByRole("status", { name: "Feed stale" })).toBeNull();
      expect(view.container.textContent).not.toContain("VIDEO STALLED");
    });
  });

  it("Previous button steps backward and wraps round", async () => {
    await buildConnectedSource(TWO_CAMERAS);

    renderStatefulFeed({ flightId: 42 });

    const prev = screen.getByRole("button", { name: /previous camera/i });

    // From the first camera, Previous wraps to the last.
    await act(async () => {
      fireEvent.click(prev);
    });
    expect(screen.getByRole("heading", { name: "Tail Cam" })).toBeTruthy();
  });

  it("next-camera / prev-camera serial actions switch cameras", async () => {
    await buildConnectedSource(TWO_CAMERAS);

    renderStatefulFeed({ flightId: 42 });

    // Fire the serial-input action straight through the dispatcher, the same
    // path InputDispatcher uses for a mapped hardware button.
    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "next-camera", {
        kind: "button",
        value: true,
      });
    });
    expect(screen.getByRole("heading", { name: "Nose Cam" })).toBeTruthy();

    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "prev-camera", {
        kind: "button",
        value: true,
      });
    });
    expect(screen.getByRole("heading", { name: "Starboard Cam" })).toBeTruthy();
  });

  it("a button-release payload (value=false) does not switch cameras", async () => {
    await buildConnectedSource(TWO_CAMERAS);

    renderStatefulFeed({ flightId: 42 });

    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "next-camera", {
        kind: "button",
        value: false,
      });
    });
    // Still on the first camera: release events are ignored.
    expect(screen.getByRole("heading", { name: "Starboard Cam" })).toBeTruthy();
  });

  it("stays on the configured camera when it disappears, rather than showing another", async () => {
    const { sidecar } = await buildConnectedSource(TWO_CAMERAS);

    renderFeed({ flightId: 44 });
    expect(screen.getByRole("heading", { name: "Tail Cam" })).toBeTruthy();

    // The vessel changes, only flightId 42 survives.
    await act(async () => {
      sidecar.setCameras([
        toInit(makeCamera({ flightId: 42, cameraName: "Starboard Cam" })),
      ]);
    });

    // Past the SDK's hold on a departed camera the tile still names the one
    // the operator chose.
    await act(
      () =>
        new Promise((resolve) =>
          setTimeout(resolve, KERBCAST_RELEASE_GRACE_MS + 200),
        ),
    );
    expect(screen.getByRole("heading", { name: "Tail Cam" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Starboard Cam" })).toBeNull();
  });

  it("follows a part camera to its new id when the craft is relaunched", async () => {
    const { sidecar } = await buildConnectedSource(TWO_CAMERAS);

    const stream = setupStreamFixture();
    const fly = (id: string, cameraIds: number[]) => {
      stream.emit("kerbcast.flownCraft", { vesselId: `vessel:${id}`, cameraIds });
      stream.emit("trackingStation.catalog", {
        entries: [{ vesselId: id, contact: CatalogContact.InContact }],
      });
      stream.store.beginFrame();
    };
    renderStatefulFeed({ flightId: 44 }, stream);
    await act(async () => fly("a", [42, 44]));
    expect(screen.getByRole("heading", { name: "Tail Cam" })).toBeTruthy();

    // The old craft is gone; the new one has its name, its camera names and new ids.
    await act(async () => {
      fly("b", [91, 92]);
      sidecar.setCameras([
        toInit(makeCamera({ flightId: 91, cameraName: "Starboard Cam" })),
        toInit(makeCamera({ flightId: 92, cameraName: "Tail Cam" })),
      ]);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, FOLLOW_SETTLE_MS + 100));
    });

    expect(screen.getByRole("heading", { name: "Tail Cam" })).toBeTruthy();
  });

  it("saves no new camera from a single snapshot that lacks the held one", async () => {
    const { ds, sidecar } = await buildConnectedSource(TWO_CAMERAS);
    const subscribe = vi.spyOn(ds, "subscribeCamera");
    const saved = vi.fn();
    function Harness() {
      return (
        <WidgetHost widgetId="camera-feed" instanceId={TEST_INSTANCE_ID}>
          <CameraFeed
            config={fullConfig({ flightId: 44 })}
            id={TEST_INSTANCE_ID}
            onConfigChange={saved}
          />
        </WidgetHost>
      );
    }
    const result = render(<Harness />);
    renderedTrees.push(result.unmount);
    expect(screen.getByRole("heading", { name: "Tail Cam" })).toBeTruthy();
    subscribe.mockClear();

    // The scene changes: for one snapshot the held camera is missing and a
    // camera of the same name on another craft is listed.
    await act(async () => {
      sidecar.setCameras([
        toInit(makeCamera({ flightId: 42, cameraName: "Starboard Cam" })),
        toInit(
          makeCamera({
            flightId: 77,
            cameraName: "Tail Cam",
            vesselName: "Kerbal X Debris",
          }),
        ),
      ]);
    });
    await act(async () => {
      sidecar.setCameras(TWO_CAMERAS.map(toInit));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, FOLLOW_SETTLE_MS + 100));
    });

    expect(saved).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Tail Cam" })).toBeTruthy();
  });

  it("step buttons are disabled when only one camera is available", async () => {
    await buildConnectedSource();

    renderFeed({ flightId: 42 });

    // jest-dom's toBeDisabled() isn't wired into the kerbcast setup, so assert
    // the underlying `disabled` property directly.
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: /next camera/i })
        .disabled,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: /previous camera/i,
      }).disabled,
    ).toBe(true);
  });

  it("Escape closes the open camera menu", async () => {
    await buildConnectedSource(TWO_CAMERAS);

    renderFeed({ flightId: 42 });

    fireEvent.click(screen.getByRole("button", { name: /starboard cam/i }));
    expect(screen.getByRole("menu")).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Debug-info toggle (resolution + bitrate readouts gated behind the menu)
// ---------------------------------------------------------------------------

describe("CameraFeed: debug info toggle", () => {
  it("hides the resolution/bitrate readout by default", async () => {
    await buildConnectedSource([
      makeCamera({
        flightId: 42,
        cameraName: "Starboard Cam",
        vesselName: "Kerbal X",
        renderWidth: 640,
        renderHeight: 360,
      }),
    ]);

    renderFeed({ flightId: 42 });

    // showDebugInfo defaults to false → resolution string is not rendered.
    expect(screen.queryByText(/640×360/)).toBeNull();
  });

  it("shows the resolution/bitrate readout when showDebugInfo is true", async () => {
    await buildConnectedSource([
      makeCamera({
        flightId: 42,
        cameraName: "Starboard Cam",
        vesselName: "Kerbal X",
        renderWidth: 640,
        renderHeight: 360,
      }),
    ]);

    renderFeed({ flightId: 42, showDebugInfo: true });

    expect(screen.getByText(/640×360/)).toBeTruthy();
  });

  it("the Settings-tab config panel persists the toggle without dropping the camera pick", () => {
    // The toggle lives in the gear modal's Settings tab now, not the in-feed
    // dropdown. Saving must thread the current flightId back through so it
    // can't wipe the selected camera.
    const onSave = vi.fn();
    render(
      <CameraFeedConfigPanel
        config={{ flightId: 42, showDebugInfo: false }}
        onSave={onSave}
      />,
    );

    const toggle = screen.getByRole("checkbox", { name: /show debug info/i });
    expect((toggle as HTMLInputElement).checked).toBe(false);

    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    expect(onSave).toHaveBeenCalledWith({ flightId: 42, showDebugInfo: true });
  });
});

describe("CameraFeed: empty state and status", () => {
  it("shows the no-cameras empty state and hides the menu trigger when connected with no cameras", async () => {
    await buildConnectedSource([]);

    renderFeed({ flightId: null });

    // No menu trigger (the title is plain text) when there are no cameras.
    expect(screen.queryByRole("button", { name: /camera feed/i })).toBeNull();
    // No <video> element either.
    expect(document.querySelector("video")).toBeNull();
    // Neutral empty-state copy: connection/transport detail is intentionally
    // NOT shown here (it lives in the Data Sources widget).
    expect(screen.getByText(/start a vessel with hullcam parts/i)).toBeTruthy();
  });

  it("says the sidecar is unreachable, not that the craft has no cameras, when /offer cannot be posted", async () => {
    const sidecar = new MockSidecar();
    const ds = new KerbcastDataSource({ port: 8088 }, sidecar.createTransport());
    registerUplinkHandle("kerbcast", ds);
    createdSources.push(ds);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed"));

    renderFeed({ flightId: null });
    await act(async () => {
      await ds.relayOffer({ sdp: "offer", cameras: [] }).catch(() => {});
    });

    expect(
      screen.getByText(/^NETWORK: KERBCAST UNREACHABLE AT .*:8088$/),
    ).toBeTruthy();
    expect(screen.queryByText(/start a vessel with hullcam parts/i)).toBeNull();
  });

  it("reads a source that has not connected yet as loading, not as an empty list", async () => {
    // A kerbcast source that never connects (status stays disconnected): build
    // the transport but never call connect()/open(). The widget says it is
    // connecting and surfaces no in-widget connection status.
    const sidecar = new MockSidecar();
    const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
    registerUplinkHandle("kerbcast", ds);
    createdSources.push(ds);

    renderFeed({ flightId: null });

    expect(screen.getByText("Connecting to cameras")).toBeTruthy();
    expect(screen.queryByText(/start a vessel with hullcam parts/i)).toBeNull();
    // No in-widget sidecar status indicator (removed: lives in Data Sources).
    expect(
      screen.queryByRole("status", { name: /connected|disconnected/i }),
    ).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Serial-action dispatch (zoom / pan) -- wrapper binding tests
//
// These tests drive the serial-input path: dispatchAction -> useActionInput
// handler -> feedRef.current.setZoomRate / setPanAxis -> PanZoomController
// -> client.camera(42).setZoomRate / setPanRate -> MockSidecar wire command.
// The shared package tests cover the handle directly; these tests cover the
// gonogo wrapper's useActionInput binding.
//
// Every test here mounts a comms stream and says what the link is doing, because
// the binding ROUTES on it: pan and zoom reach the camera only below the staged
// delay threshold, and above it they turn the staged setpoint instead. A test
// that emitted no delay at all would be asserting the live path from inside
// `no-path`, which is the mode an absent `comms.delay` resolves to.
// ---------------------------------------------------------------------------

/** A link whose delay is inside the dead zone: no delay to wait out. */
const LIVE_DELAY_S = 0.0005;

/** A delay the live controls wait out before the camera hears them. */
const SHORT_DELAY_S = 0.5;

describe("CameraFeed -- serial-action dispatch (zoom/pan), delayed live link", () => {
  async function shortFeed(): Promise<{ sidecar: MockSidecar }> {
    const { sidecar } = await buildConnectedSource();
    await act(async () => {
      sidecar.updateCamera(42, {
        supportsZoom: true,
        fov: 60,
        supportsPan: true,
        panYawMin: -45,
        panYawMax: 45,
        panPitchMin: -30,
        panPitchMax: 30,
      });
    });
    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    act(() => {
      emitComms(stream, { connected: true, signalDelay: SHORT_DELAY_S });
    });
    return { sidecar };
  }

  const sleep = (ms: number) =>
    act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });

  it("a zoom press reaches the camera one delay after the press, and its release one delay after the release", async () => {
    const { sidecar } = await shortFeed();

    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "zoom-in", {
        kind: "button",
        value: true,
      });
    });
    await sleep(200);
    expect(sidecar.lastCommand("set-zoom-rate")).toBeUndefined();

    await waitFor(
      () =>
        expect(sidecar.lastCommand("set-zoom-rate")?.content).toMatchObject({
          rate: 1,
        }),
      { timeout: 1500 },
    );

    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "zoom-in", {
        kind: "button",
        value: false,
      });
    });
    await sleep(200);
    expect(sidecar.lastCommand("set-zoom-rate")?.content.rate).toBe(1);

    await waitFor(
      () => expect(sidecar.lastCommand("set-zoom-rate")?.content.rate).toBe(0),
      { timeout: 1500 },
    );
  });

  it("a held pan stick reaches the camera one delay after the input", async () => {
    const { sidecar } = await shortFeed();

    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", {
        kind: "analog",
        value: 0.5,
      });
    });
    await sleep(200);
    expect(sidecar.lastCommand("set-pan-rate")).toBeUndefined();

    await waitFor(
      () =>
        expect(sidecar.lastCommand("set-pan-rate")?.content).toMatchObject({
          yawRate: 0.5,
        }),
      { timeout: 1500 },
    );
  });
});

describe("CameraFeed -- serial-action dispatch (zoom/pan), live link", () => {
  it("zoom-in serial action holds a +1 zoom rate, releases to 0", async () => {
    const { sidecar } = await buildConnectedSource();

    await act(async () => {
      sidecar.updateCamera(42, { supportsZoom: true, fov: 60 });
    });

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    act(() => {
      emitComms(stream, { connected: true, signalDelay: LIVE_DELAY_S });
    });

    // Press: +rate = zoom in (FoV decreases). The plugin integrates per frame.
    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "zoom-in", {
        kind: "button",
        value: true,
      });
    });
    expect(sidecar.lastCommand("set-zoom-rate")?.content).toMatchObject({
      flightId: 42,
      rate: 1,
    });

    // Release: stop zooming.
    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "zoom-in", {
        kind: "button",
        value: false,
      });
    });
    expect(sidecar.lastCommand("set-zoom-rate")?.content.rate).toBe(0);
  });

  it("zoom-out serial action holds a -1 zoom rate, releases to 0", async () => {
    const { sidecar } = await buildConnectedSource();

    await act(async () => {
      sidecar.updateCamera(42, { supportsZoom: true, fov: 60 });
    });

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    act(() => {
      emitComms(stream, { connected: true, signalDelay: LIVE_DELAY_S });
    });

    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "zoom-out", {
        kind: "button",
        value: true,
      });
    });
    expect(sidecar.lastCommand("set-zoom-rate")?.content).toMatchObject({
      flightId: 42,
      rate: -1,
    });

    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "zoom-out", {
        kind: "button",
        value: false,
      });
    });
    expect(sidecar.lastCommand("set-zoom-rate")?.content.rate).toBe(0);
  });

  it("zoom serial actions are no-ops when camera does not support zoom", async () => {
    // Default camera fixture has supportsZoom: false -- handle guard blocks the command.
    const { sidecar } = await buildConnectedSource();

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    act(() => {
      emitComms(stream, { connected: true, signalDelay: LIVE_DELAY_S });
    });

    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "zoom-in", {
        kind: "button",
        value: true,
      });
    });

    expect(sidecar.lastCommand("set-zoom-rate")).toBeUndefined();
  });

  it("pan-yaw serial action sends a set-pan-rate on the yaw axis", async () => {
    const { sidecar } = await buildConnectedSource();

    // Enable pan with a non-zero pitch range so supportsPitch is true and the
    // pitch axis is available (panPitchMax - panPitchMin > 0).
    await act(async () => {
      sidecar.updateCamera(42, {
        supportsPan: true,
        panYawMin: -45,
        panYawMax: 45,
        panPitchMin: -30,
        panPitchMax: 30,
      });
    });

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    act(() => {
      emitComms(stream, { connected: true, signalDelay: LIVE_DELAY_S });
    });

    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", {
        kind: "analog",
        value: 0.5,
      });
    });

    expect(sidecar.lastCommand("set-pan-rate")?.content).toMatchObject({
      flightId: 42,
      yawRate: 0.5,
      pitchRate: 0,
    });
  });

  it("pan-pitch serial action sends a set-pan-rate on the pitch axis", async () => {
    const { sidecar } = await buildConnectedSource();

    await act(async () => {
      sidecar.updateCamera(42, {
        supportsPan: true,
        panYawMin: -45,
        panYawMax: 45,
        panPitchMin: -30,
        panPitchMax: 30,
      });
    });

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    act(() => {
      emitComms(stream, { connected: true, signalDelay: LIVE_DELAY_S });
    });

    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "pan-pitch", {
        kind: "analog",
        value: 0.5,
      });
    });

    expect(sidecar.lastCommand("set-pan-rate")?.content).toMatchObject({
      flightId: 42,
      yawRate: 0,
      pitchRate: 0.5,
    });
  });

  it("pan serial actions are no-ops when camera does not support pan", async () => {
    // Default camera fixture has supportsPan: false -- handle guard blocks the command.
    const { sidecar } = await buildConnectedSource();

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    act(() => {
      emitComms(stream, { connected: true, signalDelay: LIVE_DELAY_S });
    });

    await act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 1 });
    });

    expect(sidecar.lastCommand("set-pan-rate")).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Serial-action dispatch above the staged threshold.
//
// The operator's ruling: the input here PLANS a movement, it does not report
// where the camera is. So a held stick turns the staged wheel and nothing
// leaves the widget until the commit. Same dispatch path as the block above,
// routed to the setpoint cluster instead of the feed handle.
// ---------------------------------------------------------------------------

const STAGED_DELAY_S = 1.4;

/** The angle a wheel is showing, off its own slider semantics. */
function wheelValue(name: RegExp): number {
  return Number(
    screen.getByRole("slider", { name }).getAttribute("aria-valuenow"),
  );
}

describe("CameraFeed -- serial-action dispatch, staged link", () => {
  beforeEach(() => {
    // Only the ticker. Faking setTimeout as well would take the sidecar
    // handshake and RTL's own async settling with it, and the thing under test
    // is one interval.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function stagedFeed(): Promise<{ sidecar: MockSidecar }> {
    const { sidecar } = await buildConnectedSource([STEERABLE]);
    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    act(() => {
      emitComms(stream, { connected: true, signalDelay: STAGED_DELAY_S });
    });
    await screen.findByRole("slider", { name: /yaw/i });
    return { sidecar };
  }

  /** Let a held input run for `ms`, at the tick the surface actually uses. */
  async function heldFor(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it("a held yaw stick turns the staged wheel and keeps turning it", async () => {
    await stagedFeed();
    expect(wheelValue(/yaw/i)).toBe(STEERABLE.panYaw);

    act(() => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 1 });
    });
    await heldFor(600);
    const moved = wheelValue(/yaw/i);
    expect(moved).toBeGreaterThan(STEERABLE.panYaw as number);

    await heldFor(600);
    expect(wheelValue(/yaw/i)).toBeGreaterThan(moved);
  });

  it("releasing the stick stops the wheel where it is", async () => {
    await stagedFeed();

    act(() => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: -1 });
    });
    await heldFor(600);

    act(() => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 0 });
    });
    const atRelease = wheelValue(/yaw/i);
    await heldFor(3000);

    expect(wheelValue(/yaw/i)).toBe(atRelease);
  });

  it("sends the camera nothing while the stick is held: this is a draft", async () => {
    const { sidecar } = await stagedFeed();

    act(() => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 1 });
    });
    await heldFor(2000);

    // Not one live pan command, however long the input is held. The whole
    // point of the staged mode is that ONE absolute command goes out, on the
    // operator's commit.
    expect(sidecar.lastCommand("set-pan-rate")).toBeUndefined();
    expect(wheelValue(/yaw/i)).not.toBe(STEERABLE.panYaw);
  });

  it("holds zoom-in on the field-of-view wheel, narrowing it", async () => {
    const { sidecar } = await stagedFeed();
    const before = wheelValue(/field of view/i);

    act(() => {
      dispatchAction(TEST_INSTANCE_ID, "zoom-in", { kind: "button", value: true });
    });
    await heldFor(600);

    expect(wheelValue(/field of view/i)).toBeLessThan(before);
    expect(sidecar.lastCommand("set-zoom-rate")).toBeUndefined();
  });

  it("holds zoom-out the other way", async () => {
    await stagedFeed();
    const before = wheelValue(/field of view/i);

    act(() => {
      dispatchAction(TEST_INSTANCE_ID, "zoom-out", {
        kind: "button",
        value: true,
      });
    });
    await heldFor(600);

    expect(wheelValue(/field of view/i)).toBeGreaterThan(before);
  });

  it("stops on a release even while the pitch stick is still held", async () => {
    // Two axes at once, because a stick has two and an operator holds both.
    await stagedFeed();

    act(() => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 1 });
      dispatchAction(TEST_INSTANCE_ID, "pan-pitch", {
        kind: "analog",
        value: 1,
      });
    });
    await heldFor(600);
    const yawHeld = wheelValue(/yaw/i);
    const pitchHeld = wheelValue(/pitch/i);
    expect(yawHeld).toBeGreaterThan(STEERABLE.panYaw as number);
    expect(pitchHeld).toBeGreaterThan(STEERABLE.panPitch as number);

    act(() => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 0 });
    });
    await heldFor(600);

    expect(wheelValue(/yaw/i)).toBe(yawHeld);
    expect(wheelValue(/pitch/i)).toBeGreaterThan(pitchHeld);
  });

  it("stops the wheel when the link goes live under a held stick", async () => {
    // Crossing back under the threshold takes the whole surface off the
    // picture, and with it the timer that was turning the wheel.
    const { sidecar } = await buildConnectedSource([STEERABLE]);
    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    act(() => {
      emitComms(stream, { connected: true, signalDelay: STAGED_DELAY_S });
    });
    await screen.findByRole("slider", { name: /yaw/i });

    act(() => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 1 });
    });
    await heldFor(600);

    act(() => {
      emitComms(stream, { connected: true, signalDelay: LIVE_DELAY_S });
    });
    await waitFor(() =>
      expect(screen.queryByLabelText("Delayed camera control")).toBeNull(),
    );
    await heldFor(3000);

    // And the live camera was never driven by the stale rate either: the
    // gesture that crossed the threshold was consumed by the staged side.
    expect(sidecar.lastCommand("set-pan-rate")).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// The SDK's own live pan/zoom, against the staged cluster.
//
// Two controls that aim the same camera cannot both be on the picture above the
// delay threshold: one of them steers at where the craft is now while the
// picture shows where it was a light-time ago, and nothing on screen says which
// one an operator is holding. So the staged cluster appearing and the live pad
// disappearing are ONE event, and this asserts them together rather than
// separately.
// ---------------------------------------------------------------------------

describe("CameraFeed -- live pan/zoom against the staged cluster", () => {
  async function feedAtDelay(oneWaySeconds: number): Promise<void> {
    await buildConnectedSource([STEERABLE]);
    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    await act(async () => {
      emitComms(stream, { connected: true, signalDelay: oneWaySeconds });
    });
  }

  it("leaves the SDK's pan pad and zoom pair in charge below the threshold", async () => {
    await feedAtDelay(SHORT_DELAY_S);

    expect(screen.getByLabelText("Pan camera")).toBeTruthy();
    expect(screen.getByLabelText("Zoom in")).toBeTruthy();
    expect(screen.getByLabelText("Zoom out")).toBeTruthy();
    expect(screen.queryByRole("slider", { name: /yaw/i })).toBe(null);
  });

  it("stands both of them down while the staged cluster is up", async () => {
    await feedAtDelay(STAGED_DELAY_S);

    await screen.findByRole("slider", { name: /yaw/i });
    expect(screen.queryByLabelText("Pan camera")).toBe(null);
    expect(screen.queryByLabelText("Zoom in")).toBe(null);
    expect(screen.queryByLabelText("Zoom out")).toBe(null);
  });
});

describe("CameraFeed -- staged cluster draws only the axes the camera can move", () => {
  async function stagedWith(
    pan: boolean,
    zoom: boolean,
  ): Promise<ReturnType<typeof renderFeedWithComms>> {
    await buildConnectedSource([
      { ...STEERABLE, supportsPan: pan, supportsZoom: zoom },
    ]);
    const stream = setupStreamFixture();
    const view = renderFeedWithComms({ flightId: 42 }, stream);
    await act(async () => {
      emitComms(stream, { connected: true, signalDelay: STAGED_DELAY_S });
    });
    return view;
  }

  it("a pan-only camera draws yaw and pitch and no zoom tape", async () => {
    await stagedWith(true, false);
    await screen.findByRole("slider", { name: /yaw/i });
    expect(screen.getByRole("slider", { name: /pitch/i })).toBeTruthy();
    expect(screen.queryByRole("slider", { name: /zoom/i })).toBe(null);
  });

  it("a zoom-only camera draws the zoom tape and no yaw or pitch", async () => {
    await stagedWith(false, true);
    await screen.findByRole("slider", { name: /zoom/i });
    expect(screen.queryByRole("slider", { name: /yaw/i })).toBe(null);
    expect(screen.queryByRole("slider", { name: /pitch/i })).toBe(null);
  });

  it("a camera that can do both draws all three", async () => {
    await stagedWith(true, true);
    await screen.findByRole("slider", { name: /yaw/i });
    expect(screen.getByRole("slider", { name: /pitch/i })).toBeTruthy();
    expect(screen.getByRole("slider", { name: /zoom/i })).toBeTruthy();
  });

  it("a camera that can do neither draws no setpoint surface", async () => {
    await stagedWith(false, false);
    expect(document.querySelector("[data-camera-aim]")).toBe(null);
    expect(screen.queryByRole("slider")).toBe(null);
  });
});

// ---------------------------------------------------------------------------
const sentAims = (stream: StreamFixture) =>
  stream.transport.sentCommands.map((c) => c.command).sort();

async function expectStagedAndNothingLive(
  sidecar: MockSidecar,
  stream: StreamFixture,
): Promise<void> {
  await screen.findByRole("slider", { name: /yaw/i });
  expect(screen.queryByLabelText("Pan camera")).toBe(null);
  expect(screen.queryByLabelText("Zoom in")).toBe(null);
  await act(async () => {
    dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 1 });
    dispatchAction(TEST_INSTANCE_ID, "zoom-in", { kind: "button", value: true });
  });
  await waitFor(() =>
    expect(wheelValue(/yaw/i)).toBeGreaterThan(STEERABLE.panYaw as number),
  );
  await act(async () => {
    dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 0 });
    dispatchAction(TEST_INSTANCE_ID, "zoom-in", { kind: "button", value: false });
  });
  expect(sidecar.lastCommand("set-pan-rate")).toBeUndefined();
  expect(sidecar.lastCommand("set-zoom-rate")).toBeUndefined();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /commit/i }));
  });
  expect(sentAims(stream)).toEqual([
    "kerbcast.setFieldOfView",
    "kerbcast.setPan",
  ]);
}

describe("CameraFeed -- camera controls with no link or no delayed picture", () => {
  it("keeps the staged controls for a camera on another craft whose link is silent", async () => {
    const { sidecar } = await buildConnectedSource([STEERABLE]);
    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    await act(async () => {
      stream.emit("kerbcast.cameras", [{ cameraId: 43 }]);
      emitComms(stream, { connected: true, signalDelay: LIVE_DELAY_S });
    });
    await expectStagedAndNothingLive(sidecar, stream);
  });

  it("keeps the staged controls for the flown craft once it has no link, however short the delay", async () => {
    const { sidecar } = await buildConnectedSource([STEERABLE]);
    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    await act(async () => {
      emitComms(stream, { connected: false, signalDelay: LIVE_DELAY_S });
    });
    await expectStagedAndNothingLive(sidecar, stream);
  });
});

// ---------------------------------------------------------------------------
describe("CameraFeed -- an order answered after its camera has gone", () => {
  it.each([
    ["the camera is removed", [] as number[], false],
    ["the screen moves to another camera", [43], false],
    ["the camera is kept after its part ended", [], true],
  ])("still tells the operator it was refused when %s", async (_, next, kept) => {
    const { sidecar } = await buildConnectedSource(
      [STEERABLE, ...next.map((flightId) => ({ ...STEERABLE, flightId }))],
    );
    const stream = setupStreamFixture();
    stream.transport.setCommandHandler(() => ({
      success: false,
      errorCode: CommandErrorCode.NotFound,
    }));
    const view = renderFeedWithComms({ flightId: 42 }, stream);
    await act(async () => {
      emitComms(stream, { connected: true, signalDelay: 63 });
    });
    await screen.findByRole("slider", { name: /yaw/i });
    stream.transport.holdCommands();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /commit/i }));
    });
    expect(sentAims(stream)).toContain("kerbcast.setPan");

    await act(async () => {
      if (kept) {
        sidecar.updateCamera(42, {
          partDestroyed: true,
          partEndUt: 1,
        } as Partial<CameraState>);
      } else {
        sidecar.removeCamera(42);
      }
    });
    if (next.length > 0) {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
      });
    }
    await act(async () => {
      stream.transport.answerHeldCommands();
    });
    await act(async () => {});
    expect(view.container.textContent).toContain(
      "Aim the camera refused: nothing here answers to that.",
    );
  });
});

// ---------------------------------------------------------------------------
describe("CameraFeed -- a rate held while the live controls stand down", () => {
  const sleep = (ms: number) =>
    act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });

  async function liveFeed(signalDelay: number) {
    const { sidecar } = await buildConnectedSource([STEERABLE]);
    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    await act(async () => {
      emitComms(stream, { connected: true, signalDelay });
    });
    return { sidecar, stream };
  }

  const hold = () =>
    act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 1 });
      dispatchAction(TEST_INSTANCE_ID, "zoom-in", { kind: "button", value: true });
    });

  const letGo = () =>
    act(async () => {
      dispatchAction(TEST_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 0 });
      dispatchAction(TEST_INSTANCE_ID, "zoom-in", { kind: "button", value: false });
    });

  it.each([
    ["the delay crosses 1 s", { signalDelay: 1.4 }],
    ["the link is lost", { connected: false }],
  ])("stops a camera already moving when %s", async (_, change) => {
    const { sidecar, stream } = await liveFeed(SHORT_DELAY_S);
    await hold();
    await waitFor(
      () => {
        expect(sidecar.lastCommand("set-pan-rate")?.content.yawRate).toBe(1);
        expect(sidecar.lastCommand("set-zoom-rate")?.content.rate).toBe(1);
      },
      { timeout: 1500 },
    );

    await act(async () => {
      emitComms(stream, change);
    });

    await waitFor(() => {
      expect(sidecar.lastCommand("set-pan-rate")?.content.yawRate).toBe(0);
      expect(sidecar.lastCommand("set-zoom-rate")?.content.rate).toBe(0);
    });
    await letGo();
    await sleep(700);
    expect(sidecar.lastCommand("set-pan-rate")?.content.yawRate).toBe(0);
    expect(sidecar.lastCommand("set-zoom-rate")?.content.rate).toBe(0);
  });

  it("never starts a movement still waiting when the delay crosses 1 s", async () => {
    const { sidecar, stream } = await liveFeed(SHORT_DELAY_S);
    await hold();
    await act(async () => {
      emitComms(stream, { signalDelay: 1.4 });
    });
    await screen.findByRole("slider", { name: /yaw/i });
    await sleep(700);
    expect(
      sidecar.commands.filter(
        (c) =>
          (c.type === "set-pan-rate" && c.content.yawRate !== 0) ||
          (c.type === "set-zoom-rate" && c.content.rate !== 0),
      ),
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// CommNet degrade
// ---------------------------------------------------------------------------

describe("CameraFeed: CommNet degrade", () => {
  beforeEach(() => {
    // `requestAnimationFrame` isn't in vitest's default fake-timer set, but
    // the migrated `vessel.comms`/`comms.link` reads only become visible
    // once the provider's rAF-scheduled frame commit runs. Fake it too so
    // `vi.advanceTimersByTime`'s 500ms debounce-advance also flushes that
    // commit, instead of leaving it waiting on the real (unmocked) clock.
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "requestAnimationFrame",
        "cancelAnimationFrame",
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("CommNet degrade 0 when signal is full strength", async () => {
    const { sidecar } = await buildConnectedSource();

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    // Reads are native topics now: emit after mount so the widget's already
    // subscribed, then let the rAF-scheduled store frame commit land.
    await act(async () => {
      emitComms(stream, { signalStrength: 1.0, connected: true });
    });

    // Two SEPARATE advances, not one bulk one: the first flushes the rAF
    // frame commit that makes the emitted comms data visible (the debounce
    // effect can only schedule ITS OWN 500ms timer once React has actually
    // committed that re-render); the second flushes that debounce. A single
    // `advanceTimersByTime` spanning both doesn't work: it fires every timer
    // due within its virtual window in one synchronous sweep, but the
    // debounce timer doesn't exist yet at the moment that sweep computes its
    // schedule; it's created by the effect commit, which needs the `act()`
    // boundary. Bundling both into one act() silently drops the second half.
    await act(async () => {
      vi.advanceTimersByTime(20);
    });
    await act(async () => {
      vi.advanceTimersByTime(501);
    });

    const degradeMsg = sidecar.lastCommand("set-degrade");
    expect(degradeMsg).toBeTruthy();
    expect(degradeMsg?.content.flightId).toBe(42);
    // 1 - 1.0 = 0
    expect(degradeMsg?.content.level).toBe(0);
  });

  it("leaves nothing unhandled when the game restarts before the degrade is sent", async () => {
    const { ds } = await buildConnectedSource();
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    onTestFinished(() => {
      process.off("unhandledRejection", unhandled);
    });
    const handle = ds.getClient().camera(42);
    /* A plain function: a mock handles the rejection of what it returns, which would hide this one. */
    let sent = 0;
    handle.setDegrade = () => {
      sent += 1;
      return Promise.reject(
        new Error("[kerbcast] client disconnected before the control channel opened"),
      );
    };

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);
    await act(async () => {
      emitComms(stream, { signalStrength: 1.0, connected: true });
    });
    await act(async () => {
      vi.advanceTimersByTime(20);
    });
    await act(async () => {
      vi.advanceTimersByTime(501);
    });
    await act(async () => {
      await new Promise((resolve) => setImmediate(resolve));
    });

    expect(sent).toBeGreaterThan(0);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("weak signal maps to a proportional degrade level (1 - signalStrength)", async () => {
    const { sidecar } = await buildConnectedSource();

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    await act(async () => {
      emitComms(stream, { signalStrength: 0.3, connected: true });
    });
    // Two separate advances: see the first test in this describe block for
    // why the rAF-then-debounce cascade needs its own act() boundary.
    await act(async () => {
      vi.advanceTimersByTime(20);
    });
    await act(async () => {
      vi.advanceTimersByTime(501);
    });

    const degradeMsg = sidecar.lastCommand("set-degrade");
    expect(degradeMsg?.content.flightId).toBe(42);
    // 1 - 0.3 = 0.7, clamped to [0, 1]
    expect(degradeMsg?.content.level).toBeCloseTo(0.7);
  });

  it("sends a ground camera's degrade once while its link keeps rendering at 4 Hz", async () => {
    const { sidecar } = await buildConnectedSource([
      makeCamera({
        flightId: 90,
        kind: "command",
        cameraName: "Launchpad camera",
        vesselName: "Kerbal X",
      }),
    ]);
    await act(async () => {
      sidecar.updateCamera(90, {
        commandCentre: {
          stationId: "ground:LaunchPad",
          nodeName: "LaunchPad",
          displayName: "Launchpad",
          body: "Kerbin",
          latitude: -0.0972,
          longitude: -74.5577,
          altitude: 75,
          targetPersistentId: 0,
        },
      } as never);
    });

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 90 }, stream);
    await act(async () => {
      vi.advanceTimersByTime(20);
    });
    await act(async () => {
      stream.emit("commandCentre.roster", [
        { id: "stub", isHome: true },
        { id: "ground:LaunchPad", isHome: false },
      ]);
      stream.emit("commandCentre.separation", {
        pairs: [
          { from: "stub", to: "ground:LaunchPad", oneWaySeconds: 0.01 },
        ],
      });
    });
    await act(async () => {
      vi.advanceTimersByTime(20);
    });

    for (let i = 0; i < 12; i++) {
      await act(async () => {
        stream.emit("comms.delay", { oneWaySeconds: 1 + i });
      });
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
    }

    const duringStream = sidecar.commands.filter(
      (c) => c.type === "set-degrade",
    );
    expect(duringStream).toHaveLength(1);
    expect(duringStream[0].content.level).toBe(0);

    await act(async () => {
      vi.advanceTimersByTime(501);
    });
    expect(sidecar.commands.filter((c) => c.type === "set-degrade")).toHaveLength(
      1,
    );
  });

  it("comm disconnected applies maximum degrade (level 1.0)", async () => {
    const { sidecar } = await buildConnectedSource();

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    await act(async () => {
      emitComms(stream, { signalStrength: 1.0, connected: false });
    });
    // Two separate advances: see the first test in this describe block for
    // why the rAF-then-debounce cascade needs its own act() boundary.
    await act(async () => {
      vi.advanceTimersByTime(20);
    });
    await act(async () => {
      vi.advanceTimersByTime(501);
    });

    const degradeMsg = sidecar.lastCommand("set-degrade");
    expect(degradeMsg?.content.flightId).toBe(42);
    // commConnected === false -> level 1.0 regardless of signalStrength
    expect(degradeMsg?.content.level).toBe(1.0);
  });

  it("auto-mode (flightId: null) degrade targets the auto-picked camera", async () => {
    // When config.flightId is null, the wrapper resolves effectiveFlightId
    // independently (same latch algorithm as the shared component) and routes
    // degrade to the camera actually on screen, not to a null/undefined id.
    const { sidecar } = await buildConnectedSource([
      makeCamera({ flightId: 42, cameraName: "Starboard Cam" }),
    ]);

    const stream = setupStreamFixture();
    // Auto mode: no explicit flightId configured.
    renderFeedWithComms({ flightId: null }, stream);

    await act(async () => {
      emitComms(stream, { signalStrength: 0.5, connected: true });
    });
    // Two separate advances: see the first test in this describe block for
    // why the rAF-then-debounce cascade needs its own act() boundary.
    await act(async () => {
      vi.advanceTimersByTime(20);
    });
    await act(async () => {
      vi.advanceTimersByTime(501);
    });

    const degradeMsg = sidecar.lastCommand("set-degrade");
    // The wrapper should have resolved effectiveFlightId = 42 (the auto-pick)
    // and routed the degrade command there.
    expect(degradeMsg?.content.flightId).toBe(42);
    expect(degradeMsg?.content.level).toBeCloseTo(0.5);
  });

  it("resets degrade to 0 when signal returns with no strength reading (asymmetric-reset regression)", async () => {
    // Reproduces the wedged-decoder bug: a blackout sets degrade to 1.0, then
    // signal returns but no signalStrength value ever arrives on this
    // install (mod load order, RemoteTech override, vanilla CommNet variant
    // -- CommSignal's own comment above documents this same gap). The old
    // branching only reset degrade inside the `typeof signalStrength ===
    // "number"` branch, so this exact case left the browser's H.264 decoder
    // wedged at full degrade forever. The combined level must always resolve
    // once connected, falling back to 0 with no strength reading.
    const { sidecar } = await buildConnectedSource();

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    await act(async () => {
      emitComms(stream, { connected: false });
    });
    // Two separate advances: see the first test in this describe block for
    // why the rAF-then-debounce cascade needs its own act() boundary.
    await act(async () => {
      vi.advanceTimersByTime(20);
    });
    await act(async () => {
      vi.advanceTimersByTime(501);
    });

    expect(sidecar.lastCommand("set-degrade")?.content.level).toBe(1.0);

    // Signal returns; signalStrength is never published for this install.
    await act(async () => {
      emitComms(stream, { connected: true });
    });
    // Two separate advances: see the first test in this describe block for
    // why the rAF-then-debounce cascade needs its own act() boundary.
    await act(async () => {
      vi.advanceTimersByTime(20);
    });
    await act(async () => {
      vi.advanceTimersByTime(501);
    });

    const degradeMsg = sidecar.lastCommand("set-degrade");
    expect(degradeMsg?.content.flightId).toBe(42);
    expect(degradeMsg?.content.level).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Signal quality badge: a panel header badge, distinct from the
// CommNet-degrade effect above (that drives the SDK's video degradation; this
// is purely a readout). Nothing is drawn over the picture. The signal delay
// has no badge here, the dashboard header carries it.
// ---------------------------------------------------------------------------

/** The panel header's text, where the signal badge is drawn. */
function headerText(): string {
  return (
    document.querySelector("[data-panel-header]")?.textContent ?? ""
  ).replace(/\s+/g, " ");
}

/** The text of the framed picture, which no status badge may draw over. */
function frameText(): string {
  return (
    document.querySelector("[data-panel-body] [data-section-full]")
      ?.textContent ?? ""
  ).replace(/\s+/g, " ");
}

describe("CameraFeed: ground camera picture", () => {
  it("delays a ground camera's picture on its receiver, where its frames can be released", async () => {
    vi.stubGlobal(
      "RTCRtpScriptTransform",
      class {
        constructor(
          public worker: unknown,
          public options: unknown,
        ) {}
      },
    );
    vi.stubGlobal(
      "Worker",
      class {
        onmessage = null;
        postMessage() {}
      },
    );
    try {
      const { ds } = await buildConnectedSource([
        makeCamera({ flightId: 42, cameraName: "Launchpad", kind: "command" }),
      ]);
      Object.defineProperty(ds.getClient(), "encodedTransformPath", {
        configurable: true,
        get: () => "script",
      });
      holdStream(ds, 42, "launchpad-camera");
      const handle = ds.getClient().camera(42);
      const setTransform = vi.spyOn(handle, "setEncodedTransform");

      const stream = setupStreamFixture();
      renderFeedWithComms({ flightId: 42 }, stream);

      await waitFor(() =>
        expect(
          setTransform.mock.calls.some(([f]) => typeof f === "function"),
        ).toBe(true),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("CameraFeed: a network whose member on air is a relay the roster does not list", () => {
  const mountRelay = async (sites: unknown[]) => {
    const { sidecar } = await buildConnectedSource([
      makeCamera({ flightId: 4294901760, kind: "command", cameraName: "rig", vesselName: "Rig CamLamp" }),
    ]);
    await act(async () => {
      sidecar.updateCamera(4294901760, {
        commandCentre: {
          stationId: "ground:vessel:1162650813",
          nodeName: "vessel:1162650813",
          displayName: "Rig CamPod",
          body: "Kerbin",
          targetPersistentId: 0,
          network: { state: "ok", vantages: [] },
        },
      } as never);
    });
    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 4294901760 }, stream);
    await act(async () => {
      emitComms(stream, { signalStrength: 1, connected: true });
      stream.emit("commandCentre.roster", [{ id: "stub", isHome: true }]);
      stream.emit("commandCentre.separation", { pairs: [] });
      stream.emit("kerbcast.cameraSites", sites);
    });
  };

  const RELAY = { siteKey: "vessel:1162650813", centre: "vessel:9f98b812-24eb-47a3-a4f1-c0cf04d03d8a" };

  it("claims no lost link and no signal while nothing gives the relay's delay", async () => {
    await mountRelay([]);

    expect(headerText()).not.toContain("NO LINK");
    expect(headerText()).not.toContain("100%");
  });

  it("reads its signal on a page opened with signal delay off", async () => {
    await mountRelay([{ ...RELAY, delaySeconds: 0 }]);

    expect((await screen.findAllByText(/100%/)).length).toBeGreaterThan(0);
    expect(screen.queryByText("NO LINK")).toBeNull();
  });

  it("reads its signal once the relay's delay is known", async () => {
    await mountRelay([
      { siteKey: "vessel:1162650813", centre: "vessel:9f98b812-24eb-47a3-a4f1-c0cf04d03d8a", delaySeconds: 1.8 },
    ]);

    expect((await screen.findAllByText(/100%/)).length).toBeGreaterThan(0);
    expect(screen.queryByText("NO LINK")).toBeNull();
  });
});

describe("CameraFeed: a network whose only member loses its path home", () => {
  const LOST = 1000;
  const RETURNED = 1200;
  const DELAY = 40;

  it("reads its signal until the loss has reached home, then NO LINK until the return has", async () => {
    const { ds, sidecar } = await buildConnectedSource([
      makeCamera({ flightId: 4294901760, kind: "command", cameraName: "rig", vesselName: "rig" }),
    ]);
    allowReceiverDelay(ds);
    await act(async () => {
      sidecar.updateCamera(4294901760, {
        commandCentre: {
          stationId: "ground:vessel:1",
          nodeName: "vessel:1",
          displayName: "Relay",
          body: "Mun",
          targetPersistentId: 0,
          network: { state: "ok", vantages: [] },
        },
      } as never);
    });
    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 4294901760 }, stream);
    const at = { validAt: LOST, deliveredAt: LOST };
    const site = { siteKey: "vessel:1", centre: "vessel:guid", delaySeconds: DELAY, lostUt: LOST };
    const now = async (ut: number) => {
      await act(async () => {
        stream.wall.advanceBy(ut - stream.wall.now());
        stream.store.beginFrame();
        await new Promise((resolve) => setTimeout(resolve, 600));
      });
    };
    await act(async () => {
      stream.wall.advanceBy(LOST - stream.wall.now());
      stream.emit("commandCentre.roster", [{ id: "stub", isHome: true }], at);
      stream.emit("commandCentre.separation", { pairs: [] }, at);
      stream.emit("kerbcast.cameraSites", [site], at);
    });

    await now(LOST + DELAY - 5);
    expect(headerText()).toContain("SIGNAL 100%");

    await now(LOST + DELAY + 1);
    expect(headerText()).toContain("NO LINK");

    await now(RETURNED);
    await act(async () => {
      const back = { validAt: RETURNED, deliveredAt: RETURNED };
      stream.emit("kerbcast.cameraSites", [{ ...site, returnedUt: RETURNED }], back);
    });
    await now(RETURNED + DELAY - 5);
    expect(headerText()).toContain("NO LINK");

    await now(RETURNED + DELAY + 1);
    expect(headerText()).toContain("SIGNAL 100%");
  });
});

describe("CameraFeed: what a network feed says over a picture held by its delay", () => {
  const ID = 4294901760;
  const START = 1000;
  const NEAR = { siteKey: "vessel:1", label: "Near Relay", delay: 2, subject: 11 };
  const FAR = { siteKey: "vessel:2", label: "Far Relay", delay: 40, subject: 22 };
  type Member = typeof NEAR;

  const FRAMES_PER_SECOND = 30;
  const rtpOf = (frame: number) => frame * 3000;

  /* The element's frame callbacks: each frame put on screen is told to whoever asked for the next one. */
  const asked: Array<(now: number, metadata: object) => void> = [];
  beforeEach(() => {
    asked.length = 0;
    Object.assign(HTMLVideoElement.prototype, {
      requestVideoFrameCallback: (cb: (typeof asked)[number]) => asked.push(cb),
      cancelVideoFrameCallback: (handle: number) => {
        asked[handle - 1] = () => {};
      },
    });
  });
  afterEach(() => {
    for (const name of ["requestVideoFrameCallback", "cancelVideoFrameCallback"]) {
      Reflect.deleteProperty(HTMLVideoElement.prototype, name);
    }
    vi.unstubAllGlobals();
  });
  const present = (frame: number) => {
    const due = [...asked];
    asked.fill(() => {});
    for (const cb of due) cb(performance.now(), { rtpTimestamp: rtpOf(frame) });
  };

  async function mountNetwork() {
    const { ds, sidecar } = await buildConnectedSource([
      makeCamera({ flightId: ID, kind: "command", cameraName: "rig", vesselName: "rig" }),
    ]);
    allowReceiverDelay(ds);
    holdStream(ds, ID, "network");
    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: ID }, stream);
    await act(async () => {
      const handle = ds.getClient().camera(ID) as unknown as {
        _setHasSource(has: boolean): void;
        _setStalled(stalled: boolean): void;
      };
      handle._setHasSource(true);
      handle._setStalled(false);
    });
    let frame = 0;
    stream.wall.advanceBy(START - stream.wall.now());
    const stampFrame = (member: Member, captureUt = START + frame / FRAMES_PER_SECOND) =>
      sidecar.fireFrameStamp({
        flightId: ID,
        rtpTimestamp: rtpOf(frame),
        captureUt,
        captureEpoch: 0,
        command: {
          hasFix: true,
          rangeM: member.subject * 1000,
          frameHeightPx: 720,
          framingFits: true,
          occluded: false,
          occluder: "",
          sunlit: true,
          subjectPersistentId: member.subject,
          siteKey: member.siteKey,
          siteLabel: member.label,
          networkState: "ok",
        },
      } as never);
    /* Kerbcast draws from `member` for `seconds`, while the picture on screen is `shown`'s, as late as its delay. */
    const draws = async (member: Member, seconds: number, shown: Member = member) => {
      const last = shown === member ? Number.POSITIVE_INFINITY : frame;
      await act(async () => {
        sidecar.updateCamera(ID, {
          commandCentre: {
            stationId: `ground:${member.siteKey}`,
            nodeName: member.siteKey,
            displayName: member.label,
            body: "Kerbin",
            targetPersistentId: 0,
            targets: [],
            network: { name: "Relay net", state: "ok", vantages: [{ label: member.label, active: true }] },
          },
        } as never);
      });
      for (let second = 0; second < seconds; second += 1) {
        await act(async () => {
          for (let i = 0; i < FRAMES_PER_SECOND; i += 1) {
            frame += 1;
            stampFrame(member);
          }
          stream.wall.advanceBy(1);
          stream.store.beginFrame();
          present(Math.max(1, Math.min(last, frame - shown.delay * FRAMES_PER_SECOND)));
          await new Promise((resolve) => requestAnimationFrame(resolve));
        });
      }
    };
    await act(async () => {
      const at = { validAt: START, deliveredAt: START };
      stream.emit("comms.link", { connected: true }, at);
      stream.emit("comms.delay", { oneWaySeconds: 0 }, at);
      stream.emit("commandCentre.roster", [{ id: "stub", isHome: true }], at);
      stream.emit("commandCentre.separation", { pairs: [] }, at);
      stream.emit(
        "kerbcast.cameraSites",
        [NEAR, FAR].map(({ siteKey, delay }) => ({ siteKey, centre: siteKey, delaySeconds: delay })),
        at,
      );
    });
    const delays = (near: number, far: number) =>
      act(async () => {
        const now = stream.wall.now();
        stream.emit(
          "kerbcast.cameraSites",
          [{ ...NEAR, delay: near }, { ...FAR, delay: far }].map(({ siteKey, delay }) => ({ siteKey, centre: siteKey, delaySeconds: delay })),
          { validAt: now, deliveredAt: now },
        );
      });
    const say = (site: object) =>
      act(async () => {
        const now = stream.wall.now();
        stream.emit("kerbcast.cameraSites", [{ siteKey: FAR.siteKey, centre: FAR.siteKey, delaySeconds: FAR.delay, ...site }], {
          validAt: now,
          deliveredAt: now,
        });
      });
    /* The far member's frames under time warp, each on screen once its own delay has passed. */
    const sent: Array<{ frame: number; ut: number }> = [];
    const warps = async (rate: number, seconds: number) => {
      const perSecond = 6;
      for (let i = 0; i < seconds * perSecond; i += 1) {
        await act(async () => {
          stream.wall.advanceBy(rate / perSecond);
          frame += 1;
          const ut = stream.wall.now();
          sent.push({ frame, ut });
          stampFrame(FAR, ut);
          stream.store.beginFrame();
          const due = sent.filter((s) => s.ut <= ut - FAR.delay).at(-1);
          if (due) present(due.frame);
          await new Promise((resolve) => setTimeout(resolve, 1000 / perSecond));
        });
      }
    };
    /* The pointer crossing the picture between two updates: the tile draws once with nothing of its own changed. */
    const pointerCrosses = async (afterSeconds: number) => {
      const picture = document.querySelector("video") as HTMLElement;
      await act(async () => {
        stream.wall.advanceBy(afterSeconds);
        fireEvent.pointerMove(picture);
        fireEvent.pointerLeave(picture);
      });
    };
    return { draws, delays, say, warps, pointerCrosses, now: () => stream.wall.now() };
  }

  it("clears its static after a loss and a return, though the tile is drawn for another reason as the return arrives", async () => {
    const rate = 50;
    const { draws, say, warps, pointerCrosses, now } = await mountNetwork();
    const covered = () => ({
      static: document.querySelector("canvas[data-kc-lost-signal]") !== null,
      video: document.querySelector("video")?.style.visibility,
    });
    await draws(FAR, 45);
    await warps(rate, 3);
    expect(covered()).toEqual({ static: false, video: "" });

    const lostUt = now();
    await say({ lostUt });
    await warps(rate, 90 / rate + 2);
    expect(covered()).toEqual({ static: true, video: "hidden" });

    const returnedUt = now();
    await say({ lostUt, returnedUt });
    await pointerCrosses(FAR.delay + 1);
    await warps(rate, 90 / rate + 4);
    expect(headerText()).toContain("SIGNAL 100%");
    expect(covered()).toEqual({ static: false, video: "" });
  }, 60_000);

  it.each([
    ["told together, inside one warp step", true],
    ["whose return is never told, only that nothing is lost", false],
  ])("ends with the picture and no words after a loss %s", async (_, together) => {
    const rate = 50;
    const { draws, say, warps, now } = await mountNetwork();
    const covered = () => ({
      static: document.querySelector("canvas[data-kc-lost-signal]") !== null,
      video: document.querySelector("video")?.style.visibility,
    });
    await draws(FAR, 45);
    await warps(rate, 3);

    const lostUt = now();
    if (together) {
      await say({ lostUt: lostUt - 6, returnedUt: lostUt - 2 });
    } else {
      await say({ lostUt });
      await warps(rate, 90 / rate + 2);
      expect(covered()).toEqual({ static: true, video: "hidden" });
      expect(headerText()).toContain("NO LINK");
      await say({});
    }
    await warps(rate, 90 / rate + 4);

    expect(headerText()).toContain("SIGNAL 100%");
    expect(headerText()).not.toContain("NO LINK");
    expect(covered()).toEqual({ static: false, video: "" });
  }, 60_000);

  it("follows signal delay switched off and on again with no lost link at either change", async () => {
    const { draws, delays } = await mountNetwork();
    await draws(FAR, 45);
    await draws(NEAR, 5, FAR);
    expect(frameText()).toContain("Far Relay");

    await delays(0, 0);
    await draws({ ...NEAR, delay: 0 }, 2);
    expect(frameText()).toContain("Near Relay");
    expect(headerText()).toContain("SIGNAL 100%");

    await delays(2, 40);
    await draws(NEAR, 1, { ...NEAR, delay: 1 });
    expect(frameText()).toContain("Near Relay");
    expect(headerText()).toContain("SIGNAL 100%");
  });

  it("names the far member for as long as its picture is still arriving, past the stamps Kerbcast keeps", async () => {
    const { draws } = await mountNetwork();
    await draws(FAR, 45);
    expect(frameText()).toContain("Far Relay");

    await draws(NEAR, 38, FAR);
    expect(frameText()).toContain("Far Relay");
    expect(frameText()).not.toContain("Near Relay");

    await draws(NEAR, 4);
    expect(frameText()).toContain("Near Relay");
  });

  it("names the near member, whose last frame is held, through the hold for the far one's picture", async () => {
    const { draws } = await mountNetwork();
    await draws(NEAR, 5);
    expect(frameText()).toContain("Near Relay");

    await draws(FAR, 38, NEAR);
    expect(frameText()).toContain("Near Relay");

    await draws(FAR, 4);
    expect(frameText()).toContain("Far Relay");
  });
});

describe("CameraFeed: signal quality badge", () => {
  it("draws no signal delay badge: the dashboard header carries the delay", async () => {
    await buildConnectedSource();

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    act(() => {
      emitComms(stream, {
        signalStrength: 1.0,
        connected: true,
        signalDelay: 3.8,
      });
    });

    await screen.findByRole("button", { name: /starboard cam/i });
    await waitFor(() => expect(visibleText()).toContain("100%"));
    expect(screen.queryByLabelText(/signal delay/i)).toBeNull();
    expect(visibleText()).not.toContain("3.8");
  });

  it("shows the signal quality badge as a percentage", async () => {
    await buildConnectedSource();

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    act(() => {
      emitComms(stream, { signalStrength: 0.72, connected: true });
    });

    // `visibleText`, not `findByText`: <Unit> puts the number and its symbol in
    // separate elements with a thin space between, so no single node holds the
    // whole reading. The accessible name is the SPOKEN form, which is the
    // point of routing it through speakQuantity: a screen reader announcing
    // "72 percent" beats one announcing "72 percent-sign".
    await waitFor(() => expect(headerText()).toContain("SIGNAL 72%"));
    expect(frameText()).toMatch(/starboard cam/i);
    expect(frameText()).not.toContain("72%");
  });

  it("shows a clear no-signal state when comm.connected is false", async () => {
    await buildConnectedSource();

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    act(() => {
      emitComms(stream, { signalStrength: 0.72, connected: false });
    });

    await waitFor(() => expect(headerText()).toContain("NO LINK"));
    expect(frameText()).toMatch(/starboard cam/i);
    expect(frameText()).toContain("SIGNAL: NO LINK");
    // The stale strength percentage is not shown alongside a lost link.
    expect(visibleText()).not.toContain("72%");
  });

  it("covers the picture with static while the link is lost and uncovers it when the link returns", async () => {
    const { ds } = await buildConnectedSource();

    const stream = setupStreamFixture();
    const { container } = renderFeedWithComms({ flightId: 42 }, stream);
    const covered = () => container.querySelector("[data-kc-lost-signal]");
    const video = () => container.querySelector("video");

    act(() => {
      emitComms(stream, { signalStrength: 1.0, connected: true });
    });
    await waitFor(() => expect(headerText()).toContain("SIGNAL 100%"));
    await showPicture(ds, stream);
    expect(covered()).toBeNull();

    act(() => {
      emitComms(stream, { signalStrength: 1.0, connected: false });
    });
    await waitFor(() => expect(covered()).not.toBeNull());
    expect(video()?.style.visibility).toBe("hidden");

    act(() => {
      emitComms(stream, { signalStrength: 1.0, connected: true });
    });
    await waitFor(() => expect(covered()).toBeNull());
    expect(video()?.style.visibility).toBe("");
  });

  describe("craft power", () => {
    const covered = () => document.querySelector("[data-kc-lost-signal]");

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    async function mount() {
      const { ds } = await buildConnectedSource();
      const stream = setupStreamFixture();
      renderFeedWithComms({ flightId: 42 }, stream);
      act(() => {
        emitComms(stream, { signalStrength: 1.0, connected: true });
      });
      await waitFor(() => expect(headerText()).toContain("SIGNAL 100%"));
      await showPicture(ds, stream);
      return stream;
    }

    /* A command camera already showing its picture, so no wait for a first one is on static. */
    async function mountCommand() {
      const { ds } = await buildConnectedSource([
        makeCamera({ flightId: 42, kind: "command" as CameraKind }),
      ]);
      allowReceiverDelay(ds);
      const stream = setupStreamFixture();
      renderFeedWithComms({ flightId: 42 }, stream);
      const handle = ds.getClient().camera(42) as unknown as {
        _setHasSource(has: boolean): void;
        _setOutput(stream: MediaStream | null): void;
        _setStalled(stalled: boolean): void;
      };
      await act(async () => {
        emitComms(stream, { signalStrength: 1.0, connected: true, signalDelay: 0 });
        handle._setHasSource(true);
        handle._setOutput({
          getTracks: () => [],
          getVideoTracks: () => [],
        } as unknown as MediaStream);
        handle._setStalled(true);
      });
      await act(async () => handle._setStalled(false));
      await waitFor(() => expect(covered()).toBeNull());
      return stream;
    }

    const charge = (stream: StreamFixture, current: number) => {
      stream.emit("vessel.identity", { name: "Kerbal X" });
      stream.emit("vessel.resources", {
        resources: {
          ElectricCharge: { current, max: 100, active: true },
        },
      });
    };

    it("covers a part camera on the active vessel while its Electric Charge reads empty", async () => {
      const stream = await mount();

      act(() => charge(stream, 0));
      await waitFor(() => expect(covered()).not.toBeNull());

      act(() => charge(stream, 40));
      await waitFor(() => expect(covered()).toBeNull());
    });

    it("does not cover a feed when no Electric Charge is reported", async () => {
      const stream = await mount();

      act(() => {
        stream.emit("vessel.identity", { name: "Kerbal X" });
        stream.emit("vessel.resources", { resources: {} });
      });

      expect(covered()).toBeNull();
    });

    it("does not cover a camera on another vessel", async () => {
      const stream = await mount();

      act(() => {
        stream.emit("vessel.identity", { name: "Another Craft" });
        stream.emit("vessel.resources", {
          resources: { ElectricCharge: { current: 0, max: 100, active: true } },
        });
      });

      expect(covered()).toBeNull();
    });

    it("never covers a command camera for a craft's power", async () => {
      const stream = await mountCommand();

      act(() => charge(stream, 0));

      expect(covered()).toBeNull();
    });

    it("never covers a command camera when the craft loses its link", async () => {
      const stream = await mountCommand();

      act(() => emitComms(stream, { signalStrength: 0, connected: false }));

      expect(covered()).toBeNull();
    });
  });

  it("draws no static for a fault outside the game and does for one inside it", async () => {
    const { ds } = await buildConnectedSource();
    const stream = setupStreamFixture();
    const { container } = renderFeedWithComms({ flightId: 42 }, stream);
    const staticDrawn = () => container.querySelector("[data-kc-lost-signal]");

    await waitFor(() => expect(frameText()).toMatch(/NETWORK|KERBCAST|STALLED/));
    expect(staticDrawn()).not.toBeNull();
    await showPicture(ds, stream);
    await act(async () => {
      (ds.getClient().camera(42) as unknown as { _setStalled(is: boolean): void })._setStalled(true);
    });
    await waitFor(() => expect(frameText()).toMatch(/NETWORK|KERBCAST|STALLED/), {
      timeout: 5000,
    });
    expect(frameText()).not.toContain("SIGNAL: NO LINK");
    expect(staticDrawn()).toBeNull();

    act(() => {
      emitComms(stream, { signalStrength: 1.0, connected: false });
    });
    await waitFor(() => expect(staticDrawn()).not.toBeNull());
    expect(frameText()).toContain("SIGNAL: NO LINK");
  });

  it("says the camera is being re-acquired while its slot is bound again", async () => {
    const { ds } = await buildConnectedSource();
    vi.spyOn(ds, "isReacquiring").mockReturnValue(true);

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    await waitFor(() => expect(frameText()).toContain("RE-ACQUIRING CAMERA"));
  });

  it("drops the signal badge when the camera goes and the feed has nothing to show", async () => {
    const { sidecar } = await buildConnectedSource();

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: null }, stream);

    act(() => {
      emitComms(stream, { signalStrength: 1.0, connected: true });
    });
    await waitFor(() => expect(headerText()).toContain("SIGNAL 100%"));

    act(() => {
      sidecar.setCameras([]);
    });

    // The SDK holds the departed camera on screen briefly before the feed lets go.
    await waitFor(() => expect(frameText()).toContain("No camera feeds"), {
      timeout: KERBCAST_RELEASE_GRACE_MS + 1000,
    });
    await waitFor(() => expect(headerText()).not.toContain("SIGNAL"));
  });
});

// ---------------------------------------------------------------------------
// Station (brokered) mode: the widget runs the SAME hooks, but the data source
// is in brokered mode: the WebRTC handshake relays through the host (the
// `negotiate` seam) and TURN comes from the relay broadcast. Driven by the
// SDK's canonical `MockSidecar` (the protocol-level fake), proving the camera
// UI works on a station, not just the main screen.
// ---------------------------------------------------------------------------

describe("CameraFeed: station (brokered) mode", () => {
  async function buildBrokeredSource(
    cams: Array<{ flightId: number; cameraName: string; vesselName: string }>,
  ): Promise<{ ds: KerbcastDataSource; sidecar: MockSidecar }> {
    const sidecar = new MockSidecar();
    for (const c of cams) {
      sidecar.addCamera({
        flightId: c.flightId,
        cameraName: c.cameraName,
        vesselName: c.vesselName,
        supportsZoom: false,
      });
    }
    const ds = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
    // Brokered: the offer→answer round-trips through the (faked) host instead
    // of a localhost POST.
    ds.attachBroker({ negotiate: (offer) => sidecar.negotiate(offer) });
    registerUplinkHandle("kerbcast", ds);

    await act(async () => {
      await ds.connect();
    });
    await act(async () => {
      sidecar.open(); // hello + camera-snapshot
      sidecar.setConnectionState("connected");
    });
    createdSources.push(ds);
    return { ds, sidecar };
  }

  it("lists the host-relayed cameras and shows the selected one", async () => {
    await buildBrokeredSource([
      { flightId: 42, cameraName: "Starboard Cam", vesselName: "Kerbal X" },
      { flightId: 43, cameraName: "Nose Cam", vesselName: "Kerbal X" },
    ]);

    renderFeed({ flightId: 42 });

    expect(screen.getByRole("heading", { name: "Starboard Cam" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /starboard cam/i }));
    const labels = screen
      .getAllByRole("menuitemradio")
      .map((item) => item.textContent);
    expect(labels).toEqual(["Starboard Cam (Kerbal X)", "Nose Cam (Kerbal X)"]);
  });

  it("subscribes the displayed camera through the broker (slot bound)", async () => {
    const { sidecar } = await buildBrokeredSource([
      { flightId: 42, cameraName: "Starboard Cam", vesselName: "Kerbal X" },
    ]);

    renderFeed({ flightId: 42 });

    // The mounted widget's useKerbcastStream subscribed flightId 42, which the
    // sidecar answered with a slot binding: same dynamic path as the main
    // screen, but every message rode the brokered connection.
    await waitFor(() => {
      expect(sidecar.slotMidFor(42)).toBeDefined();
    });
    expect(sidecar.lastCommand("subscribe", 42)).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Augment slot. CameraFeed exposes an OVERLAY
// slot (`camera-feed.overlay`, over the video). No first-party augment fills it
// (P3/P6): an empty slot renders cleanly, and a test augment registered into it
// appears, receiving the displayed camera's flightID as typed slot props.
// ---------------------------------------------------------------------------

describe("CameraFeed: augment slots (spec §4)", () => {
  it("exposes the slot (empty until an augment registers)", () => {
    // No augment bound → the registry lists none for the slot.
    expect(getAugmentsForSlot("camera-feed.overlay")).toEqual([]);
  });

  it("renders the feed with no augment bound (an empty slot is inert)", async () => {
    await buildConnectedSource();
    renderFeed({ flightId: 42 });

    // The stock feed renders; an empty slot adds nothing over the video.
    await screen.findByRole("button", { name: /starboard cam/i });
    expect(screen.queryByTestId("cam-overlay-augment")).toBeNull();
  });

  it("renders a test augment bound to the overlay slot, passing the displayed camera as slot props", async () => {
    function OverlayAugment({ flightId, width, height }: CameraOverlayContext) {
      return (
        <div data-testid="cam-overlay-augment">
          HUD:{flightId ?? "none"}:{width}x{height}
        </div>
      );
    }
    await buildConnectedSource();
    renderFeed({ flightId: 42 });

    act(() => {
      registerAugment({
        id: "test-cam-overlay",
        augments: "camera-feed.overlay",
        component: OverlayAugment,
      });
    });

    const augment = await screen.findByTestId("cam-overlay-augment");
    // The slot passed the displayed camera's flightID down. The
    // measured size is 0×0 under jsdom's no-op ResizeObserver stub.
    await waitFor(() => expect(augment.textContent).toBe("HUD:42:0x0"));
  });
});

// ---------------------------------------------------------------------------
// Delayed aim controls, drawn OVER the picture.
//
// The widget is media-first: the video is the content and everything else is a
// layer on top of it that stays out of the way until the operator reaches for
// it. These cover the two halves of that: WHEN an aim surface exists at all,
// and when it is visible once it does.
// ---------------------------------------------------------------------------

const STEERABLE = makeCamera({
  flightId: 42,
  cameraName: "Starboard Cam",
  supportsPan: true,
  supportsZoom: true,
  panYaw: 18,
  panPitch: -10,
  panYawMin: -90,
  panYawMax: 90,
  panPitchMin: -45,
  panPitchMax: 45,
  fov: 45,
  fovMin: 10,
  fovMax: 90,
});

/** The layer the aim controls fade on, found from a control inside it. */
function aimLayer(): HTMLElement {
  const bar = screen.getByLabelText("Delayed camera control");
  const layer = bar.closest<HTMLElement>("[data-camera-aim]");
  if (!layer) throw new Error("aim controls are not on a reveal layer");
  return layer;
}

describe("CameraFeed: delayed aim controls", () => {
  it("is a panel, so the aim it commands has a delay rail to travel in", async () => {
    await buildConnectedSource([STEERABLE]);

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    await screen.findByRole("button", { name: /starboard cam/i });
    expect(document.querySelector("[data-panel-rail-frame]")).toBeTruthy();
  });

  it("carries its resting name as the panel title, beside the picker that names the camera", async () => {
    await buildConnectedSource([STEERABLE]);

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    const picker = await screen.findByRole("button", { name: /starboard cam/i });
    expect(picker.getAttribute("aria-haspopup")).toBe("menu");
    const title = document.querySelector("[data-panel-header] h3");
    expect(title?.textContent).toBe("Camera Feed");
    expect(title?.contains(picker)).toBe(false);
  });

  it("still names itself when there is no camera to name", async () => {
    await buildConnectedSource([]);

    renderFeed({ flightId: null });

    await screen.findAllByRole("heading", { name: "Camera Feed" });
    expect(document.querySelector("[data-panel-header] h3")?.textContent).toBe(
      "Camera Feed",
    );
  });

  it("gives a steerable camera an aim surface once the link is delayed", async () => {
    await buildConnectedSource([STEERABLE]);

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    act(() => {
      emitComms(stream, { connected: true, signalDelay: 1.4 });
    });

    expect(
      await screen.findByRole("slider", { name: /field of view/i }),
    ).toBeTruthy();
  });

  it("gives a FIXED camera none, however delayed the link is", async () => {
    // A fixed Hullcam has no aim to give it, and its pan bounds are a set of
    // zeroes rather than an absence, so a gate that only asked whether bounds
    // existed drew three dead 0-degree tapes across every fixed camera's shot.
    await buildConnectedSource([
      makeCamera({ flightId: 42, cameraName: "Nose Cam" }),
    ]);

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    act(() => {
      emitComms(stream, { connected: true, signalDelay: 1.4 });
    });

    await screen.findByRole("button", { name: /nose cam/i });
    expect(screen.queryByLabelText("Delayed camera control")).toBeNull();
  });

  it("keeps the aim controls off the picture until the pointer moves over it", async () => {
    await buildConnectedSource([STEERABLE]);

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    act(() => {
      emitComms(stream, { connected: true, signalDelay: 1.4 });
    });

    const bar = await screen.findByLabelText("Delayed camera control");
    expect(aimLayer().style.opacity).toBe("0");

    // Fired on a descendant and read on the layer: the reveal is held on the
    // feed, which is what makes it the same signal the kerbcast SDK's own
    // controls come back on, so the two clusters appear together.
    fireEvent.pointerMove(bar);
    expect(aimLayer().style.opacity).toBe("1");

    fireEvent.pointerLeave(bar);
    expect(aimLayer().style.opacity).toBe("0");
  });

  it("reveals them for the keyboard too, and never takes them out of the tree", async () => {
    // The fade is opacity and nothing else. A pointer-only affordance would
    // leave a keyboard operator dialling a camera they cannot see, and a
    // `display: none` one would leave them unable to reach it at all.
    await buildConnectedSource([STEERABLE]);

    const stream = setupStreamFixture();
    renderFeedWithComms({ flightId: 42 }, stream);

    act(() => {
      emitComms(stream, { connected: true, signalDelay: 1.4 });
    });

    const yaw = await screen.findByRole("slider", { name: /yaw/i });
    expect(aimLayer().style.opacity).toBe("0");
    // Reachable while faded out, so it is still announced and still tabbable.
    expect(yaw.tabIndex).toBe(0);

    act(() => yaw.focus());
    expect(aimLayer().style.opacity).toBe("1");
  });
});

// ---------------------------------------------------------------------------
// Frame shape and the render size asked of the sidecar, in a tile shaped like a
// half-width phone cell: narrow and tall.
// ---------------------------------------------------------------------------

describe("CameraFeed: frame shape in a narrow, tall tile", () => {
  const PHONE_HALF_TILE = { width: 170, height: 400 };
  let tile = PHONE_HALF_TILE;
  const observers: Array<{
    callback: ResizeObserverCallback;
    targets: Element[];
  }> = [];

  /**
   * What a layout engine would give each observed element: an element sized in
   * px by its own style (the frame) has that size, anything inside it fills it,
   * and anything else is the tile.
   */
  function boxOf(el: Element): { width: number; height: number } {
    for (let at: Element | null = el; at; at = at.parentElement) {
      const style = (at as HTMLElement).style;
      if (style?.width.endsWith("px") && style.height.endsWith("px")) {
        return {
          width: Number.parseFloat(style.width),
          height: Number.parseFloat(style.height),
        };
      }
    }
    return tile;
  }

  function layout() {
    for (const observer of observers) {
      const entries = observer.targets.map((target) => {
        const { width, height } = boxOf(target);
        return {
          target,
          contentRect: { width, height } as DOMRectReadOnly,
        } as ResizeObserverEntry;
      });
      if (entries.length > 0) {
        observer.callback(entries, {} as ResizeObserver);
      }
    }
  }

  async function settle() {
    await act(async () => {
      layout();
      await new Promise((resolve) => setTimeout(resolve, 260));
    });
  }

  beforeEach(() => {
    tile = PHONE_HALF_TILE;
    observers.length = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private readonly entry: {
          callback: ResizeObserverCallback;
          targets: Element[];
        };
        constructor(callback: ResizeObserverCallback) {
          this.entry = { callback, targets: [] };
          observers.push(this.entry);
        }
        // A real observer reports every new target once, before the next paint.
        observe(target: Element) {
          this.entry.targets.push(target);
          const { callback } = this.entry;
          queueMicrotask(() => {
            const { width, height } = boxOf(target);
            callback(
              [
                {
                  target,
                  contentRect: { width, height } as DOMRectReadOnly,
                } as ResizeObserverEntry,
              ],
              this as unknown as ResizeObserver,
            );
          });
        }
        unobserve() {}
        disconnect() {
          this.entry.targets.length = 0;
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function frameOf(video: HTMLVideoElement): HTMLElement {
    for (let at = video.parentElement; at; at = at.parentElement) {
      if (at.style.width.endsWith("px")) return at;
    }
    throw new Error("no sized frame around the video");
  }

  function sizeReports(sidecar: MockSidecar) {
    return sidecar.commands
      .filter((c) => c.type === "report-display-size")
      .map((c) => (c as { content: { width: number; height: number } }).content);
  }

  /** Mounts the feed in the tile and waits for its first request. */
  async function mountFeed() {
    const { sidecar } = await buildConnectedSource();
    const { container } = renderFeed({ flightId: 42 });
    await screen.findByRole("button", { name: /starboard cam/i });
    await settle();
    await settle();
    const video = container.querySelector("video");
    if (!video) throw new Error("no video element");
    return { sidecar, video };
  }

  /**
   * The stream changes size the two ways it can be seen: the `<video>`'s own
   * frame dimensions, and the size the sidecar says it is rendering.
   */
  async function streamBecomes(
    sidecar: MockSidecar,
    video: HTMLVideoElement,
    width: number,
    height: number,
  ) {
    Object.defineProperty(video, "videoWidth", {
      value: width,
      configurable: true,
    });
    Object.defineProperty(video, "videoHeight", {
      value: height,
      configurable: true,
    });
    await act(async () => {
      sidecar.updateCamera(42, { renderWidth: width, renderHeight: height });
      video.dispatchEvent(new Event("loadedmetadata"));
      video.dispatchEvent(new Event("resize"));
    });
    await settle();
  }

  it("letterboxes a 16:9 frame from the tile's width and asks for one 16:9 size", async () => {
    const { sidecar, video } = await mountFeed();
    expect(frameOf(video).style.width).toBe("162px");
    expect(frameOf(video).style.height).toBe("92px");
    expect(sizeReports(sidecar)).toEqual([
      { flightId: 42, width: 240, height: 136 },
    ]);
  });

  it("sends no request when the stream comes back smaller, larger or another shape", async () => {
    const { sidecar, video } = await mountFeed();
    const before = sizeReports(sidecar).length;

    for (const [w, h] of [
      [96, 54],
      [1920, 1080],
      [160, 120],
      [176, 400],
    ] as const) {
      await streamBecomes(sidecar, video, w, h);
      expect(frameOf(video).style.width).toBe("162px");
      expect(frameOf(video).style.height).toBe("92px");
    }

    expect(sizeReports(sidecar).length - before).toBe(0);
  });

  it("sends nothing at all while the tile holds still and the stream flips between two sizes", async () => {
    const { sidecar, video } = await mountFeed();
    const before = sizeReports(sidecar);

    for (let i = 0; i < 6; i++) {
      await streamBecomes(sidecar, video, ...(i % 2 ? [176, 128] : [176, 96]) as [number, number]);
    }

    expect(sizeReports(sidecar)).toEqual(before);
  });

  it("sends exactly one request, sized from the tile, for a resize dragged across several sizes", async () => {
    const { sidecar } = await mountFeed();
    const before = sizeReports(sidecar).length;

    for (const width of [240, 280, 320]) {
      tile = { width, height: 400 };
      await act(async () => layout());
    }
    await settle();
    await settle();

    expect(sizeReports(sidecar).slice(before)).toEqual([
      { flightId: 42, width: 320, height: 180 },
    ]);
  });

  it("asks once for the fullscreen size on entering fullscreen and once for the tile's on leaving", async () => {
    const { sidecar, video } = await mountFeed();
    const before = sizeReports(sidecar).length;
    const wrap = frameOf(video).parentElement as HTMLElement;
    wrap.getBoundingClientRect = () =>
      ({ width: 1200, height: 675 }) as DOMRect;
    const setFullscreen = (el: Element | null) =>
      Object.defineProperty(document, "fullscreenElement", {
        value: el,
        configurable: true,
      });

    setFullscreen(wrap);
    await act(async () => {
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    await settle();
    expect(sizeReports(sidecar).slice(before)).toEqual([
      { flightId: 42, width: 1200, height: 676 },
    ]);

    setFullscreen(null);
    await act(async () => {
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    await settle();
    expect(sizeReports(sidecar).slice(before)).toEqual([
      { flightId: 42, width: 1200, height: 676 },
      { flightId: 42, width: 240, height: 136 },
    ]);
  });
});

/*
 * Last in the file: the video delay remembers for the life of the page that no
 * Worker could be made, which is true of jsdom, so a test that stubs a Worker
 * in has to run before these.
 */
describe("CameraFeed: controls over a covered picture", () => {
  it.each([
    ["with no link", { signalStrength: 0.7, connected: false }, "SIGNAL: NO LINK"],
    [
      "this browser cannot delay",
      { signalStrength: 0.7, connected: true, signalDelay: 4 },
      "CANNOT DELAY VIDEO",
    ],
  ])("the camera arrows take a click on a feed %s", async (_name, comms, label) => {
    const { ds } = await buildConnectedSource([
      makeCamera({ flightId: 42, cameraName: "Starboard Cam" }),
      makeCamera({ flightId: 43, cameraName: "Nose Cam" }),
    ]);
    holdStream(ds, 42, "starboard");
    const stream = setupStreamFixture();
    const { container } = renderStatefulFeed({ flightId: 42 }, stream);
    act(() => {
      stream.emit("kerbcast.cameras", [{ cameraId: 42 }]);
      emitComms(stream, comms);
    });
    await waitFor(() => expect(frameText()).toContain(label));

    expect(layersOverTheArrows(container)).toEqual([]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /next camera/i }));
    });
    expect(screen.getByRole("heading", { name: "Nose Cam" })).toBeTruthy();
  });
});

// Last in the file: a camera that could not be delayed stays so for its id.
describe("CameraFeed -- camera controls on a feed this browser cannot delay", () => {
  it.each([4, SHORT_DELAY_S])(
    "shows the staged controls on a feed this browser cannot delay, at %s s",
    async (signalDelay) => {
      const { ds, sidecar } = await buildConnectedSource([STEERABLE]);
      holdStream(ds, 42, "starboard");
      const stream = setupStreamFixture();
      const { container } = renderStatefulFeed({ flightId: 42 }, stream);
      await act(async () => {
        stream.emit("kerbcast.cameras", [{ cameraId: 42 }]);
        emitComms(stream, { connected: true, signalDelay });
      });
      await waitFor(() =>
        expect(container.textContent).toContain("CANNOT DELAY VIDEO"),
      );
      expect(
        container.querySelector<HTMLElement>("[data-camera-aim]")?.style
          .visibility,
      ).not.toBe("hidden");
      await expectStagedAndNothingLive(sidecar, stream);
    },
  );
});
