import {
  CatalogContact,
  type DelayClockLike,
  type TopicClockLink,
  type VesselCrew,
  useStream,
  useTelemetry,
  useTopicClock,
  useViewClockOptional,
  getUplinkHandle,
} from "@ksp-gonogo/sitrep-sdk";
import { CameraKind } from "@ksp-gonogo/kerbcast";
import { useKerbcastCameras } from "../hooks/useKerbcastCameras.js";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { KerbcastDataSource } from "../KerbcastDataSource.js";
import type { KerbcastCameraEntry } from "../__generated__/contract.js";
import { CAMERA_TOPIC_PREFIX } from "../topics.js";

/** The Topic one camera's own state is delivered on, at the delay of the place the camera stands. */
export function cameraTopic(flightId: number): string {
  return `${CAMERA_TOPIC_PREFIX}${flightId}`;
}

/**
 * Where a camera stands relative to the craft being flown, which decides what
 * its picture is delayed by.
 *
 * - `none`: no camera is displayed
 * - `pending`: nothing has said which cameras the craft being flown carries, so
 *   nothing says which craft the camera is on
 * - `active`: the camera is on the craft being flown, as of the operator's last
 *   switch, or is a kerbal's face camera (which the craft's camera list never
 *   names), and rides the shared view clock. `drawnDelaySeconds` is the delay
 *   the flown craft's pictures are shown at, which is known before the shared
 *   clock has the craft's delay, or, once no craft is flown, the delay the
 *   camera was last shown at
 * - `ground`: the camera is a command camera at a ground station, which the
 *   camera feed releases against its own station's clock
 * - `elsewhere`: the camera is on another craft or at a ground station, and
 *   rides its own Topic's clock. `link` is that Topic's, so a camera whose site
 *   has no link of its own reads `"silent"` while the craft being flown is
 *   still live. `inContact` is whether the command centre is in contact with
 *   the craft the camera is on, which holds for a craft just switched away
 *   from before its camera's Topic has arrived. `delaySeconds` is the delay its
 *   own samples carry, or, before any has arrived, the delay it was last shown
 *   at on the craft being flown, as for a camera whose craft was destroyed
 */
export type CameraSite =
  | { kind: "none" }
  | { kind: "pending" }
  | {
      kind: "active";
      drawnDelaySeconds?: number;
      /** For a kerbal aboard a craft no longer flown: the delay that craft was last heard at. */
      leftDelaySeconds?: number;
      /** Whether no link reaches the command centre from the camera's craft, and nothing has said the craft is gone. */
      outOfContact?: boolean;
    }
  | { kind: "ground" }
  | {
      kind: "elsewhere";
      clock: DelayClockLike | undefined;
      link: TopicClockLink;
      inContact: boolean;
      /** Whether Kerbcast keeps this camera past a destruction of its part that the command centre can know of. */
      partEnded?: boolean;
      /** Whether no link reaches the command centre from the camera's craft, and nothing has said the craft is gone. */
      outOfContact?: boolean;
      delaySeconds: number | undefined;
    };

/**
 * The camera list of the craft being flown, or `undefined` before it has been
 * heard. A roster is a fact fitted by an event, so a held reading still names
 * the cameras, and a confirmed absence is the empty list.
 */
function activeCameras(
  reading: ReturnType<typeof useTelemetry<"kerbcast.cameras">>,
): KerbcastCameraEntry[] | undefined {
  if (reading.state === "observed" || reading.state === "held") {
    return reading.value;
  }
  if (reading.state === "absent") return [];
  return undefined;
}

/**
 * The craft the operator is flying now, which `kerbcast.flownCraft` carries
 * ahead of the signal delay, or `undefined` when no craft is flown or nothing
 * has said.
 */
export function useFlownCraft():
  | { vesselId: string; cameraIds: number[]; delaySeconds: number | undefined }
  | undefined {
  const reading = useTelemetry("kerbcast.flownCraft");
  if (reading.state !== "observed" && reading.state !== "held") return undefined;
  const { vesselId, cameraIds, delaySeconds } = reading.value;
  return vesselId
    ? {
        vesselId,
        cameraIds: cameraIds ?? [],
        delaySeconds: delaySeconds?.magnitude,
      }
    : undefined;
}

/** Whether the game has said that no craft is flown, as at the Space Center. */
export function useNoneFlown(): boolean {
  const reading = useTelemetry("kerbcast.flownCraft");
  return (reading.state === "observed" || reading.state === "held") && !reading.value.vesselId;
}

/**
 * The camera ids that count as the flown craft's: the ones it carries now, and
 * any the delayed list still names on that same craft. A delayed list for a
 * craft since switched away from counts for nothing. With no craft flown, the
 * delayed list alone says. `undefined` when neither has been heard.
 */
function useFlownCameraIds(): number[] | undefined {
  const flown = useFlownCraft();
  const list = activeCameras(useTelemetry("kerbcast.cameras"));
  if (flown === undefined && list === undefined) return undefined;
  const listed = (list ?? [])
    .filter((c) => flown === undefined || c.vesselId === flown.vesselId)
    .map((c) => c.cameraId)
    .filter((id): id is number => typeof id === "number");
  return [...new Set([...(flown?.cameraIds ?? []), ...listed])];
}

/**
 * The camera ids of the craft being flown, empty until they have been heard.
 * Holds one identity for as long as the ids are the same.
 */
export function useActiveCameraIds(): ReadonlySet<number> {
  const key = (useFlownCameraIds() ?? []).join(",");
  return useMemo(
    () => new Set(key === "" ? [] : key.split(",").map(Number)),
    [key],
  );
}

/** What this screen saw of a camera while it was on the craft being flown. */
interface LastFlown {
  vesselId?: string;
  delaySeconds?: number;
}

/* Keyed by the screen's clock, so a new stream provider starts with none. Shared by every consumer, so a camera picked after the switch is still known. */
const lastFlown = new WeakMap<DelayClockLike, Map<number, LastFlown>>();

function lastFlownOf(
  view: DelayClockLike | undefined,
  flightId: number,
): LastFlown | undefined {
  return view && lastFlown.get(view)?.get(flightId);
}

function noteFlown(
  view: DelayClockLike,
  flightId: number,
  seen: LastFlown,
): void {
  let cameras = lastFlown.get(view);
  if (cameras === undefined) {
    cameras = new Map();
    lastFlown.set(view, cameras);
  }
  cameras.set(flightId, { ...cameras.get(flightId), ...seen });
}

/**
 * What the tracking station's catalogue says of the command centre's contact
 * with the craft `vesselId`, as far as the signal delay has brought it. Nothing
 * for a craft it does not list, and before the catalogue has arrived.
 */
function useContact(vesselId: string | undefined): CatalogContact | undefined {
  const reading = useTelemetry("trackingStation.catalog");
  if (vesselId === undefined) return undefined;
  if (reading.state !== "observed" && reading.state !== "held") return undefined;
  const id = vesselId.replace(/^vessel:/, "");
  return reading.value.entries.find((e) => e.vesselId === id)?.contact ?? undefined;
}

/**
 * What the tracking station's catalogue says of a craft saved by id: that it
 * still exists, that it is gone or not listed, or nothing yet because the
 * catalogue has not arrived. `undefined` when no craft is named.
 */
export function useCraftStanding(
  vesselId: string | undefined,
): "unheard" | "exists" | "gone" | undefined {
  const reading = useTelemetry("trackingStation.catalog");
  if (vesselId === undefined) return undefined;
  if (reading.state !== "observed" && reading.state !== "held") return "unheard";
  const id = vesselId.replace(/^vessel:/, "");
  const entry = reading.value.entries.find((e) => e.vesselId === id);
  return entry && entry.contact !== CatalogContact.Gone ? "exists" : "gone";
}

/**
 * The craft camera `flightId` is on, as far as this screen has been told: by the
 * camera's own reading first, then by the list of the craft being flown.
 */
export function useCameraCraft(flightId: number | null): string | undefined {
  const own = useStream<KerbcastCameraEntry>(
    flightId === null ? "kerbcast.cameras" : cameraTopic(flightId),
  );
  const flown = useFlownCraft();
  const listed = activeCameras(useTelemetry("kerbcast.cameras"));
  if (flightId === null) return undefined;
  const ownOn =
    own.state === "observed" || own.state === "held" ? own.value.vesselId : undefined;
  return (
    ownOn ??
    (flown?.cameraIds.includes(flightId) ? flown.vesselId : undefined) ??
    listed?.find((c) => c.cameraId === flightId)?.vesselId ??
    undefined
  );
}

/** Whether no link reaches the command centre from the craft, and nothing has told it the craft is gone. */
function isOutOfContact(contact: CatalogContact | undefined): boolean {
  return (
    contact === CatalogContact.Silent ||
    contact === CatalogContact.Overdue ||
    contact === CatalogContact.Lost
  );
}

/**
 * The craft kerbal `name` is aboard and the delay it is heard at, from the
 * delayed crew list of the craft being flown. Nothing while that list does not
 * name them, and for a camera with no kerbal.
 */
function useCrewCraft(name: string | undefined): LastFlown | undefined {
  /* With no kerbal, a Topic already subscribed stands in and nothing is read from it. */
  const topic = name === undefined ? "kerbcast.cameras" : "vessel.crew";
  const { delaySeconds } = useTopicClock(topic);
  const reading = useStream<VesselCrew>(topic);
  if (name === undefined) return undefined;
  if (reading.state !== "observed" && reading.state !== "held") return undefined;
  const { crew, meta } = reading.value;
  if (!crew?.some((member) => member.name === name)) return undefined;
  return { vesselId: meta?.source, delaySeconds };
}

const NEVER = () => () => {};

/**
 * Whether Kerbcast keeps camera `flightId` past the destruction of its part.
 * What it draws from then on is the record of footage already on its way, so
 * the camera has no link left to lose.
 */
function useKeptPastPart(flightId: number | null): boolean {
  const ends = getUplinkHandle<KerbcastDataSource>("kerbcast")?.cameraEnds;
  return useSyncExternalStore(
    ends ? ends.subscribe : NEVER,
    () => ends !== undefined && flightId !== null && ends.partDestroyedAt(flightId) !== null,
  );
}

/**
 * Which clock the camera `flightId` is released against, and whether its
 * site's link is arriving. A camera that is not on the craft being flown is
 * read from its own per-camera Topic, which is subscribed only while the
 * camera is displayed.
 *
 * A camera whose craft cannot be told is `pending`, never assumed to be the
 * craft being flown's.
 */
export function useCameraSite(flightId: number | null): CameraSite {
  const flownIds = useFlownCameraIds();
  const isCommand = useKerbcastCameras().some(
    (c) => c.flightId === flightId && c.kind === CameraKind.Command,
  );
  const kerbal = useKerbcastCameras().find(
    (c) => c.flightId === flightId && c.kind === CameraKind.Kerbal,
  );
  const crewCraft = useCrewCraft(kerbal?.cameraName);
  const crewOn = crewCraft?.vesselId;
  const crewDelay = crewCraft?.delaySeconds;
  const onActive =
    flightId === null || flownIds === undefined ? undefined : flownIds.includes(flightId);
  // Subscribed for any displayed camera rather than only once it is known to
  // stand elsewhere: a camera on the craft being flown then already has its own
  // readings when the operator switches to another craft.
  const lens = useTopicClock(flightId === null ? "" : cameraTopic(flightId));
  const flown = useTopicClock("kerbcast.cameras");
  // Read from the delayed list itself: a camera left behind at a switch is off
  // the flown craft at once, while the delayed view still shows it there.
  const listed = activeCameras(useTelemetry("kerbcast.cameras"))?.find(
    (c) => c.cameraId === flightId,
  );
  const listedOn = listed?.vesselId ?? undefined;
  const flownCraft = useFlownCraft();
  const flownOn =
    flightId !== null && flownCraft?.cameraIds.includes(flightId)
      ? flownCraft.vesselId
      : undefined;
  const view = useViewClockOptional();
  useEffect(() => {
    if (!view || flightId === null) return;
    const vesselId = flownOn ?? listedOn;
    if (vesselId !== undefined) noteFlown(view, flightId, { vesselId });
    if (listed !== undefined && flown.delaySeconds !== undefined) {
      noteFlown(view, flightId, { delaySeconds: flown.delaySeconds });
    }
  }, [view, flightId, flownOn, listedOn, listed !== undefined, flown.delaySeconds]);
  useEffect(() => {
    if (!view || flightId === null || crewOn === undefined) return;
    noteFlown(view, flightId, { vesselId: crewOn });
    if (crewDelay !== undefined) noteFlown(view, flightId, { delaySeconds: crewDelay });
  }, [view, flightId, crewOn, crewDelay]);

  const seen = flightId === null ? undefined : lastFlownOf(view, flightId);
  // The camera's own reading names the craft it is on now, which differs from
  // the one it was last flown on once its part has separated. With no camera,
  // a Topic already subscribed stands in and nothing is read from it.
  const own = useStream<KerbcastCameraEntry>(
    flightId === null ? "kerbcast.cameras" : cameraTopic(flightId),
  );
  const ownOn =
    flightId !== null && (own.state === "observed" || own.state === "held")
      ? (own.value.vesselId ?? undefined)
      : undefined;
  const contact = useContact(ownOn ?? seen?.vesselId);
  const inContact = contact === CatalogContact.InContact;
  /* Kerbcast reports an end with no delay, so a craft whose signal went first must not be shown to have ended. */
  const outOfContact = isOutOfContact(contact);

  const partEnded = useKeptPastPart(flightId);

  if (flightId === null) return { kind: "none" };
  if (isCommand) return { kind: "ground" };
  if (kerbal) {
    const left = seen?.vesselId !== undefined && seen.vesselId !== flownCraft?.vesselId;
    return {
      kind: "active",
      leftDelaySeconds: left ? seen.delaySeconds : undefined,
      /* With no signal delay the face is live, so its end is too. */
      outOfContact: outOfContact && seen?.delaySeconds !== 0,
    };
  }
  if (onActive === undefined) return { kind: "pending" };
  if (onActive) {
    return {
      kind: "active",
      drawnDelaySeconds:
        /* A crash can leave no craft flown while the delayed list still names the camera: its picture plays on at the delay it had. */
        flownOn === undefined ? seen?.delaySeconds : flownCraft?.delaySeconds,
      outOfContact,
    };
  }
  return {
    kind: "elsewhere",
    partEnded: partEnded && !outOfContact,
    outOfContact,
    clock: lens.clock,
    link: lens.link,
    inContact,
    delaySeconds: lens.delaySeconds ?? seen?.delaySeconds,
  };
}

/** Whether the camera's picture must be held: it stands elsewhere, nothing is arriving from there, its craft is not known to be in contact, and its part has not been destroyed. */
export function isDark(site: CameraSite): boolean {
  return (
    site.kind === "elsewhere" && site.link !== "live" && !site.inContact && !site.partEnded
  );
}
