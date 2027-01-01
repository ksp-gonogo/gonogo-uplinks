import { type DataSourceStatus, value } from "@ksp-gonogo/sitrep-sdk";
import { writeQuantity } from "@ksp-gonogo/ui-kit";
import type { UndrawnReason } from "./historyFrame.js";

/**
 * Which part of the path from a camera to this screen a feed fault lies on:
 * the in-game signal between the craft and the command centre, the real
 * network between this screen and the game, Kerbcast itself, the craft, or
 * this browser. `camera` is a fault of no side: the camera is not there.
 * `record` is Kerbcast's record of the past, which a delayed picture is drawn
 * from.
 */
export type FeedFaultSide =
  | "signal"
  | "network"
  | "kerbcast"
  | "craft"
  | "browser"
  | "camera"
  | "record";

/** One fault of a camera feed: the side it lies on and the label the picture carries for it. */
export interface FeedFault {
  side: FeedFaultSide;
  label: string;
  tone: "info" | "warn" | "nogo";
  /** Kerbcast could not draw the instant the record is at. */
  black?: true;
  /** The picture is covered by static: the camera is being rebuilt after a craft switch or a scene load. */
  rebuilding?: true;
  /** Kerbcast is still building the ground the instant needs. */
  loading?: true;
}

/** What is known about a camera feed at one instant, as {@link feedFault} reads it. */
export interface FeedFacts {
  /** This browser has no way to hold video back by the signal delay. */
  cannotDelay: boolean;
  /** The in-game link to where the camera is has dropped. */
  linkLost: boolean;
  /** The craft the camera is on has no Electric Charge. */
  powerLost: boolean;
  /** A camera that left is being bound again. */
  reacquiring: boolean;
  /** The picture's own state: no stream bound, a stream that has stopped, or `null` while it plays. */
  picture: "none" | "stalled" | null;
  /** The camera connection's status, `undefined` when there is none. */
  status: DataSourceStatus | undefined;
  /** Whether the craft's camera list has been heard over telemetry. */
  telemetryHeard: boolean;
  /** Whether Kerbcast lists the camera. */
  cameraListed: boolean;
  /** The camera was selected moments ago and has had no chance to show a picture. */
  awaitingFirstPicture: boolean;
  /** The camera was destroyed or has left the camera list after being on it, as far as the signal delay has shown. */
  cameraLost: boolean;
  /** Kerbcast reported the camera's part destroyed, and the signal delay has shown it; the part is gone rather than out of reach. */
  cameraDestroyed: boolean;
  /** The camera is a network that has been deleted. */
  networkDeleted: boolean;
  /** Kerbcast has reported the camera's end and the signal delay has not shown it yet. */
  endHeld: boolean;
  /** Whether video packets are arriving for the camera; `null` when the browser does not say. */
  videoArriving: boolean | null;
  /** How many seconds ago video packets last arrived; `null` while they arrive or when the browser does not say. */
  videoAbsentSeconds: number | null;
  /** The one-way signal delay the picture is shown at, in seconds; 0 with none. */
  delaySeconds: number;
  /** Less than one signal delay has passed since the link came up or the feed started, so no picture taken after that can have reached the command centre yet. */
  delayWindowOpen: boolean;
  /** The delay window opened on a move from one camera to another. */
  movedCamera: boolean;
  /** Signal delay was switched on over a picture less than about one delay ago, so the last picture is held until the first delayed one. */
  delaySwitchedOn: boolean;
  /** The game is paused, so no new picture is being made. */
  gamePaused: boolean;
  /** Whether Kerbcast's clock has been heard in the last few seconds. */
  clockHeard: boolean;
  /** How many seconds behind the game the telemetry on this screen runs; `null` when it cannot be measured. */
  telemetryLateSeconds: number | null;
  /** Why the frame the screen shows is black, or `null` when it is drawn. */
  undrawn: UndrawnReason | null;
  /** Game seconds the picture on screen has been held past its own instant, or `null` while newer frames arrive. */
  heldSeconds: number | null;
  /** Whether the home command centre has ever heard from the camera's craft; `null` when not known. */
  craftHeard: boolean | null;
  /** The words for the reason there is no picture have applied longer than {@link WAITING_LABEL_AFTER_SECONDS}. */
  waitingLong: boolean;
  /** Words already on screen for an earlier reason, which stay until this one's have lasted. */
  earlierWords?: string;
  /**
   * Set while the picture is still settling and video packets are arriving, so
   * a stopped picture is a slow link and not a fault. `waited` is whether its
   * static has lasted {@link WAITING_LABEL_AFTER_SECONDS}.
   */
  settling?: { waited: boolean } | null;
  /** No picture of this camera has been on screen since it was selected, the page loaded or the game reloaded. */
  firstPictureAwaited: boolean;
}

/** A rebuilt camera's static carries CAMERA: WAITING, and a picture held while the ground is built carries its RECORD message, once it has waited this many real seconds. */
export const WAITING_LABEL_AFTER_SECONDS = 5;

/** Before a camera's first picture, a record with no entry for it says so only after this many real seconds. */
export const NO_RECORD_LABEL_AFTER_SECONDS = 30;

/** The label every picture Kerbcast cannot draw from its record carries; the reason goes to the log. */
export const RECORD_CANNOT_DISPLAY = "RECORD: CANNOT DISPLAY THIS CRAFT'S FEED";

/** The label each reason for a black picture carries. */
export const UNDRAWN_LABEL: Record<UndrawnReason, string> = {
  "no-record": RECORD_CANNOT_DISPLAY,
  "near-terrain": RECORD_CANNOT_DISPLAY,
  "in-atmosphere": RECORD_CANNOT_DISPLAY,
  "no-light-speed": RECORD_CANNOT_DISPLAY,
  unknown: RECORD_CANNOT_DISPLAY,
  "part-absent": "PART NOT FITTED",
  "part-ended": "NO SIGNAL",
  withheld: "CAMERA: WAITING",
  "not-seated": RECORD_CANNOT_DISPLAY,
  "no-still": RECORD_CANNOT_DISPLAY,
};

function heldFor(seconds: number): string {
  return seconds < 60
    ? writeQuantity(value("s", Math.round(seconds)))
    : writeQuantity(value("min", Math.floor(seconds / 60)));
}

/**
 * Whether a feed with this fault draws static over its picture. Static is the
 * look of a cause inside the game: the link to the craft, the craft's power, or
 * a picture still within its first signal delay; every other fault leaves the
 * last picture still on
 * screen, so the operator can tell a fault of the real network from one of the
 * game. Used by the camera feed.
 */
export function drawsStatic(fault: FeedFault | null): boolean {
  return fault?.side === "signal" || fault?.side === "craft";
}

const NO_SIGNAL: FeedFault = { side: "signal", label: "NO SIGNAL", tone: "nogo" };

/** There is no camera there, so nothing is to be said of a link to it. */
export const NO_CAMERA: FeedFault = { side: "camera", label: "NO CAMERA", tone: "info" };

const LOST: FeedFault = { side: "camera", label: "LOST", tone: "nogo" };

/** Whether the fault's label is shown; a camera rebuilt moments ago shows its static with no words. */
export function hasLabel(fault: FeedFault | null): fault is FeedFault {
  return fault !== null && fault.label !== "";
}

/** Telemetry is reported late from this many seconds behind. */
export const TELEMETRY_LATE_SECONDS = 2;

function late(seconds: number): string {
  return writeQuantity(value("s", Math.round(seconds)));
}

/**
 * The fault a camera feed is showing, or `null` when the picture is playing
 * with nothing wrong. One fault is reported at a time, the one nearest the
 * camera that explains the picture.
 */
export function feedFault(facts: FeedFacts): FeedFault | null {
  if (facts.cannotDelay) {
    return { side: "browser", label: "BROWSER: CANNOT DELAY VIDEO", tone: "nogo" };
  }
  /* A camera known to be lost outranks the link to where it was: no link can
     bring its picture back. Its part destroyed reads LOST, whether the record
     or the camera list showed the end; any other end (unloaded, left the
     list, the game left flight) only says the camera is out of reach, so it
     reads NO SIGNAL. */
  const ended = facts.cameraLost || facts.undrawn === "part-ended";
  /* A deleted network is not out of reach: there is no camera there. */
  if (ended && facts.networkDeleted) return NO_CAMERA;
  if (ended && facts.cameraDestroyed) return LOST;
  if (ended) return NO_SIGNAL;
  if (facts.linkLost) {
    return { side: "signal", label: "SIGNAL: NO LINK", tone: "nogo" };
  }
  if (facts.powerLost) {
    return { side: "craft", label: "CRAFT: NO POWER", tone: "nogo" };
  }
  if (facts.reacquiring) {
    return { side: "camera", label: "RE-ACQUIRING CAMERA", tone: "info" };
  }
  /* A camera withheld on a craft home has never heard from is black because
     no signal from it has ever arrived: the same NO SIGNAL, and the same
     static, as a picture still in transit. */
  if (facts.undrawn === "withheld" && facts.craftHeard === false) {
    return { side: "signal", label: "NO SIGNAL", tone: "nogo" };
  }
  /* No reason is worth words until it has lasted: the static stays, with any
     words already up. A camera rebuilt after a craft switch or a scene load has
     no instant yet, and shows static however long that goes on. Ground still
     being built, once a picture has been shown, is handled below. */
  const earlier = facts.earlierWords ?? "";
  if (facts.undrawn === "withheld") {
    return {
      side: "camera",
      label: facts.waitingLong ? UNDRAWN_LABEL.withheld : earlier,
      tone: "info",
      rebuilding: true,
    };
  }
  if (
    facts.undrawn !== null &&
    !facts.waitingLong &&
    (facts.firstPictureAwaited || facts.undrawn !== "near-terrain")
  ) {
    return { side: "camera", label: earlier, tone: "info", rebuilding: true };
  }
  /* Kerbcast builds the ground along the path ahead, so a few black seconds
     near it are the ground still loading: the message shows only once the
     wait has gone on. */
  if (facts.undrawn === "near-terrain" && !facts.waitingLong) {
    return { side: "record", label: earlier, tone: "info", loading: true };
  }
  if (facts.undrawn !== null) {
    return {
      side: facts.undrawn === "part-absent" ? "camera" : "record",
      label: UNDRAWN_LABEL[facts.undrawn],
      tone: "info",
      black: true,
    };
  }
  if (facts.heldSeconds !== null) {
    return {
      side: "record",
      label: `PICTURE HELD: ${heldFor(facts.heldSeconds)} OLD`,
      tone: "warn",
    };
  }
  const lateBy = facts.telemetryLateSeconds;
  const telemetryLate: FeedFault | null =
    lateBy !== null && lateBy >= TELEMETRY_LATE_SECONDS
      ? { side: "network", label: `NETWORK: TELEMETRY ${late(lateBy)} LATE`, tone: "warn" }
      : null;
  if (facts.picture === null) {
    return facts.cameraListed && !facts.telemetryHeard
      ? { side: "network", label: "NETWORK: NO TELEMETRY", tone: "info" }
      : telemetryLate;
  }

  if (facts.status === "disconnected") {
    return { side: "network", label: "NETWORK: CONNECTING", tone: "info" };
  }
  if (facts.status === "reconnecting") {
    return { side: "network", label: "NETWORK: RECONNECTING", tone: "warn" };
  }
  if (facts.status === "error") {
    return { side: "network", label: "NETWORK: CONNECTION FAILED", tone: "nogo" };
  }
  if (facts.picture === "none") {
    if (!facts.cameraListed) {
      return NO_CAMERA;
    }
    /* A camera just selected has no video attached yet. Its picture is on the
       way, so it names nothing, as a camera the feed has moved to does. */
    if (facts.telemetryHeard && facts.awaitingFirstPicture) return null;
    return facts.telemetryHeard
      ? { side: "kerbcast", label: "KERBCAST: NO VIDEO", tone: "info" }
      : { side: "network", label: "NETWORK: NO TELEMETRY", tone: "info" };
  }
  /* A paused game sends no new picture, and Kerbcast's clock stands still with
     it, so neither stopped video nor a silent clock says anything about the
     network. A camera's end still holds. */
  if (facts.gamePaused && !facts.endHeld) {
    return telemetryLate;
  }
  /* Video that stopped arriving less than one signal delay ago has not yet
     stopped in the picture the command centre has received, so naming it
     would report an event before its picture arrives. */
  const stoppedInPicture =
    facts.videoArriving === false &&
    (facts.videoAbsentSeconds ?? 0) >= facts.delaySeconds;
  if (stoppedInPicture) {
    /* The picture ran out where Kerbcast reported the camera's end, so the
       loss has reached the screen and Kerbcast is not at fault. */
    if (facts.endHeld) return NO_SIGNAL;
    return facts.clockHeard
      ? { side: "kerbcast", label: "KERBCAST: NOT SENDING VIDEO", tone: "warn" }
      : { side: "network", label: "NETWORK: NOTHING FROM KERBCAST", tone: "warn" };
  }
  if (telemetryLate) return telemetryLate;
  if (facts.delaySwitchedOn) return null;
  if (facts.videoArriving === null) {
    return { side: "camera", label: "FEED STALLED", tone: "warn" };
  }
  /* Within the first signal delay of the link, the picture is still in transit
     and nothing newer has reached the command centre: no signal, on the
     game's side. A camera the feed has just moved to, with the link up, has a
     signal, so it names nothing while its picture starts. */
  if (facts.delayWindowOpen) return facts.movedCamera ? null : NO_SIGNAL;
  /* Delayed video still arrives continuously, so past that window a stopped
     picture with the in-game link up and nothing measured against Kerbcast is
     the real network: its connection status and video counters can keep
     reading live while it has stopped carrying the picture. Static needs a
     positive cause from the game, so this holds the last frame. */
  if (facts.settling) {
    return {
      side: "camera",
      label: facts.settling.waited ? UNDRAWN_LABEL.withheld : "",
      tone: "info",
      rebuilding: true,
    };
  }
  return { side: "network", label: "VIDEO STALLED", tone: "warn" };
}

/** The label a feed with no camera to show carries while this screen cannot reach Kerbcast at `address`. */
export function unreachableLabel(address: string): string {
  return `NETWORK: KERBCAST UNREACHABLE AT ${address}`;
}

/** The label a feed carries in a browser that cannot decode the camera video. */
export const NO_DECODER_LABEL = "BROWSER: NO H.264 DECODER";
