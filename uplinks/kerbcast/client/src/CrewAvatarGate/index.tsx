import type { CrewLocation } from "@ksp-gonogo/kerbcast";
import { CrewLocation as CrewLocationEnum } from "@ksp-gonogo/kerbcast";
import {
  KerbalFaceFeed,
  KerbcastProvider,
  type KerbcastSubscriptions,
  useKerbcastClient,
  useKerbcastSubscriptions,
} from "@ksp-gonogo/kerbcast-react";
import type { SlotProps } from "@ksp-gonogo/sitrep-sdk";
import {
  getUplinkHandle,
  observedValue,
  registerAugment,
  useSetting,
  useTelemetry,
} from "@ksp-gonogo/sitrep-sdk";
import { Badge, TextButton, useModal } from "@ksp-gonogo/ui-kit";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useMemo } from "react";
import { LostSignalStatic } from "../CameraFeed/LostSignalStatic.js";
import { OnScreenOnly } from "../CameraFeed/OnScreenOnly.js";
import { useDelayedKerbcastStream } from "../CameraFeed/useDelayedKerbcastStream.js";
import { useReportFaceSize } from "../CameraFeed/useReportFaceSize.js";
import { useKerbcastCameras } from "../hooks/useKerbcastCameras.js";
import type { KerbcastDataSource } from "../KerbcastDataSource.js";
import { KERBCAST } from "../uplink.js";
import { selectKerbalCamera } from "./selectKerbalCamera.js";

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
  const isEva = crewLocation === CrewLocationEnum.Eva;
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

  return (
    <TextButton
      type="button"
      style={AVATAR_BUTTON_STYLE}
      onClick={() =>
        open(
          <KerbcastProvider client={client} subscriptions={subscriptions}>
            <div style={SPOTLIGHT_BODY_STYLE}>
              <SpotlightFace flightId={flightId}>
                {crewLocation && (
                  <LocationBadge isEva={isEva} corner="spotlight" />
                )}
              </SpotlightFace>
            </div>
          </KerbcastProvider>,
          { title: crewName, width: "360px" },
        )
      }
      aria-label={`Spotlight ${crewName}'s ${isEva ? "EVA" : "seated"} face camera`}
    >
      <KerbalFaceFeed
        flightId={flightId}
        showActions={false}
        reportSize={false}
        useStream={useDelayedKerbcastStream}
      >
        {crewLocation && <LocationBadge isEva={isEva} corner="avatar" />}
      </KerbalFaceFeed>
    </TextButton>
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
  children,
}: {
  flightId: number;
  children: ReactNode;
}) {
  const linkLost = useCraftLinkLost();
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
    <KerbalFaceFeed
      flightId={flightId}
      size={320}
      useStream={useDelayedKerbcastStream}
    >
      {children}
    </KerbalFaceFeed>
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

const SPOTLIGHT_BADGE_POSITION: CSSProperties = {
  position: "absolute",
  bottom: "var(--gap-related-compact)",
  right: "var(--gap-related-compact)",
};
