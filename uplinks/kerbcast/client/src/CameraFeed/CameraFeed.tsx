import { CameraKind, type CameraState } from "@ksp-gonogo/kerbcast";
import {
  type CameraFeedHandle,
  isCameraDestroyed,
  KerbcastProvider,
  type KerbcastSubscriptions,
  CameraFeed as SharedCameraFeed,
} from "@ksp-gonogo/kerbcast-react";
import type {
  ActionDefinition,
  ComponentProps,
  TopicPayload,
  Value,
} from "@ksp-gonogo/sitrep-sdk";
import {
  AugmentSlot,
  currentMode,
  delayVisibility,
  getUplinkHandle,
  logger,
  observedValue,
  useActionInput,
  useLatestValue,
  useObservedVantage,
  useTelemetry,
  useViewClockOptional,
  useViewUt,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge,
  FramedDisplay,
  Panel,
  type PanelBadge,
  Section,
  speakQuantity,
  useElementSize,
  usePrefersReducedMotion,
  writeQuantity,
} from "@ksp-gonogo/ui-kit";
import {
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  CameraSetpoint,
  CameraSetpointAxes,
  CameraSetpointBounds,
} from "../CameraSetpoint/CameraSetpointInput.js";
import {
  CameraSetpointSurface,
  type CameraSetpointSurfaceHandle,
} from "../CameraSetpoint/CameraSetpointSurface.js";
import { useCameraEndHeld, useCameraPartDestroyed } from "../hooks/useCameraEndHeld.js";
import { useKerbcastCameras } from "../hooks/useKerbcastCameras.js";
import { useReacquiring } from "../hooks/useReacquiring.js";
import { useSidecarNote } from "../hooks/useSidecarNote.js";
import { useSourceStatus } from "../hooks/useSourceStatus.js";
import {
  type KerbcastDataSource,
  NO_H264_MESSAGE,
} from "../KerbcastDataSource.js";
import { resolveCameraLink } from "./cameraLink.js";
import { AimQueue, withDelayedAim } from "./delayedAim.js";
import { groundBracketOverlay } from "./groundBracketOverlay.js";
import {
  GroundFeedClockContext,
  useGroundCameraClock,
} from "./groundFeedClock.js";
import { feedKnowledgeEntry, networkKnowledge } from "./networkKnowledge.js";
import {
  drawsStatic,
  feedFault,
  hasLabel,
  NO_DECODER_LABEL,
  unreachableLabel,
  WAITING_LABEL_AFTER_SECONDS,
} from "./feedFault.js";
import { FEED_LOADING_TEXT, feedLoading } from "./feedLoading.js";
import { useDelayWindow } from "./useDelayWindow.js";
import { useFeedFaultFacts } from "./useFeedFaultFacts.js";
import { OnScreenOnly } from "./OnScreenOnly.js";
import { LostCameraMenu } from "./LostCameraMenu.js";
import {
  hasAutoLatchableCamera,
  isAutoLatchable,
  selectableFlightIds,
  withPickerOrder,
} from "./cameraPicker.js";
import {
  type CameraSite,
  isDark,
  useActiveCameraIds,
  useCameraSite,
} from "./cameraSite.js";
import { borderedFrameBox } from "./frameShape.js";
import { FullscreenExit } from "./FullscreenExit.js";
import { useTrackUnheard, useUnheardCameras } from "./unheardCameras.js";
import {
  useDelayedKerbcastStream,
  useDelayedPlaybackStatus,
} from "./useDelayedKerbcastStream.js";
import { HeldFrame, useHeldFrame } from "./HeldFrame.js";
import { HistoryMark } from "./HistoryMark.js";
import { useHistoryFrame, useWaitedLong } from "./historyFrame.js";
import { LostSignalStatic } from "./LostSignalStatic.js";
import { useFeedBindProbe } from "./useFeedBindProbe.js";
import { useFeedRateMeter } from "./useFeedRateMeter.js";
import { useFeedStallWatch } from "./useFeedStallWatch.js";
import { useCraftPowerLost } from "./useCraftPowerLost.js";
import { useFeedSignal } from "./useFeedSignal.js";
import { useFollowedPartCamera } from "./useFollowedPartCamera.js";
import { useReportFrameSize } from "./useReportFrameSize.js";

export interface CameraFeedConfig extends Record<string, unknown> {
  /**
   * KSP `Part.flightID` of the camera to stream. `null` (the
   * default) auto-picks the first available: handy for "drop the
   * widget on a dashboard and it just works", and the natural state
   * before the operator has explicitly picked one. Once the operator
   * selects a camera (via the in-widget picker or a Next/Previous
   * input) the chosen flightId is persisted here.
   */
  flightId: number | null;
  /**
   * When true, the feed renders the technical readouts (resolution +
   * encoder bitrate) in the top overlay. Defaults to `false` so the
   * default chrome stays uncluttered; toggled from the camera menu.
   */
  showDebugInfo: boolean;
}

/**
 * Facecam kind separation: kerbal face cameras get their own crew surfaces,
 * CrewStatus's `crew-status.avatar` augment and eventually a dedicated
 * facecam-wall widget, so they should not also appear in this general
 * part-camera picker, stepper and auto-latch. `camera.kind` defaults to `Part`
 * when the sidecar omits it (older payloads), so this only ever excludes a
 * camera the SDK positively reports as a kerbal face; nothing is lost when
 * `kind` is absent.
 */
export function isPartCamera(camera: CameraState): boolean {
  return camera.kind !== CameraKind.Kerbal;
}

/**
 * The staged aim controls a camera can show: pan and zoom, each only when the
 * camera reports it can move that way (`supportsPan`, `supportsZoom`). While a
 * command authority holds a camera's lock Kerbcast refuses every viewer pan and
 * zoom, so neither is drawn.
 */
export function setpointAxesFor(
  camera: CameraState | undefined,
): CameraSetpointAxes {
  if (camera?.commandTrack?.authority != null) {
    return { pan: false, zoom: false };
  }
  return {
    pan: camera?.supportsPan === true,
    zoom: camera?.supportsZoom === true,
  };
}

// ---------------------------------------------------------------------------
// Augment slots. CameraFeed is PRIMARILY an
// augment itself (it fills `rendezvous.camera`) and secondarily a HOST
// widget that exposes two slots. No first-party augment fills either here, the
// package move + Kerbalism/RA fillers are a later phase, so each renders
// nothing until an Uplink registers into it.
// ---------------------------------------------------------------------------

/**
 * Props for `camera-feed.overlay`: an overlay slot, rendered in a
 * layer absolutely positioned over the video element. Data-over-video augments
 * (a telemetry HUD painted on the feed at key moments) draw here in the feed's
 * pixel space, so the slot passes the rendered video-container dimensions and
 * the flightID of the camera currently on screen. `width`/`height` are CSS px
 * (0 before the first measure); `flightId` reflects what the SDK actually shows
 * (auto-picks included) via `onDisplayedCameraChange`, not the requested id.
 *
 * Note: richer projection (the SDK's internal pan/zoom transform) isn't
 * readable from this wrapper; exposing it waits on the widget's move into
 * `@ksp-gonogo/kerbcast` (P3), where it can read the SDK feed handle directly.
 */
export interface CameraOverlayContext {
  /** flightID of the displayed camera (auto-picks included); null before one resolves. */
  flightId: number | null;
  /** Rendered width of the video container, CSS px (0 before first measure). */
  width: number;
  /** Rendered height of the video container, CSS px. */
  height: number;
}

// Co-located declaration-merge of this widget's slot ids onto their props types.
// Kept next to the widget (not a central registry file) so parallel slot
// work on other widgets never collides on this seam. Targets the sitrep-sdk
// facade, not @ksp-gonogo/core directly: CameraFeed OWNS these slots (it's the
// one file that both renders <AugmentSlot> for them AND is sealed onto the
// facade), so this program's own SlotRegistry merge is the facade's, exactly
// how Scanning declares its own "scanning.*" slots (see the facade-slotfix
// report): the sdk's central mod/sitrep-sdk/src/api/slots.ts deliberately
// does NOT centrally mirror an Uplink's own slots (would need the sdk leaf to
// import from an Uplink client package: the exact cycle that file exists to
// avoid).
declare module "@ksp-gonogo/sitrep-sdk" {
  interface SlotRegistry {
    "camera-feed.overlay": CameraOverlayContext;
  }
}

/** Component actions exposed to the serial-input platform. */
export const cameraFeedActions = [
  {
    id: "next-camera",
    label: "Next camera",
    accepts: ["button"],
    description:
      "Switch to the next available camera, persisting the choice to the widget config (wraps round at the end of the list).",
  },
  {
    id: "prev-camera",
    label: "Previous camera",
    accepts: ["button"],
    description: "Switch to the previous available camera (wraps round).",
  },
  {
    id: "zoom-in",
    label: "Zoom in",
    accepts: ["button"],
    description:
      "Held: zooms in, field of view falling. Live, this drives the camera; above the staged delay threshold it turns the staged zoom wheel across its whole range in six seconds and sends nothing until the commit.",
  },
  {
    id: "zoom-out",
    label: "Zoom out",
    accepts: ["button"],
    description:
      "Held: zooms out, field of view rising. Live, this drives the camera; above the staged delay threshold it turns the staged zoom wheel across its whole range in six seconds and sends nothing until the commit.",
  },
  {
    id: "pan-yaw",
    label: "Pan yaw axis",
    accepts: ["analog"],
    description:
      "Analog yaw rate, -1..1. Positive = right. Live, this is the camera's pan rate at up to its max pan speed; above the staged delay threshold it turns the staged yaw wheel at up to 30 degrees per second, clamped to the camera's yaw envelope, and sends nothing until the commit.",
  },
  {
    id: "pan-pitch",
    label: "Pan pitch axis",
    accepts: ["analog"],
    description:
      "Analog pitch rate, -1..1. Positive = up. Live, this is the camera's pan rate at up to its max pan speed; above the staged delay threshold it turns the staged pitch wheel at up to 30 degrees per second, clamped to the camera's pitch envelope, and sends nothing until the commit. A camera with no pitch envelope does not move either way.",
  },
] as const satisfies readonly ActionDefinition[];

export type CameraFeedActions = typeof cameraFeedActions;

function CameraFeedBody({
  config,
  onConfigChange,
}: Readonly<ComponentProps<CameraFeedConfig>>) {
  const ds = getUplinkHandle<KerbcastDataSource>("kerbcast");
  const dsClient = ds?.getClient();
  const activeCameraIds = useActiveCameraIds();
  const liveDelayRef = useRef(0);
  const aimQueue = useMemo(() => new AimQueue(), []);
  const client = useMemo(
    () =>
      dsClient
        ? withDelayedAim(
            withPickerOrder(dsClient, activeCameraIds),
            aimQueue,
            () => liveDelayRef.current,
          )
        : undefined,
    [dsClient, aimQueue, activeCameraIds],
  );

  // Ensure the sidecar connection is open before we render.
  useEffect(() => {
    ds?.ensureConnected();
  }, [ds]);

  // Diagnostic: which client instance does the provider hold right now? Pairs
  // with the connected-client `kerbcast:clock` logs: if this `instanceId`
  // differs from the one logging advancing `captureUt`, a reconnect/TURN
  // rebuild orphaned the clock onto an instance the provider no longer reads.
  useEffect(() => {
    if (!client) return;
    const instanceId = (client as unknown as { __kcInstanceId?: number })
      .__kcInstanceId;
    logger
      .tag("kerbcast:clock")
      .debug("CameraFeed provider client", { instanceId });
  }, [client]);

  // Build the subscriptions adapter once per data source so acquire/release
  // calls are stable across re-renders.
  const subscriptions: KerbcastSubscriptions | undefined = useMemo(
    () =>
      ds
        ? {
            acquire: ds.subscribeCamera.bind(ds),
            release: ds.unsubscribeCamera.bind(ds),
          }
        : undefined,
    [ds],
  );

  const requested = config?.flightId ?? null;
  const showDebugInfo = config?.showDebugInfo ?? false;

  // Internal ref driving the shared component's handle (pan/zoom serial
  // actions). Nothing outside this component holds a ref to CameraFeed.
  const feedRef = useRef<CameraFeedHandle>(null);

  // ---- Overlay-slot geometry ----
  // The `camera-feed.overlay` slot passes the rendered video-container size so
  // an overlay augment can lay out in the feed's pixel space. Measured off the
  // positioned wrapper via a callback ref + ResizeObserver, so it re-attaches
  // cleanly across the `!client` early-return (the wrapper only mounts once the
  // stream is ready). ResizeObserver is stubbed in tests (installDomStubs).
  const [feedSize, setFeedSize] = useState({ width: 0, height: 0 });
  const overlayObserverRef = useRef<ResizeObserver | null>(null);
  const overlayWrapRef = useRef<HTMLDivElement | null>(null);
  const [overlayWrapEl, setOverlayWrapEl] = useState<HTMLDivElement | null>(
    null,
  );
  const attachOverlayWrap = useCallback((el: HTMLDivElement | null) => {
    overlayWrapRef.current = el;
    setOverlayWrapEl(el);
    overlayObserverRef.current?.disconnect();
    overlayObserverRef.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () =>
      setFeedSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    overlayObserverRef.current = ro;
  }, []);
  useEffect(() => () => overlayObserverRef.current?.disconnect(), []);

  // Internal ref onto the staged setpoint cluster, the delayed twin of
  // `feedRef`: above the staged threshold a bound input aims the DRAFT rather
  // than the camera, and the draft is that component's own state.
  const setpointRef = useRef<CameraSetpointSurfaceHandle>(null);

  // ---- CommNet degrade (500ms debounce) ----
  // In auto mode (config.flightId === null) the shared component picks the
  // displayed camera itself, and that pick can differ from config.flightId.
  // Rather than re-derive the same auto-latch resolution here, let the shared
  // component report what it actually shows via onDisplayedCameraChange so
  // degrade always targets the feed on screen (auto-picks included).
  const [effectiveFlightId, setEffectiveFlightId] = useState<number | null>(
    requested,
  );
  // A held input made on one camera must not release on another.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the camera id is the trigger, not a value read
  useEffect(() => () => aimQueue.release(), [effectiveFlightId, aimQueue]);


  // Native topic reads: the canonical field paths, not a two-arg shim.
  // `observedValue` on both: the strength drives a quality pill and the H.264
  // degrade level, and a held figure would claim a link the craft may no longer
  // have. A held strength is worse than none here, because the badge it feeds
  // is read as the situation now.
  const cameras = useKerbcastCameras();
  const activeCamera =
    effectiveFlightId === null
      ? undefined
      : cameras.find((c) => c.flightId === effectiveFlightId);
  const vesselComms = observedValue(useTelemetry("vessel.comms"));
  // `comms.link` (NOT `vessel.comms.connected`): a dedicated, freeze-EXEMPT
  // MetaTopic. `vessel.comms` is a Delayed struct subject to the reveal-gate
  // freeze, so its own `.connected` field would stick at last-known through
  // a blackout instead of firing "NO LINK". `comms.link` escapes that
  // freeze, so it's the edge that actually reflects a live disconnect.
  const craftConnected =
    observedValue(useTelemetry("comms.link"))?.connected ?? undefined;
  // One-way light-time delay for THIS downlink (the footage left the craft
  // this long ago): NOT round-trip. Round-trip doubling only applies to
  // interactive command/response paths (e.g. the kOS terminal), which this
  // feed is not. `comms.delay` is a command-centre "facts about the link"
  // topic (like `comms.path`), not delayed craft telemetry: `useLatestValue`
  // (not `useTelemetry`) reads it straight off the stream, bypassing the
  // certainty-gated frame, so the delay figure itself doesn't appear a whole
  // one-way-delay late (see `useLatestValue`'s own doc).
  const craftDelay =
    useLatestValue<TopicPayload<"comms.delay">>("comms.delay")?.oneWaySeconds;
  // A command camera stands on the ground, so its link is the one from the
  // command centre this screen views from to where it stands, never the
  // craft's: a craft blackout must not darken it.
  const {
    connected: commConnected,
    signalStrength,
    oneWay: signalDelay,
  } = resolveCameraLink(
    activeCamera,
    {
      connected: craftConnected,
      signalStrength: vesselComms?.signalStrength,
      oneWay: craftDelay,
    },
    useLatestValue<TopicPayload<"commandCentre.roster">>(
      "commandCentre.roster",
    ),
    useLatestValue<TopicPayload<"commandCentre.separation">>(
      "commandCentre.separation",
    ),
    useObservedVantage(),
  );
  const isGroundCamera = activeCamera?.kind === CameraKind.Command;
  const groundClock = useGroundCameraClock(
    useViewClockOptional(),
    signalDelay === undefined ? undefined : (signalDelay?.magnitude ?? null),
    isGroundCamera,
  );
  const craftKnowledge = observedValue(
    useTelemetry("kerbcast.craftKnowledge"),
  );
  const viewUt = useViewUt();
  const bracketOverlay = useMemo(
    () =>
      isGroundCamera
        ? groundBracketOverlay(
            networkKnowledge(
              feedKnowledgeEntry(
                craftKnowledge,
                activeCamera?.commandCentre?.stationId,
                activeCamera?.commandCentre?.subjectPersistentId,
              ),
              commConnected,
              viewUt?.magnitude,
              activeCamera?.commandTrack?.hasFix === true &&
                activeCamera.commandTrack.occluded === false,
            ),
          )
        : undefined,
    [isGroundCamera, craftKnowledge, commConnected, viewUt, activeCamera],
  );
  const degradeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Delayed camera control: live vs. staged vs. no-path off the same
  // one-way delay the dashboard header shows. Derived here rather than at the render site
  // because the serial-input handlers below route on it, and a widget reading
  // the mode in two places is a widget that can disagree with itself about
  // which control an operator is holding.
  // A camera on another craft is aimed across its own site's delay, and across
  // nothing while that site is silent: the delay in the dashboard header is the
  // craft being flown's.
  const site = useCameraSite(effectiveFlightId);
  const aimOneWay = aimDelay(site, signalDelay);
  const controlMode = currentMode({ oneWaySeconds: aimOneWay });
  liveDelayRef.current =
    controlMode === "live" && delayVisibility(aimOneWay) === "shown"
      ? (aimOneWay?.magnitude ?? 0)
      : 0;

  // ---- Serial-input actions ----
  // stepCamera, setZoomRate and setPanAxis are guarded internally by the
  // shared component (showZoom / showPan / supportsPitch checks), so the
  // handlers here can call them unconditionally.
  //
  // Pan and zoom route on the delay mode, because above the staged threshold
  // the camera is not what an operator is aiming: the setpoint cluster has
  // taken over, and what a held input moves is the DRAFT it commits from. Both
  // ends of the route are the same gesture, a rate held until it is released;
  // only what integrates it differs. Camera selection is not delayed and does
  // not route.
  //
  // `setpointRef` is null in live mode (the surface is unmounted) and the
  // staged branch simply no-ops, which is also what a mode change under a held
  // input does: the rate that crossed the threshold was already consumed by the
  // other side, so nothing moves again until the operator moves the input.
  const staged = controlMode !== "live";
  useActionInput<CameraFeedActions>({
    "next-camera": (payload) => {
      if (payload.kind === "button" && payload.value !== true) return;
      feedRef.current?.stepCamera(1);
    },
    "prev-camera": (payload) => {
      if (payload.kind === "button" && payload.value !== true) return;
      feedRef.current?.stepCamera(-1);
    },
    "zoom-in": (payload) => {
      if (payload.kind !== "button") return;
      // A press zooms IN, which is FoV going DOWN, so the draft's fov rate is
      // the negative of the live zoom rate rather than the same number.
      const held = payload.value === true;
      if (staged) setpointRef.current?.setAxisRate("fov", held ? -1 : 0);
      else feedRef.current?.setZoomRate(held ? 1 : 0);
    },
    "zoom-out": (payload) => {
      if (payload.kind !== "button") return;
      const held = payload.value === true;
      if (staged) setpointRef.current?.setAxisRate("fov", held ? 1 : 0);
      else feedRef.current?.setZoomRate(held ? -1 : 0);
    },
    "pan-yaw": (payload) => {
      if (payload.kind !== "analog") return;
      const rate = payload.value as number;
      if (staged) setpointRef.current?.setAxisRate("yaw", rate);
      else feedRef.current?.setPanAxis("yaw", rate);
    },
    "pan-pitch": (payload) => {
      if (payload.kind !== "analog") return;
      const rate = payload.value as number;
      // No pitch guard on the staged branch: a camera that cannot pitch reports
      // `panPitchMin === panPitchMax`, and clamping the draft into a
      // zero-width envelope makes every step a no-op on its own. One rule, and
      // the bounds are the ones the camera itself published.
      if (staged) setpointRef.current?.setAxisRate("pitch", rate);
      else feedRef.current?.setPanAxis("pitch", rate);
    },
  });

  // Primitives, so the debounce below is keyed on the link's value: a reading whose figure is unchanged arrives as a new object and must not restart it.
  const hasSignalStrength = signalStrength !== undefined;
  const strength = signalStrength?.magnitude;

  useEffect(() => {
    if (effectiveFlightId === null || !client) return;
    // The strength and the link are the craft being flown's: they say nothing
    // of a camera standing elsewhere.
    if (site.kind === "elsewhere") return;
    // If both values are undefined, CommNet data isn't available -- skip.
    if (!hasSignalStrength && commConnected === undefined) return;

    // Both signals fold into ONE always-defined level so a blackout's
    // degrade=1.0 always has a matching reset. Branch them separately and the
    // reset goes missing: `commConnected === false` sets degrade to 1.0, but if
    // only the `signalStrength` branch resets it, then signal returning
    // WITHOUT a strength reading (signalStrength undefined) hits neither branch
    // and the H.264 decoder stays wedged at full degrade forever. Folding
    // "connected" into the same `else` makes signal-return unconditionally
    // resolve to a level (0 with no strength reading, the derived value
    // otherwise), so setDegrade is always called with something that undoes
    // the blackout.
    // `.magnitude`: strength is a declared ratio and arrives wrapped, so the
    // old `typeof === "number"` test failed for every reading and every weak
    // link resolved to a level of 0, i.e. no degrade at all.
    const level =
      commConnected === false
        ? 1.0 // blackout
        : typeof strength === "number"
          ? Math.max(0, Math.min(1, 1 - strength))
          : 0; // connected, no strength reading -- always resets

    if (degradeTimerRef.current !== null) clearTimeout(degradeTimerRef.current);
    degradeTimerRef.current = setTimeout(() => {
      void client.camera(effectiveFlightId as number).setDegrade(level);
    }, 500);

    return () => {
      if (degradeTimerRef.current !== null)
        clearTimeout(degradeTimerRef.current);
    };
  }, [
    effectiveFlightId,
    hasSignalStrength,
    strength,
    commConnected,
    client,
    site.kind,
  ]);

  // Cross-browser kerbcast video-delay design (2026-07-16), decision 5:
  // "can't delay -> no video". `useDelayedKerbcastStream` (passed to the SDK
  // below as `useStream`) can only return `MediaStream | null`, it has no
  // channel back to THIS component to say "delay was expected here but no
  // backend could build a pipeline". `useDelayedPlaybackStatus` is that
  // side channel (see that hook's module doc): when it reports
  // `"unavailable"`, render an explicit "delayed feed unavailable" state
  // INSTEAD of the SDK's own feed: never the live stream underneath it.
  // Called unconditionally, alongside every other hook above, BEFORE the
  // `!client` early return below (rules of hooks).
  const feedSignal = useFeedSignal(overlayWrapEl);
  const playoutStatus = useDelayedPlaybackStatus(effectiveFlightId);
  const unavailableReason =
    playoutStatus.kind === "unavailable" ? playoutStatus.reason : null;
  const showsStream =
    (playoutStatus.kind === "raw" || playoutStatus.kind === "delayed") &&
    playoutStatus.stream !== null;

  /*
   * The `<video>` belongs to the SDK, which binds whatever the stream hook
   * returns (null included) and rebinds only when that reference changes. This
   * component never writes its srcObject: `showsStream` is published from the
   * SDK's own effect and is shared by every tile on the camera, so it can lag
   * a bind, and a clear on a lagging value leaves the tile dark for as long as
   * the stream object lives.
   */

  // ---- Delayed camera control gate ----
  const sidecarNote = useSidecarNote();
  const sourceStatus = useSourceStatus();
  const loading = feedLoading(sourceStatus, sidecarNote);
  const viewClock = useViewClockOptional();
  const measured = useFeedFaultFacts(
    effectiveFlightId,
    dsClient ?? null,
    viewClock,
  );
  const reacquiring = useReacquiring(effectiveFlightId);
  const endHeld = useCameraEndHeld(effectiveFlightId);
  /* The displayed camera, once it has been on the list: a camera that then
     leaves the list is lost, where one never listed is not there at all. */
  const listedOnce = useRef<number | null>(null);
  if (activeCamera) listedOnce.current = activeCamera.flightId;
  const cameraLost =
    effectiveFlightId !== null &&
    (activeCamera
      ? isCameraDestroyed(activeCamera)
      : listedOnce.current === effectiveFlightId);
  const cameraDestroyed = useCameraPartDestroyed(effectiveFlightId);
  const history = useHistoryFrame(effectiveFlightId);
  const waitingLong = useWaitedLong(effectiveFlightId, WAITING_LABEL_AFTER_SECONDS);
  /* The operator sees one message for every picture the record cannot draw;
     the reason goes to the log, once each time it changes. */
  useEffect(() => {
    if (effectiveFlightId === null || history.undrawn === null) return;
    logger
      .tag("kerbcast:history")
      .info("camera picture not drawn", { flightId: effectiveFlightId, reason: history.undrawn });
  }, [effectiveFlightId, history.undrawn]);
  useFeedBindProbe(
    effectiveFlightId,
    overlayWrapEl,
    playoutStatus.kind,
    showsStream,
  );
  useFeedStallWatch(effectiveFlightId, overlayWrapEl, playoutStatus.kind);
  useFeedRateMeter(effectiveFlightId, activeCamera);
  /*
   * With no link, or no power on the craft the camera is part of, the SDK's own
   * static is speckle over the live frame, so the picture still shows through
   * it. The static layer below covers the picture, and the video element is
   * hidden as well so Picture-in-Picture and fullscreen cannot show it either.
   * Hidden rather than cleared: the SDK only binds a stream when it changes, so
   * a cleared element would stay dark after the feed returns.
   */
  const linkLost =
    site.kind === "elsewhere" ? isDark(site) : commConnected === false;
  const powerLost = useCraftPowerLost(
    effectiveFlightId === null
      ? undefined
      : cameras.find((c) => c.flightId === effectiveFlightId),
  );
  const covered = linkLost || powerLost;
  const delayWindowOpen = useDelayWindow(
    effectiveFlightId,
    !linkLost,
    aimOneWay?.magnitude ?? 0,
    viewClock,
  );
  useEffect(() => {
    const video = overlayWrapRef.current?.querySelector("video");
    if (!video) return;
    video.style.visibility = covered ? "hidden" : "";
    return () => {
      video.style.visibility = "";
    };
  }, [covered, effectiveFlightId, showsStream]);

  const showDebugForFollow = config?.showDebugInfo ?? false;
  useFollowedPartCamera(
    cameras,
    requested,
    useCallback(
      (flightId: number) =>
        onConfigChange?.({ flightId, showDebugInfo: showDebugForFollow }),
      [onConfigChange, showDebugForFollow],
    ),
  );

  useTrackUnheard(effectiveFlightId, site);
  const unheard = useUnheardCameras();
  const pickerIds = useMemo(() => {
    const ids = selectableFlightIds(cameras, requested ?? effectiveFlightId);
    // A camera on another craft that never delivered a frame leaves the list,
    // unless it has since become one of the craft being flown's.
    for (const id of unheard) if (!activeCameraIds.has(id)) ids.delete(id);
    return ids;
  }, [cameras, requested, effectiveFlightId, unheard, activeCameraIds]);
  /* The shared feed latches onto a camera by itself only when no camera is
     requested. If every live camera it could choose is a command camera, they
     are withheld from it then, so it shows nothing instead of one. */
  const withholdCommandCameras =
    requested === null && !hasAutoLatchableCamera(cameras);
  const pickerFilter = useCallback(
    (camera: CameraState) =>
      isPartCamera(camera) &&
      pickerIds.has(camera.flightId) &&
      (!withholdCommandCameras || isAutoLatchable(camera)),
    [pickerIds, withholdCommandCameras],
  );

  const displayedContext = useRef({ requested, cameras, pickerFilter });
  displayedContext.current = { requested, cameras, pickerFilter };
  const onDisplayedCameraChange = useCallback((flightId: number | null) => {
    const { requested: asked, cameras: listed, pickerFilter: filter } =
      displayedContext.current;
    logger.tag("kerbcast:subscriptions").debug("displayed camera changed", {
      displayed: flightId,
      requested: asked,
      filtered: listed.filter(filter).map((c) => c.flightId),
      listed: listed.length,
    });
    setEffectiveFlightId(flightId);
  }, []);

  // ---- Frame shape ----
  // The box the frame is fitted INTO, measured so the frame itself can be given
  // a fixed 16:9 rather than the tile's shape (see `frameShape.ts`). Seeded 16:9
  // rather than empty: jsdom's ResizeObserver stub never fires, and a zero seed
  // there would give the frame no size at all, which is the one thing the SDK's
  // `Stage` cannot survive.
  const { ref: stageRef, size: stageBox } = useElementSize<HTMLDivElement>({
    w: 320,
    h: 180,
  });

  // ---- Control reveal ----
  // The delayed-aim controls are drawn over the picture and are hidden until
  // the operator reaches for them, exactly as the kerbcast SDK's own controls
  // are (its `Stage` reveals them on `:hover` / `:focus-within`, at 0.15s). We
  // cannot reach the SDK's rule from here, so the same one is kept in state and
  // fed from the same two signals, and the two clusters appear and disappear
  // together instead of one being permanently on top of the other.
  //
  // Focus is a first-class reveal rather than a nicety: the surface is only
  // ever faded, never unmounted or `visibility: hidden`, so a keyboard operator
  // tabbing into the wheels brings them back and the controls stay in the
  // accessibility tree the whole time.
  const [pointerOver, setPointerOver] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const controlsRevealed = pointerOver || focusWithin;
  const reduceMotion = usePrefersReducedMotion();
  const heldFrame = useHeldFrame(
    effectiveFlightId,
    overlayWrapEl,
    /* Only a drawn picture is copied, so a black one from the record never replaces it. */
    feedSignal === null && !covered && unavailableReason === null && history.undrawn === null,
  );
  const onFeedBlur = useCallback((e: ReactFocusEvent<HTMLDivElement>) => {
    // A blur fires on every hop BETWEEN two controls in the cluster too, so the
    // reveal only ends when focus has actually left the feed.
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setFocusWithin(false);
  }, []);

  if (!client || !subscriptions) return null;

  // Slot props. Both carry the displayed camera's flightID; the
  // overlay additionally carries the measured video-container size so an
  // overlay augment can draw in the feed's pixel space.
  const overlayContext: CameraOverlayContext = {
    flightId: effectiveFlightId,
    width: feedSize.width,
    height: feedSize.height,
  };
  // The signal delay is the dashboard header's, not a badge here. The badge
  // describes the downlink of the feed on screen, so with no camera to show
  // (the feed reads "No camera feeds") there is no signal to report.
  const fault = feedFault({
    cannotDelay: unavailableReason !== null,
    linkLost,
    powerLost,
    reacquiring,
    picture: feedSignal,
    status: sourceStatus,
    telemetryHeard: site.kind !== "pending",
    cameraListed: cameras.some((c) => c.flightId === effectiveFlightId),
    cameraLost,
    cameraDestroyed,
    endHeld,
    delaySeconds: aimOneWay?.magnitude ?? 0,
    delayWindowOpen,
    ...measured,
    undrawn: history.undrawn,
    heldSeconds: history.heldSeconds,
    /* Read from the heard part roster once it is joined to the camera list;
       until then not known, which keeps a withheld camera WAITING. */
    craftHeard: null,
    waitingLong,
  });
  /*
   * Static is the picture of a cause inside the game. For any other fault the
   * SDK holds the last decoded frame still instead, and where the video has no
   * source at all the last frame copied aside is drawn in its place.
   */
  const inGameFault = drawsStatic(fault);
  const holdsLastFrame =
    fault !== null &&
    !inGameFault &&
    !covered &&
    unavailableReason === null &&
    feedSignal === "none" &&
    heldFrame.held &&
    heldFrame.frame !== null;
  const emptyLabel =
    sidecarNote === null
      ? null
      : sidecarNote === NO_H264_MESSAGE
        ? NO_DECODER_LABEL
        : unreachableLabel(
            getUplinkHandle<KerbcastDataSource>("kerbcast")?.sidecarAddress() ??
              "",
          );
  const qualityBadge =
    effectiveFlightId === null
      ? null
      : site.kind === "elsewhere"
        ? describeSiteLink(site)
        : describeSignalQuality(commConnected, signalStrength);
  const headerBadges: PanelBadge[] = [
    ...(feedSignal === "stalled" && !covered && fault?.side !== "signal"
      ? [STALE_BADGE]
      : []),
    ...(qualityBadge ? [qualityBadge] : []),
  ];

  // Delayed camera control. `currentMode` (derived above, where the
  // serial-input handlers also read it) maps null → "no-path" (never coerce to
  // 0), <= 1s → "live", > 1s → "staged". Below threshold the surface renders
  // nothing and the SDK's own live controls stay in charge; above it the
  // setpoint surface takes over. Bounds + the seed target come off THIS camera's
  // live `CameraState` (never hardcoded).
  const setpointBounds: CameraSetpointBounds | undefined = activeCamera
    ? {
        yawMin: activeCamera.panYawMin,
        yawMax: activeCamera.panYawMax,
        pitchMin: activeCamera.panPitchMin,
        pitchMax: activeCamera.panPitchMax,
        fovMin: activeCamera.fovMin,
        fovMax: activeCamera.fovMax,
      }
    : undefined;
  const setpointInitial: CameraSetpoint | undefined = activeCamera
    ? {
        yaw: activeCamera.panYaw,
        pitch: activeCamera.panPitch,
        fov: activeCamera.fov,
      }
    : undefined;
  // Per axis group: yaw and pitch need `supportsPan`, the FOV tape needs
  // `supportsZoom`, and the surface draws only what the camera can move. The
  // surface as a whole needs at least one. A fixed camera has no aim to give it, and
  // the kerbcast contract says as much ("clients should not present pan
  // controls until supportsPan == true"). Without this the bounds collapse to a
  // set of zeroes, which is a perfectly well-formed `CameraSetpointBounds`, so
  // every fixed camera drew three dead 0-degree tapes over its own picture.
  const setpointAxes = setpointAxesFor(activeCamera);
  const steerable =
    activeCamera !== undefined && (setpointAxes.pan || setpointAxes.zoom);
  const frame = borderedFrameBox(stageBox, FRAME_BORDER_PX);
  const showSetpointSurface =
    !isDark(site) &&
    controlMode !== "live" &&
    effectiveFlightId !== null &&
    steerable &&
    setpointBounds !== undefined &&
    setpointInitial !== undefined;

  /*
   * The delayed-playout stream source goes in through the SDK's `useStream`
   * seam; `useDelayedKerbcastStream` is a stable module-scope hook, as the
   * seam's rules-of-hooks contract requires.
   *
   * One filling section holding a framed picture. A camera feed IS its
   * picture, so everything inside the frame (the augment overlay, the status
   * chips, the delayed-aim controls) is an absolutely positioned layer over the
   * video and never asks the tile for height of its own.
   */
  return (
    <KerbcastProvider client={client} subscriptions={subscriptions}>
      <Panel
        panelTitle="Camera Feed"
        panelBadges={headerBadges.length > 0 ? headerBadges : undefined}
        panelAside={
          <LostCameraMenu
            cameras={cameras.filter(
              (c) =>
                isPartCamera(c) &&
                !pickerIds.has(c.flightId) &&
                !(unheard.has(c.flightId) && !activeCameraIds.has(c.flightId)),
            )}
            onSelect={(nextFlightId) =>
              onConfigChange?.({
                flightId: nextFlightId,
                showDebugInfo: config?.showDebugInfo ?? false,
              })
            }
          />
        }
        sections={
          <Section full fill>
            <div ref={stageRef} style={FEED_STAGE_STYLE}>
              <FramedDisplay
                style={{ ...FEED_FRAME_STYLE, ...frame }}
                onPointerEnter={() => setPointerOver(true)}
                onPointerMove={() => setPointerOver(true)}
                onPointerDown={() => setPointerOver(true)}
                onPointerLeave={() => setPointerOver(false)}
                onFocus={() => setFocusWithin(true)}
                onBlur={onFeedBlur}
              >
                <div ref={attachOverlayWrap} style={FEED_WRAP_STYLE}>
                  <GroundFeedClockContext.Provider value={groundClock}>
                  <SharedCameraFeed
                    ref={feedRef}
                    targetBracketOverlay={bracketOverlay}
                    useStream={useDelayedKerbcastStream}
                    showStatic={inGameFault && !reduceMotion}
                    frameless
                    flightId={requested}
                    cameraFilter={pickerFilter}
                    onSelectCamera={(nextFlightId) =>
                      onConfigChange?.({
                        flightId: nextFlightId,
                        showDebugInfo: config?.showDebugInfo ?? false,
                      })
                    }
                    onDisplayedCameraChange={onDisplayedCameraChange}
                    showDebugInfo={showDebugInfo}
                    emptyMessage={
                      emptyLabel ??
                      (loading ? FEED_LOADING_TEXT : undefined)
                    }
                    enableFullscreen
                    enablePictureInPicture
                    // The SDK's own pan pad and zoom pair stand down for as
                    // long as the staged cluster is up. Above the delay
                    // threshold they aim at where the craft is NOW while the
                    // picture shows where it was a light-time ago, so leaving
                    // them live offered the operator a second, undelayed way to
                    // aim the same camera and no way to tell which one they
                    // were holding. Gated on `showSetpointSurface` rather than
                    // on the mode alone, so the one case where the cluster does
                    // not appear (a camera with no aim to give) keeps whatever
                    // the SDK would have drawn: the flag must never take a
                    // control away without putting the staged one in its place.
                    //
                    // It costs the bound serial inputs nothing. Above the
                    // threshold every pan/zoom action already routes to
                    // `setpointRef`, never to `feedRef`, so the handle's
                    // pan/zoom methods going no-op is a stand-down of a path
                    // nothing was taking.
                    disableManualControls={
                      showSetpointSurface || activeCamera?.commandTrack?.authority != null
                    }
                    // The SDK would report its own measured box, which sits
                    // inside the frame; the request comes from the stage's
                    // layout instead (`FrameSizeReport` below).
                    renderSize="none"
                  />
                  </GroundFeedClockContext.Provider>
                  <FullscreenExit host={overlayWrapEl} />
                  <FrameSizeReport
                    flightId={effectiveFlightId}
                    stage={stageRef}
                  />
                  <div style={FEED_OVERLAY_STYLE}>
                    <AugmentSlot
                      name="camera-feed.overlay"
                      props={overlayContext}
                    />
                  </div>
                  {showSetpointSurface && (
                    <div
                      // A stable targeting hook for the layer that carries the
                      // reveal, the same contract as ui-kit's `data-panel-body`:
                      // what a test needs here is the OPACITY, which lives on the
                      // layer rather than on any control inside it, and counting
                      // ancestors up from a slider would break the moment the
                      // composition changed.
                      data-camera-aim=""
                      style={{
                        ...FEED_SETPOINT_STYLE,
                        opacity: controlsRevealed ? 1 : 0,
                        transition: reduceMotion
                          ? undefined
                          : "opacity 150ms ease",
                      }}
                    >
                      <CameraSetpointSurface
                        key={effectiveFlightId}
                        ref={setpointRef}
                        cameraId={effectiveFlightId as number}
                        bounds={setpointBounds as CameraSetpointBounds}
                        axes={setpointAxes}
                        initial={setpointInitial as CameraSetpoint}
                        mode={controlMode}
                        frame={feedSize}
                      />
                    </div>
                  )}
                  {holdsLastFrame && heldFrame.frame && (
                    <HeldFrame frame={heldFrame.frame} />
                  )}
                  {fault?.loading && !covered && !unavailableReason && heldFrame.frame && (
                    <HeldFrame frame={heldFrame.frame} />
                  )}
                  {(covered || fault?.rebuilding || (fault?.loading && !heldFrame.frame)) &&
                    !unavailableReason && <LostSignalStatic />}
                  {fault?.black && !covered && !unavailableReason && (
                    <div data-kc-undrawn="" aria-hidden="true" style={FEED_BLACK_STYLE} />
                  )}
                  {history.fromRecord && !fault?.black && !fault?.rebuilding && !covered && !unavailableReason && (
                    <HistoryMark />
                  )}
                  {hasLabel(fault) && (
                    <div
                      role="status"
                      aria-live="polite"
                      style={
                        unavailableReason
                          ? FEED_UNAVAILABLE_STYLE
                          : covered || fault.rebuilding
                            ? FEED_SIGNAL_ON_STATIC_STYLE
                            : FEED_SIGNAL_STYLE
                      }
                    >
                      <Badge tone={fault.tone} style={FEED_LABEL_STYLE}>
                        {fault.label}
                      </Badge>
                    </div>
                  )}
                </div>
              </FramedDisplay>
            </div>
          </Section>
        }
      />
    </KerbcastProvider>
  );
}

/**
 * The camera feed widget. Mounted only while it is on screen, so a tile on a
 * hidden tab or in a hidden strip releases its feed.
 */
export function CameraFeed(props: Readonly<ComponentProps<CameraFeedConfig>>) {
  return (
    <OnScreenOnly>
      <CameraFeedBody {...props} />
    </OnScreenOnly>
  );
}

/**
 * Reports the frame's render size to the sidecar. A component of its own because
 * the report needs the `KerbcastProvider` this widget renders.
 */
function FrameSizeReport({
  flightId,
  stage,
}: Readonly<{
  flightId: number | null;
  stage: RefObject<HTMLDivElement | null>;
}>) {
  useReportFrameSize(flightId, stage);
  return null;
}

/**
 * The one-way delay a camera is aimed across: its own site's for a camera
 * elsewhere (null while that site is silent or unheard, never the craft being
 * flown's), and the dashboard's for one on the craft being flown.
 */
function aimDelay(
  site: CameraSite,
  flownDelay: Value<"s"> | null | undefined,
): Value<"s"> | null {
  if (site.kind === "elsewhere") {
    return site.link === "live" && site.delaySeconds !== undefined
      ? value("s", site.delaySeconds)
      : null;
  }
  return flownDelay ?? null;
}

/**
 * The header badge of a camera standing elsewhere: the delay its picture is
 * shown at while its site's link is arriving, and a lost link otherwise.
 */
function describeSiteLink(
  site: Extract<CameraSite, { kind: "elsewhere" }>,
): PanelBadge | null {
  if (site.link !== "live") {
    return {
      id: "site-link",
      label: "NO LINK",
      tone: "nogo",
      title:
        site.link === "silent"
          ? "No signal from where this camera is"
          : "Nothing has been heard from where this camera is",
    };
  }
  if (site.delaySeconds === undefined) return null;
  const delay = value("s", site.delaySeconds);
  return {
    id: "site-link",
    label: `ONE-WAY ${writeQuantity(delay)}`,
    tone: "neutral",
    title: `This camera's picture is ${speakQuantity(delay)} old`,
  };
}

/*
 * Signal quality: craft-side CommNet strength as a percentage, as a header
 * badge so nothing is drawn over the picture. `connected === false` always
 * wins, since a lost link has no meaningful strength even while a stale value
 * is still cached. Absent only when neither key has ever arrived, the same
 * "no CommNet data" guard the degrade effect above uses.
 */
function describeSignalQuality(
  connected: boolean | undefined,
  signalStrength: Value<"ratio"> | undefined,
): PanelBadge | null {
  if (connected === undefined && signalStrength === undefined) return null;
  // NO LINK when the link is down OR the strength has decayed to
  // effectively zero: a 0% link carries nothing, so it reads as no signal
  // rather than a "0%" quality badge. The tiny epsilon is a float-noise guard,
  // not a "weak link" threshold: a real 1% link still shows its percentage.
  const strength = signalStrength?.magnitude;
  const zeroSignal =
    strength !== undefined && Number.isFinite(strength) && strength <= 1e-6;
  if (connected === false || zeroSignal) {
    return {
      id: "signal-quality",
      label: "NO LINK",
      tone: "nogo",
      title: "Signal quality: no signal",
    };
  }
  if (strength === undefined || !Number.isFinite(strength)) {
    return null;
  }
  const clamped = value("ratio", Math.max(0, Math.min(1, strength)));
  const pct = Math.round(clamped.magnitude * 100);
  return {
    id: "signal-quality",
    label: `SIGNAL ${writeQuantity(clamped)}`,
    tone: pct >= 66 ? "go" : pct >= 33 ? "warn" : "nogo",
    title: `Signal quality: ${speakQuantity(clamped)}`,
  };
}

/**
 * The box the frame is fitted into: the whole of the panel body, with the frame
 * centred in whatever it does not use.
 */
const FEED_STAGE_STYLE: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

/** The border `FramedDisplay` draws, which the frame's outer size allows for. */
const FRAME_BORDER_PX = 1;

/**
 * The frame itself, sized by `borderedFrameBox` rather than by the layout.
 *
 * The size has to be stated somewhere, because there is no content to leave it
 * to. The kerbcast SDK's `Stage` positions its `<video>` absolutely and says in
 * its own comment that it "collapses to zero height" without a definite one, so
 * a frame that sizes to its children sizes to nothing, and the render harness
 * then stretches a 2px scene into a barcode of vertical bars rather than showing
 * an empty box.
 */
const FEED_FRAME_STYLE: CSSProperties = {
  flex: "0 0 auto",
  minWidth: 0,
  minHeight: 0,
};

// Positioned wrapper that lets the augment slots layer over the SDK feed. The
// feed's own root (`Stage`) fills this box, so absolutely-positioned children
// cover the video exactly.
const FEED_WRAP_STYLE: CSSProperties = {
  position: "relative",
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: "flex",
};

// Full-area overlay layer; pointer-events off so it never steals clicks from
// the feed's controls beneath. Augments opt back in on their own elements.
const FEED_OVERLAY_STYLE: CSSProperties = {
  position: "absolute",
  inset: 0,
  pointerEvents: "none",
};

// Status chip strip, top-of-feed. Positioned to the right of the SDK's own
// (hover-gated) title so chips stay clear of it. Container is click-through;
// individual badges re-enable pointer events as needed. These do NOT fade with
// the controls: they are a reading, and a reading an operator has to wave a
// mouse at to get is not a reading. Above the SDK's own top gradient (which
// takes z-index 2) so the darkening under its title never dims them.

/**
 * The layer the delayed-aim controls are drawn on, covering the picture.
 *
 * z-index 4 is the load-bearing number, and it is measured against the SDK
 * rather than chosen: kerbcast's own zoom and pan controls sit in the same
 * stacking context as this (its `Stage` is `position: relative` with no
 * z-index of its own, so nothing inside it is isolated from us), and its action
 * bar takes 3. Above the delay threshold this surface is the control that
 * counts, so it has to be the one on top; its portalled menus stay clear of the
 * argument at 1000.
 *
 * Click-through as a layer, with the bar inside re-enabling pointer events on
 * itself, so the picture around the bar keeps the SDK's own hover behaviour
 * rather than being sealed under a full-frame click trap.
 */
const FEED_SETPOINT_STYLE: CSSProperties = {
  position: "absolute",
  inset: 0,
  zIndex: 4,
  pointerEvents: "none",
};

// Cross-browser kerbcast video-delay design (2026-07-16), decision 5:
// "can't delay -> no video", a full-cover scrim replacing the SDK's own
// feed whenever `useDelayedPlaybackStatus` reports `"unavailable"`. Opaque
// (unlike FEED_OVERLAY_STYLE) and above every other layer: the whole point
// is that the operator must never see live, undelayed pixels here, the
// dark background + centred reason IS the "no signal" visual language this
// package already uses for a disconnected feed, reused for the "can't
// delay" case rather than invented fresh.
/** The header badge of a picture that has stopped updating. */
const STALE_BADGE: PanelBadge = {
  id: "feed-stale",
  label: "STALE",
  tone: "warn",
  title: "The picture has stopped updating",
};

const FEED_SIGNAL_STYLE: CSSProperties = {
  position: "absolute",
  top: "var(--gutter-overlay)",
  left: "var(--gutter-overlay)",
  /* Bounded on the right so a long label wraps inside the picture rather
     than running off it. */
  right: "var(--gutter-overlay)",
  display: "flex",
  // Above the SDK's noise and top gradient (2) and its action bar (3), below
  // the delayed controls: it is a label, not a scrim.
  zIndex: 3,
  pointerEvents: "none",
};

const FEED_LABEL_STYLE: CSSProperties = { whiteSpace: "normal", minWidth: 0 };

/* A picture Kerbcast could not draw: black, under the label and the controls. */
const FEED_BLACK_STYLE: CSSProperties = {
  position: "absolute",
  inset: 0,
  zIndex: 2,
  background: "#000",
  pointerEvents: "none",
};

/* Over the static the label needs a solid ground of its own to be read. */
const FEED_SIGNAL_ON_STATIC_STYLE: CSSProperties = {
  ...FEED_SIGNAL_STYLE,
  right: "auto",
  maxWidth: "calc(100% - 2 * var(--gutter-overlay))",
  borderRadius: "999px",
  background: "#000",
};

const FEED_UNAVAILABLE_STYLE: CSSProperties = {
  position: "absolute",
  inset: 0,
  // Above every layer it is replacing, ours and the SDK's alike: the delayed
  // controls at 4, the chips at 3, the SDK's own action bar at 3 and its top
  // gradient at 2. A scrim the SDK's controls draw through would be a scrim
  // that let the operator work an undelayed camera. Literal, in the feed's own
  // stacking context: this is not app-global chrome and does not belong on the
  // --z-* ladder.
  zIndex: 5,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "var(--gap-related-comfortable)",
  padding: "var(--gutter-overlay)",
  textAlign: "center",
  background: "rgba(0, 0, 0, 0.92)",
  pointerEvents: "auto",
};

