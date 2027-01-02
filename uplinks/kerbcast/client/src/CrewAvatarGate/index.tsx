import type { CrewLocation } from "@ksp-gonogo/kerbcast";
import { CrewLocation as CrewLocationEnum } from "@ksp-gonogo/kerbcast";
import {
  KerbalFaceFeed,
  KerbcastProvider,
  type KerbcastSubscriptions,
  useKerbcastClient,
  useKerbcastClock,
  useKerbcastSubscriptions,
} from "@ksp-gonogo/kerbcast-react";
import type { DelayClockLike, SlotProps } from "@ksp-gonogo/sitrep-sdk";
import {
  getUplinkHandle,
  observedValue,
  registerAugment,
  useSetting,
  useTelemetry,
  useViewClockOptional,
} from "@ksp-gonogo/sitrep-sdk";
import { Badge, TextButton, useModal } from "@ksp-gonogo/ui-kit";
import type { CSSProperties } from "react";
import { useEffect, useMemo, useState } from "react";
import { UNDRAWN_LABEL, WAITING_LABEL_AFTER_SECONDS } from "../CameraFeed/feedFault.js";
import {
  type HistoryFrameFacts,
  useHistoryFrame,
  useWaitedLong,
} from "../CameraFeed/historyFrame.js";
import { LostSignalStatic } from "../CameraFeed/LostSignalStatic.js";
import { OnScreenOnly } from "../CameraFeed/OnScreenOnly.js";
import {
  useDelayedKerbcastStream,
  usePictureAwaited,
} from "../CameraFeed/useDelayedKerbcastStream.js";
import { useNoFacePicture } from "./facePicture.js";
import { useReportFaceSize } from "../CameraFeed/useReportFaceSize.js";
import { useKerbcastCameras } from "../hooks/useKerbcastCameras.js";
import type { KerbcastDataSource } from "../KerbcastDataSource.js";
import { KERBCAST } from "../uplink.js";
import { selectKerbalCamera } from "./selectKerbalCamera.js";
import { useUndoneFace } from "./useUndoneFace.js";

/**
 * kerbcast crew-avatar augment: fills CrewStatus's `crew-status.avatar`
 * slot with a live per-kerbal face,
 * layering an EVA/IVA badge and a click-to-spotlight modal over kerbcast-
 * react's shared `KerbalFaceFeed` primitive.
 *
 * Two gates, both zero-cost when off/absent:
 *  - `requires: "kerbcast"` (below), the augment doesn't mount at all
 *    without the Uplink present; `<AugmentSlot>` enforces this.
 *  - the "kerbcast.embeddedFacecams" kill-switch (design item g): a
 *    COMPONENT-BOUNDARY split: off returns before the subscribing child
 *    mounts, so no facecam stream is ever requested.
 *
 * `selectKerbalCamera` correlates CrewStatus's name-keyed roster row
 * against kerbcast's `kind: Kerbal` cameras by `cameraName` (see that
 * module's doc: name is the only identity stable across seat<->EVA and the
 * only one both sides carry). When no camera matches (outside the flight
 * scene, kerbcast core not running, this kerbal not seated, embedded facecams
 * off) the augment fills the same cell with the kerbal's initial, so the
 * roster row keeps its size. That is an unavailable face, never an error, and
 * the live face replaces it as soon as a camera appears.
 *
 * A face is a picture from the craft, so it is delayed by the same one-way
 * delay as a part camera's picture (`useDelayedKerbcastStream`) and carried by
 * the craft's link as that picture is: while `comms.link` reports no link, the roster
 * cell shows the initial and an open spotlight shows the lost-signal static.
 *
 * A delayed face can also be a still portrait, or a black frame with a reason.
 * Each released frame says which: a still is shown as any picture is, a kerbal
 * with no seat or no portrait at that instant shows the initial, and any other
 * black frame shows the initial in the cell and its message in the spotlight.
 * A face shows the initial, in the cell and in the spotlight, until the signal
 * delay has brought its first frame here and Kerbcast has decoded it, and
 * again after a load takes the game back, until a frame of the loaded game is
 * on screen.
 */
export function KerbcastAvatarAugment({
  crewName,
}: SlotProps<"crew-status.avatar">) {
  const [embedded] = useSetting<boolean>("kerbcast.embeddedFacecams", true);
  if (!embedded) return <InitialPlaceholder crewName={crewName} />;
  return <FacecamAvatar crewName={crewName} />;
}

function FacecamAvatar({ crewName }: { crewName: string }) {
  const cameras = useKerbcastCameras();
  const camera = selectKerbalCamera(cameras, crewName);
  const linkLost = useCraftLinkLost();
  const ds = getUplinkHandle<KerbcastDataSource>("kerbcast");
  const client = ds?.getClient();

  // Kick the MEDIA connection once a face camera is known for this kerbal.
  // Mirrors DockingCameraAugment: the camera registry is populated by the
  // control-channel handshake, but `subscribeCamera`/`useKerbcastStream`
  // only bind a slot on an ALREADY-connected source, without this a
  // brokered station never opens a session for a kerbal it can already see
  // in the registry.
  useEffect(() => {
    if (!camera) return;
    ds?.ensureConnected();
  }, [camera, ds]);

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

  if (!camera || !client || !subscriptions || linkLost) {
    return <InitialPlaceholder crewName={crewName} />;
  }
  return (
    <OnScreenOnly>
      <KerbcastProvider client={client} subscriptions={subscriptions}>
        <FacecamAvatarFeed
          flightId={camera.flightId}
          crewName={crewName}
          crewLocation={camera.crewLocation}
        />
      </KerbcastProvider>
    </OnScreenOnly>
  );
}

/** The kerbal's first letter in the avatar's space, drawn while no face is available. Decorative: the roster row already names the kerbal. */
function InitialPlaceholder({ crewName }: { crewName: string }) {
  const initial = Array.from(crewName.trim())[0]?.toUpperCase() ?? "?";
  return (
    <div
      data-testid="crew-avatar-placeholder"
      aria-hidden="true"
      style={PLACEHOLDER_STYLE}
    >
      {initial}
    </div>
  );
}

function FacecamAvatarFeed({
  flightId,
  crewName,
  crewLocation,
}: {
  flightId: number;
  crewName: string;
  crewLocation?: CrewLocation;
}) {
  const { open } = useModal();
  const history = useHistoryFrame(flightId);
  const location = locationShown(history, crewLocation, useFramesDated(flightId));
  const [wrap, setWrap] = useState<HTMLDivElement | null>(null);
  const unseen = useFaceUnseen(flightId, wrap);
  // `useModal`'s dialog renders through a `createPortal` mounted at the
  // `ModalProvider` call site: OUTSIDE this component's own
  // `KerbcastProvider` ancestor. React context resolves by render-tree
  // position, not by where the JSX was constructed, so the spotlight's
  // `KerbalFaceFeed` needs its OWN provider, fed the same client/subscriptions
  // this feed already has (mirrors DockingCameraAugment's own inner
  // `KerbcastProvider`, same reasoning).
  const client = useKerbcastClient();
  const subscriptions = useKerbcastSubscriptions();
  useReportFaceSize(flightId);

  const face = (
    <TextButton
      type="button"
      style={unseen ? UNSEEN_BUTTON_STYLE : AVATAR_BUTTON_STYLE}
      onClick={() =>
        open(
          <KerbcastProvider client={client} subscriptions={subscriptions}>
            <div style={SPOTLIGHT_BODY_STYLE}>
              <SpotlightFace
                flightId={flightId}
                crewName={crewName}
                crewLocation={crewLocation}
              />
            </div>
          </KerbcastProvider>,
          { title: crewName, width: "360px" },
        )
      }
      aria-label={spotlightName(crewName, location)}
    >
      <div ref={setWrap} style={PAINTED_FACE_STYLE}>
        <KerbalFaceFeed
          flightId={flightId}
          showActions={false}
          reportSize={false}
          useStream={useDelayedKerbcastStream}
        >
          {history.undrawn !== null && !unseen && <InitialPlaceholder crewName={crewName} />}
          {location && !unseen && (
            <LocationBadge isEva={location === CrewLocationEnum.Eva} corner="avatar" />
          )}
        </KerbalFaceFeed>
      </div>
    </TextButton>
  );
  /* The feed runs behind the initial, because its first frame only arrives once it is mounted. */
  return (
    <div style={FACE_FRAME_STYLE}>
      {face}
      {unseen && (
        <div style={UNSEEN_COVER_STYLE}>
          <InitialPlaceholder crewName={crewName} />
        </div>
      )}
    </div>
  );
}

/**
 * Where the kerbal was in the frame on screen. A still is only ever taken in a
 * seat and a black frame shows no one. The camera list says where the kerbal
 * is now rather than one signal delay ago, so it is read only where the frames
 * themselves do not say.
 */
function locationShown(
  history: HistoryFrameFacts,
  listed: CrewLocation | undefined,
  dated: boolean,
): CrewLocation | undefined {
  if (history.undrawn !== null) return undefined;
  if (history.still) return CrewLocationEnum.Seat;
  return dated ? history.crewLocation : listed;
}

/** Whether this camera's frames are stamped by Kerbcast and released on the telemetry view's clock. */
function useFramesDated(flightId: number): boolean {
  const view = useViewClockOptional();
  const ds = getUplinkHandle<KerbcastDataSource>("kerbcast");
  return view !== undefined && ds?.frameStampFeed?.(flightId) != null;
}

/**
 * Whether there is no face to show in the `<video>` inside `wrap`: no picture
 * of the kerbal has reached the instant this screen shows yet, Kerbcast has
 * none to draw, or the one there is from before a load took the game back.
 */
function useFaceUnseen(flightId: number, wrap: HTMLElement | null): boolean {
  const client = useKerbcastClient();
  const noPicture = useNoFacePicture(client, flightId);
  const undone = useUndoneFace(client, flightId, wrap);
  const view = useViewClockOptional() as DelayClockLike | undefined;
  const { captureUt } = useKerbcastClock();
  const awaited = usePictureAwaited(flightId, view, useFramesDated(flightId), captureUt);
  return awaited || noPicture || undone;
}

/** The avatar button's accessible name. */
function spotlightName(crewName: string, location: CrewLocation | undefined): string {
  const camera =
    location === undefined
      ? "face camera"
      : `${location === CrewLocationEnum.Eva ? "EVA" : "seated"} face camera`;
  return `Spotlight ${crewName}'s ${camera}`;
}

/** What the spotlight draws over a face that is not live video. */
function SpotlightPictureState({
  flightId,
  crewName,
  history,
}: {
  flightId: number;
  crewName: string;
  history: HistoryFrameFacts;
}) {
  const waitedLong = useWaitedLong(flightId, WAITING_LABEL_AFTER_SECONDS);
  const { undrawn } = history;
  const waiting = undrawn === "withheld";
  const noPortrait = undrawn === "not-seated" || undrawn === "no-still";
  const caption =
    undrawn === null || noPortrait || (waiting && !waitedLong) ? null : UNDRAWN_LABEL[undrawn];
  return (
    <>
      {waiting && <LostSignalStatic />}
      {noPortrait && (
        <div style={UNSEEN_COVER_STYLE}>
          <InitialPlaceholder crewName={crewName} />
        </div>
      )}
      {undrawn !== null && !waiting && !noPortrait && (
        <div aria-hidden="true" style={SPOTLIGHT_BLACK_STYLE} />
      )}
      <div role="status" aria-live="polite" style={SPOTLIGHT_CAPTION_STYLE}>
        {caption && (
          <Badge tone="info" style={SPOTLIGHT_LABEL_STYLE}>
            {caption}
          </Badge>
        )}
      </div>
    </>
  );
}

/** Whether the craft's link is reported down. A link not yet reported is not a lost one. */
function useCraftLinkLost(): boolean {
  return observedValue(useTelemetry("comms.link"))?.connected === false;
}

/**
 * The spotlight's face. It reads the link itself because the dialog outlives
 * the roster cell that opened it: the cell falls back to the initial when the
 * link drops, and the picture here must go with it.
 */
function SpotlightFace({
  flightId,
  crewName,
  crewLocation,
}: {
  flightId: number;
  crewName: string;
  crewLocation?: CrewLocation;
}) {
  const linkLost = useCraftLinkLost();
  const history = useHistoryFrame(flightId);
  const location = locationShown(history, crewLocation, useFramesDated(flightId));
  const [wrap, setWrap] = useState<HTMLDivElement | null>(null);
  const unseen = useFaceUnseen(flightId, wrap);
  if (linkLost) {
    return (
      <div
        role="status"
        aria-label="No signal"
        data-testid="crew-spotlight-static"
        style={SPOTLIGHT_STATIC_STYLE}
      >
        <LostSignalStatic />
      </div>
    );
  }
  return (
    <div ref={setWrap}>
      <KerbalFaceFeed
        flightId={flightId}
        size={320}
        useStream={useDelayedKerbcastStream}
      >
        {unseen ? (
          <div style={UNSEEN_COVER_STYLE}>
            <InitialPlaceholder crewName={crewName} />
          </div>
        ) : (
          <SpotlightPictureState flightId={flightId} crewName={crewName} history={history} />
        )}
        {location && !unseen && (
          <LocationBadge isEva={location === CrewLocationEnum.Eva} corner="spotlight" />
        )}
      </KerbalFaceFeed>
    </div>
  );
}

/**
 * EVA/IVA corner badge, composed from the shared `Badge` (ui-kit) rather than
 * a bespoke styled span: two sizes (`avatar`: tiny, over the ~40px roster
 * cell; `spotlight`: the ui-kit default, over the 320px modal view).
 */
function LocationBadge({
  isEva,
  corner,
}: {
  isEva: boolean;
  corner: "avatar" | "spotlight";
}) {
  return (
    <Badge
      tone={isEva ? "warn" : "info"}
      size={corner === "avatar" ? "sm" : "md"}
      style={
        corner === "avatar" ? AVATAR_BADGE_POSITION : SPOTLIGHT_BADGE_POSITION
      }
    >
      {isEva ? "EVA" : "IVA"}
    </Badge>
  );
}

registerAugment({
  id: "kerbcast-crew-avatar",
  augments: "crew-status.avatar",
  requires: "kerbcast",
  component: KerbcastAvatarAugment,
  owner: KERBCAST,
});

export { selectKerbalCamera };

// Inline style objects + ui-kit primitives (Badge, TextButton) rather than a
// bespoke styled-components import: TextButton already carries the no-chrome
// reset and the shared `:focus-visible` ring; only the sizing here is local.

const AVATAR_BUTTON_STYLE: CSSProperties = {
  position: "relative",
  display: "block",
  width: "100%",
  height: "100%",
  padding: 0,
  borderRadius: "var(--radius-md)",
  overflow: "hidden",
};

const UNSEEN_BUTTON_STYLE: CSSProperties = { ...AVATAR_BUTTON_STYLE, visibility: "hidden" };

/* A hidden face is still painted under the initial, since a browser may report no frames for a video it does not paint. */
const PAINTED_FACE_STYLE: CSSProperties = { visibility: "visible" };

const FACE_FRAME_STYLE: CSSProperties = { position: "relative", width: "100%", height: "100%" };

const UNSEEN_COVER_STYLE: CSSProperties = { position: "absolute", inset: 0 };

const PLACEHOLDER_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: "100%",
  height: "100%",
  background: "var(--color-surface-raised)",
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-figure)",
  lineHeight: "var(--line-height-flush)",
  userSelect: "none",
};

const SPOTLIGHT_STATIC_STYLE: CSSProperties = {
  position: "relative",
  width: 320,
  height: 320,
  overflow: "hidden",
};

const SPOTLIGHT_BODY_STYLE: CSSProperties = {
  display: "flex",
  justifyContent: "center",
};

// All five numbers stay literal and move together or not at all. The 7px font
// is deliberately off every scale (4px below the smallest rung) so this
// three-character badge fits the corner of a ~40px roster cell, and the 1px
// offsets, the 3px horizontal padding and the 1.3 line box were all tuned
// around it. Taking a 2px spacing token (-1px per side) and --line-height-body
// (+0.1) while the anchor value is held fixed re-tunes the badge in two
// directions at once.
const AVATAR_BADGE_POSITION: CSSProperties = {
  position: "absolute",
  bottom: 1,
  right: 1,
  fontSize: 7,
  padding: "1px 3px",
  lineHeight: 1.3,
};

const SPOTLIGHT_BLACK_STYLE: CSSProperties = {
  position: "absolute",
  inset: 0,
  background: "#000",
};

const SPOTLIGHT_CAPTION_STYLE: CSSProperties = {
  position: "absolute",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  textAlign: "center",
  padding: "var(--gap-related-compact)",
};

/* The longest caption is wider than the spotlight, so it wraps instead of ending in an ellipsis. */
const SPOTLIGHT_LABEL_STYLE: CSSProperties = { whiteSpace: "normal", minWidth: 0 };

const SPOTLIGHT_BADGE_POSITION: CSSProperties = {
  position: "absolute",
  bottom: "var(--gap-related-compact)",
  right: "var(--gap-related-compact)",
};
