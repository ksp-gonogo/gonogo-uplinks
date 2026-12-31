// Render-time setup for this Uplink's own scenes.
//
// The one Uplink whose widget cannot be photographed off the stream alone.
// `CameraFeed` shows a WebRTC track, so what puts it in its real has-a-feed
// state is a live `MediaStream` and a sidecar session that delivered it, and
// neither is a topic. This stands both up: the kerbcast SDK's own `MockSidecar`,
// the same fake the vitest suite drives, plus a canvas painting a camera view
// into `captureStream()`, which is a thing only a real browser can do.
//
// The scene's own shape still comes from its fixture. What is here is the fake
// nobody else could write, which is what this file is for.
import { type MockCameraInit, MockSidecar } from "@ksp-gonogo/kerbcast/testing";
import { dispatchAction, registerUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import { defineRenderSetup } from "@ksp-gonogo/uplink-tools/render-probe";
import { type HistoryFrameFacts, noteHistoryFrame } from "./src/CameraFeed/historyFrame";
import { noteFrameReceived } from "./src/CameraFeed/unheardCameras";
import { KerbcastDataSource } from "./src/KerbcastDataSource";

/**
 * The scenes whose camera is on another craft: the selected camera, and the
 * camera of the craft being flown that sits beside it in the sidecar's list.
 */
const OTHER_CRAFT = new Set([
  "camera-feed-other-craft",
  "camera-feed-other-craft-no-link",
  "camera-feed-other-craft-unplaced",
]);

/** The scene of a camera on another craft that delivered frames before its link went silent. */
const STREAMED_THEN_SILENT_SCENE = "camera-feed-other-craft-no-link";

/** The history scenes: what the frame on screen says about the record, and the mark's look where it shows. */
const HISTORY: Record<
  string,
  HistoryFrameFacts & { partDestroyed?: true }
> = {
  "history-mark": { fromRecord: true, undrawn: null, heldSeconds: null },
  "history-record": { fromRecord: true, undrawn: "no-record", heldSeconds: null },
  "history-part-absent": { fromRecord: true, undrawn: "part-absent", heldSeconds: null },
  "history-lost": { fromRecord: true, undrawn: "part-ended", heldSeconds: null, partDestroyed: true },
  "history-withheld-long": { fromRecord: false, undrawn: "withheld", heldSeconds: null },
  "history-held": { fromRecord: true, undrawn: null, heldSeconds: 250 },
};

/**
 * The camera each scene is of, by fixture name.
 *
 * What varies between these scenes is the camera's capabilities rather than
 * anything on the stream, and a camera is not a topic: it arrives over the
 * sidecar's own channel. So the scene picks its camera here, by the fixture's
 * own name, which is the one thing the setup is told about the scene it is
 * about to feed.
 */
const CAMERAS: Record<string, MockCameraInit> = {
  "camera-feed-steerable": {
    ...base(),
    supportsZoom: true,
    supportsPan: true,
    fovMin: 10,
    fovMax: 90,
    panYaw: 18,
    panPitch: -10,
    panYawMin: -90,
    panYawMax: 90,
    panPitchMin: -45,
    panPitchMax: 45,
  },
  "camera-feed-steerable-locked": {
    ...base(),
    supportsZoom: true,
    supportsPan: true,
    fovMin: 10,
    fovMax: 90,
    panYaw: 18,
    panPitch: -10,
    panYawMin: -90,
    panYawMax: 90,
    panPitchMin: -45,
    panPitchMax: 45,
    commandTrack: { authority: { owner: "gonogo" }, hasFix: true, occluded: false } as MockCameraInit["commandTrack"],
  },
  "camera-feed-fixed": {
    ...base(),
    cameraName: "Nose Cam",
    supportsZoom: false,
    supportsPan: false,
  },
  ...Object.fromEntries(
    [...OTHER_CRAFT].map((name) => [
      name,
      {
        ...base(),
        flightId: 43,
        cameraName: "Relay Cam",
        vesselName: "Munar Relay",
        supportsZoom: true,
        supportsPan: true,
        fovMin: 10,
        fovMax: 90,
        panYaw: 0,
        panPitch: 0,
        panYawMin: -90,
        panYawMax: 90,
        panPitchMin: -45,
        panPitchMax: 45,
      } satisfies MockCameraInit,
    ]),
  ),
  ...Object.fromEntries(
    [
      "feed-state-live",
      "feed-state-no-telemetry",
      "feed-state-no-link",
      "feed-state-no-power",
      "feed-state-connecting",
      "feed-state-kerbcast-unreachable",
      "feed-state-no-video-yet",
      "feed-state-not-sending",
      "feed-state-no-signal",
      "feed-state-telemetry-late",
      "feed-state-telemetry-late-playing",
      "feed-state-cannot-delay",
      ...Object.keys(HISTORY),
    ].map((name) => [
      name,
      { ...base(), supportsZoom: false, supportsPan: false } satisfies MockCameraInit,
    ]),
  ),
  "docking-camera-behind-reticle": {
    ...base(),
    flightId: 42,
    partTitle: "Clamp-O-Tron Docking Port",
    cameraName: "Port Cam",
    supportsZoom: false,
    supportsPan: false,
  },
  "camera-feed-stick-hold": {
    ...base(),
    supportsZoom: true,
    supportsPan: true,
    fovMin: 10,
    fovMax: 90,
    panYaw: 0,
    panPitch: -10,
    panYawMin: -90,
    panYawMax: 90,
    panPitchMin: -45,
    panPitchMax: 45,
  },
};

/**
 * Everything a camera carries that is not about how it can be steered.
 *
 * The render size is the shipped one, not a round number: kerbcast's own
 * `KerbcastSettings` defaults `Width`/`Height` to 1024x576, and every camera
 * takes those unless a part-specific override says otherwise. It matters here
 * because the widget's frame now holds the camera's aspect, so a fixture that
 * declared a square camera was a picture of a shape no shipped install
 * produces.
 */
function base(): MockCameraInit {
  return {
    flightId: 42,
    partTitle: "Hullcam Mk1",
    cameraName: "Starboard Cam",
    vesselName: "Kerbal X",
    renderWidth: 1024,
    renderHeight: 576,
    operatorWidth: 1024,
    operatorHeight: 576,
    fov: 45,
    encoderBitrateBps: 1_500_000,
  };
}

const FEED_W_PX = 512;
const FEED_H_PX = 288;

/**
 * The scene whose subject is a held input, which the fixture format cannot
 * express on its own.
 *
 * A `_scene.steps` entry can wait, click, or hold a pointer on a control; there
 * is no step that dispatches a component action, so a film of what a bound
 * stick does to the staged wheel cannot be written as a fixture. This reaches
 * the same registry the serial-input platform dispatches through and drives the
 * real action, which is the one fake this harness exists to let an Uplink write.
 * Everything the camera then does is the widget's own code: the gesture is real,
 * only the thumb is ours.
 */
const STICK_HOLD_SCENE = "camera-feed-stick-hold";

/** The instance id the render probe mounts a widget under. */
const PROBE_INSTANCE_ID = "probe";

/** Roughly how long the stick is held, ms, against the scene's own frame clock. */
const STICK_HOLD_MS = 1400;

let stickReleaseTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Push the yaw stick fully right, and centre it partway through the film.
 *
 * Wall-clock rather than frame-indexed, because the driver owns the frame loop
 * and an Uplink's setup cannot see it. That fixes only where in the film the
 * release lands, not whether it happens: both halves of the gesture are real
 * dispatches through the real handler.
 */
function holdThenReleaseStick(): void {
  // A keyboard operator's reveal, and the deterministic one: the cluster is
  // faded out until the feed is hovered or focused, and a hover set before the
  // driver resizes the viewport may not survive it.
  document
    .querySelector<HTMLElement>('[role="slider"][aria-label="Yaw"]')
    ?.focus();
  dispatchAction(PROBE_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 1 });
  stickReleaseTimer = setTimeout(() => {
    dispatchAction(PROBE_INSTANCE_ID, "pan-yaw", { kind: "analog", value: 0 });
  }, STICK_HOLD_MS);
}

/** The scenes of a feed whose picture has stopped, and what each has arriving: video frames, Kerbcast's clock, and how far that clock runs ahead of the telemetry on this screen. */
const STOPPED: Record<string, { video: boolean; clockAheadSeconds: number | null }> = {
  "feed-state-not-sending": { video: false, clockAheadSeconds: 0 },
  "feed-state-no-signal": { video: true, clockAheadSeconds: 0 },
  "feed-state-telemetry-late": { video: true, clockAheadSeconds: 6 },
};

/** The scenes that hear Kerbcast's clock while the picture plays, by how far it runs ahead of the telemetry on this screen. */
const CLOCK_AHEAD: Record<string, number> = {
  "feed-state-telemetry-late-playing": 6,
  "feed-state-cannot-delay": 0,
};

let source: KerbcastDataSource | null = null;
let feedTimer: ReturnType<typeof setInterval> | null = null;
let mockSidecar: MockSidecar | null = null;
let hidden: Record<string, unknown> | null = null;
let rafId = 0;
let realFetch: typeof fetch | null = null;

/**
 * A camera view: a star field and a planet limb rising into frame.
 *
 * Deliberately synthetic rather than a captured still. What the scenes are of is
 * the chrome over the feed, and a recognisably-drawn backdrop reads as "a feed
 * is here" without anyone mistaking it for a real capture.
 */
function paintScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
): void {
  ctx.fillStyle = "#05070d";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(205,222,255,0.75)";
  for (let i = 0; i < 90; i++) {
    const size = 1 + (i % 2);
    ctx.fillRect((i * 71 + 11) % w, (i * 97 + 30) % (h * 0.66), size, size);
  }
  const limb = ctx.createLinearGradient(0, h * 0.6, 0, h);
  limb.addColorStop(0, "#2f72a0");
  limb.addColorStop(1, "#0c2230");
  ctx.fillStyle = limb;
  ctx.beginPath();
  ctx.ellipse(
    w / 2,
    h * 1.25 + Math.sin(t) * 6,
    w * 0.95,
    h * 0.7,
    0,
    Math.PI,
    2 * Math.PI,
  );
  ctx.fill();
  ctx.strokeStyle = "rgba(130,190,235,0.55)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(
    w / 2,
    h * 1.25 + Math.sin(t) * 6,
    w * 0.95,
    h * 0.7,
    0,
    Math.PI,
    2 * Math.PI,
  );
  ctx.stroke();
}

/** A live `captureStream`, so the widget is in its real has-a-track state
 *  rather than in one only this harness can produce. */
function startCanvasStream(): MediaStream {
  const canvas = document.createElement("canvas");
  canvas.width = FEED_W_PX;
  canvas.height = FEED_H_PX;
  canvas.style.cssText = `position:fixed;left:-9999px;top:0;width:${FEED_W_PX}px;height:${FEED_H_PX}px;`;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("kerbcast render setup: no 2d context");
  let t = 0;
  const draw = (): void => {
    t += 0.02;
    paintScene(ctx, FEED_W_PX, FEED_H_PX, t);
    rafId = requestAnimationFrame(draw);
  };
  draw();
  return canvas.captureStream(30);
}

/** How often the stand-in camera reports a frame on screen, ms. */
const PRESENTED_FRAME_MS = 100;

/** Long enough for the widget to take a reported frame for its first picture, which it does 700 ms after one it cannot identify. */
const FIRST_PICTURE_MS = 1200;

/** Long enough for a picture to have run 5 s without a stop, after which a stop is marked as stale. */
const SETTLED_PICTURE_MS = 6500;

/** Long enough for the words that wait 5 s before they are drawn. */
const LASTED_WORDS_MS = 5500;

let restoreFrameCallbacks: (() => void) | null = null;
let restoreClock: (() => void) | null = null;

/**
 * Report frames as presented by every `<video>`.
 *
 * Headless Chromium decodes nothing from a `captureStream`, so no frame callback
 * ever fires, and the widget keeps its static up until a picture has been on
 * screen. The picture these scenes show is the one painted below, so the harness
 * is also what says a frame of it arrived.
 */
function presentFrames(): void {
  const proto = HTMLVideoElement.prototype;
  const request = proto.requestVideoFrameCallback;
  const cancel = proto.cancelVideoFrameCallback;
  proto.requestVideoFrameCallback = (callback) =>
    window.setTimeout(
      () => callback(performance.now(), {} as VideoFrameCallbackMetadata),
      PRESENTED_FRAME_MS,
    );
  proto.cancelVideoFrameCallback = (handle) => window.clearTimeout(handle);
  restoreFrameCallbacks = () => {
    proto.requestVideoFrameCallback = request;
    proto.cancelVideoFrameCallback = cancel;
  };
}

/**
 * A drawn backdrop between the video and the chrome.
 *
 * Headless Chromium does not paint a `captureStream` into a `<video>`, so the
 * element is there, in its real state, and black. A canvas inserted as the
 * video's next sibling stacks above it and below the controls, which is what
 * makes the feed visible in the picture. The widget itself is untouched.
 */
function paintFeedBackdrop(): void {
  const video = document.querySelector("video");
  const stage = video?.parentElement;
  if (!video || !stage) return;
  const rect = stage.getBoundingClientRect();
  const backdrop = document.createElement("canvas");
  backdrop.width = Math.max(2, Math.round(rect.width));
  backdrop.height = Math.max(2, Math.round(rect.height));
  backdrop.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;";
  const ctx = backdrop.getContext("2d");
  if (ctx) paintScene(ctx, backdrop.width, backdrop.height, 0.6);
  stage.insertBefore(backdrop, video.nextSibling);
}

export default defineRenderSetup({
  async beforeScene({ scene, starve }) {
    // A starved scene gets no sidecar at all, which is the point of the
    // comparison: a widget that looks the same with and without a camera is a
    // picture of the chrome rather than of a feed.
    if (starve) return;
    presentFrames();
    const camera = CAMERAS[scene.fixture];
    if (!camera) {
      throw new Error(
        `kerbcast render setup: no camera for scene "${scene.fixture}". Add ` +
          "one to CAMERAS, keyed by the fixture's own file name.",
      );
    }
    const sidecar = new MockSidecar().withNetworks([]);
    mockSidecar = sidecar;
    if (OTHER_CRAFT.has(scene.fixture)) {
      sidecar.addCamera({ ...base(), supportsZoom: true, supportsPan: true });
    }
    sidecar.addCamera(camera);
    source = new KerbcastDataSource({ port: 1 }, sidecar.createTransport());
    // The handle, not `registerDataSource`: the feed's own hooks reach the
    // source by handle, so a source registered only as a DataSource is a source
    // the widget never finds, and the render is of the no-cameras state.
    registerUplinkHandle("kerbcast", source);

    // The connect handshake: the `/offer` answer names the camera so the
    // client opens a track for the one it is about to learn about.
    realFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      if (scene.fixture === "feed-state-kerbcast-unreachable") {
        throw new TypeError("Failed to fetch");
      }
      return MockSidecar.makeOfferResponse(
        OTHER_CRAFT.has(scene.fixture) ? [42, camera.flightId] : [camera.flightId],
      );
    }) as typeof fetch;

    if (scene.fixture === "feed-state-cannot-delay") {
      const scope = globalThis as Record<string, unknown>;
      hidden = {};
      for (const name of [
        "RTCRtpScriptTransform",
        "MediaStreamTrackProcessor",
        "MediaStreamTrackGenerator",
        "VideoTrackGenerator",
        "Worker",
      ]) {
        hidden[name] = scope[name];
        scope[name] = undefined;
      }
    }

    // The track follows the subscription rather than the registration order:
    // the client binds a camera to a slot mid, and that is the mid its media
    // has to arrive on. Set before connecting, since the bind happens during it.
    const track = startCanvasStream().getVideoTracks()[0];
    sidecar.onSubscribe((_flightId, mid) => {
      if (scene.fixture === "feed-state-no-video-yet") return;
      if (track) sidecar.deliverTrack(mid, track);
    });

    // Headless Chromium decodes no frame from the stand-in track, so the scene
    // that shows a camera which streamed and then lost its link says so here.
    if (scene.fixture === STREAMED_THEN_SILENT_SCENE) noteFrameReceived(43);

    if (scene.fixture === "feed-state-kerbcast-unreachable") {
      await source.connect().catch(() => {});
      return;
    }
    await source.connect();
    // Opening the channel is what pushes hello and the camera snapshot.
    sidecar.open();
    sidecar.setConnectionState("connected");

    if (scene.fixture === "feed-state-connecting") {
      sidecar.setConnectionState("disconnected");
    }
  },

  async afterMount({ scene, starve }) {
    if (starve) return;
    // The snapshot has to reach the widget and the track has to attach before
    // there is a `<video>` to sit behind.
    /* Started here, after the mount: an interval started before it stops when
       the scene mounts. The harness's view clock reads the game's present as
       zero, so Kerbcast's clock is sent as the seconds it runs ahead. */
    const stopped = STOPPED[scene.fixture];
    const ahead = stopped
      ? stopped.clockAheadSeconds
      : (CLOCK_AHEAD[scene.fixture] ?? null);
    const sidecar = mockSidecar;
    if (sidecar && (stopped || ahead !== null)) {
      /* The count moves on each read, since an interval set here does not
         keep firing once the scene is drawn. */
      let frames = 300;
      const client = source?.getClient();
      if (client) {
        const read = client.inboundVideoStats.bind(client);
        client.inboundVideoStats = async () => {
          if (!stopped || stopped.video) frames += 15;
          sidecar.setInboundStats(42, {
            framesReceived: frames,
            packetsReceived: frames * 12,
            framesDecoded: frames,
          });
          return read();
        };
      }
      const tick = (): void => {
        if (ahead !== null) {
          sidecar.fireSettingsState({
            throttleMainScreen: false,
            captureUt: ahead,
            captureEpoch: 1,
            timeWarpRate: 1,
          });
        }
        // The stand-in track decodes no frame in a headless browser, so the
        // camera's own stall flag is set here for the scenes of a stopped picture.
        if (stopped) {
          (
            source?.getClient().camera(42) as unknown as {
              _setStalled(on: boolean): void;
            }
          )._setStalled(true);
        }
      };
      // A picture that stops has been on screen first, and long enough to have
      // settled. No picture has reached the no-signal scene, so it stops from
      // the start.
      if (stopped && scene.fixture !== "feed-state-no-signal") {
        await new Promise((resolve) => setTimeout(resolve, SETTLED_PICTURE_MS));
      }
      tick();
      feedTimer = setInterval(tick, 500);
    }
    await new Promise((resolve) =>
      setTimeout(
        resolve,
        scene.fixture === "feed-state-no-signal"
          ? LASTED_WORDS_MS
          : scene.fixture.startsWith("feed-state-")
            ? 4500
            : FIRST_PICTURE_MS,
      ),
    );
    /* A picture that was on screen and then stopped stays there, as the last frame. */
    if (stopped && scene.fixture !== "feed-state-no-signal") {
      paintFeedBackdrop();
      return;
    }
    if (
      scene.fixture === "feed-state-no-signal" ||
      scene.fixture === "feed-state-no-video-yet" ||
      scene.fixture === "feed-state-no-telemetry"
    ) {
      return;
    }
    const history = HISTORY[scene.fixture];
    if (!history) {
      paintFeedBackdrop();
      if (scene.fixture === STICK_HOLD_SCENE) holdThenReleaseStick();
      return;
    }
    // A frame the record cannot draw arrives black, so nothing is painted for it.
    const { partDestroyed, ...frame } = history;
    const black = frame.undrawn !== null && frame.undrawn !== "withheld";
    if (!black) paintFeedBackdrop();
    // Each of these is something that happens to a camera already on screen.
    await new Promise((resolve) => setTimeout(resolve, FIRST_PICTURE_MS));
    noteHistoryFrame(42, frame);
    if (partDestroyed) mockSidecar?.destroyCamera(42);
    await new Promise((resolve) => setTimeout(resolve, PRESENTED_FRAME_MS));
    // The renderer holds `performance.now()` still, so it is moved on past the
    // words' wait for their own timer to find it passed.
    const held = performance.now;
    const later = held.call(performance) + LASTED_WORDS_MS;
    performance.now = () => later;
    restoreClock = () => {
      performance.now = held;
    };
    await new Promise((resolve) => setTimeout(resolve, LASTED_WORDS_MS));
  },

  afterScene() {
    noteHistoryFrame(42, null);
    restoreClock?.();
    restoreClock = null;
    restoreFrameCallbacks?.();
    restoreFrameCallbacks = null;
    if (stickReleaseTimer !== null) {
      clearTimeout(stickReleaseTimer);
      stickReleaseTimer = null;
    }
    if (feedTimer !== null) {
      clearInterval(feedTimer);
      feedTimer = null;
    }
    if (hidden) {
      Object.assign(globalThis, hidden);
      hidden = null;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (realFetch) {
      globalThis.fetch = realFetch;
      realFetch = null;
    }
    source?.disconnect();
    source = null;
    mockSidecar = null;
  },
});
