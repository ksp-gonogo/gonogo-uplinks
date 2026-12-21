import { type DataSourceStatus, value } from "@ksp-gonogo/sitrep-sdk";
import { writeQuantity } from "@ksp-gonogo/ui-kit";

/**
 * Which part of the path from a camera to this screen a feed fault lies on:
 * the in-game signal between the craft and the command centre, the real
 * network between this screen and the game, Kerbcast itself, the craft, or
 * this browser. `camera` is a fault of no side: the camera is not there.
 */
export type FeedFaultSide =
  | "signal"
  | "network"
  | "kerbcast"
  | "craft"
  | "browser"
  | "camera";

/** One fault of a camera feed: the side it lies on and the label the picture carries for it. */
export interface FeedFault {
  side: FeedFaultSide;
  label: string;
  tone: "info" | "warn" | "nogo";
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
  /** The camera was destroyed or has left the camera list after being on it, as far as the signal delay has shown. */
  cameraLost: boolean;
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
  /** Whether Kerbcast's clock has been heard in the last few seconds. */
  clockHeard: boolean;
  /** How many seconds behind the game the telemetry on this screen runs; `null` when it cannot be measured. */
  telemetryLateSeconds: number | null;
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
     bring its picture back. */
  if (facts.cameraLost) return NO_SIGNAL;
  if (facts.linkLost) {
    return { side: "signal", label: "SIGNAL: NO LINK", tone: "nogo" };
  }
  if (facts.powerLost) {
    return { side: "craft", label: "CRAFT: NO POWER", tone: "nogo" };
  }
  if (facts.reacquiring) {
    return { side: "camera", label: "RE-ACQUIRING CAMERA", tone: "info" };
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
      return { side: "camera", label: "NO CAMERA", tone: "info" };
    }
    return facts.telemetryHeard
      ? { side: "kerbcast", label: "KERBCAST: NO VIDEO", tone: "info" }
      : { side: "network", label: "NETWORK: NO TELEMETRY", tone: "info" };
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
  if (facts.videoArriving === null) {
    return { side: "camera", label: "FEED STALLED", tone: "warn" };
  }
  /* Within the first signal delay of the link, the picture is still in transit
     and nothing newer has reached the command centre: no signal, on the
     game's side. */
  if (facts.delayWindowOpen) return NO_SIGNAL;
  /* Delayed video still arrives continuously, so past that window a stopped
     picture with the in-game link up and nothing measured against Kerbcast is
     the real network: its connection status and video counters can keep
     reading live while it has stopped carrying the picture. Static needs a
     positive cause from the game, so this holds the last frame. */
  return { side: "network", label: "VIDEO STALLED", tone: "warn" };
}

/** The label a feed with no camera to show carries while this screen cannot reach Kerbcast at `address`. */
export function unreachableLabel(address: string): string {
  return `NETWORK: KERBCAST UNREACHABLE AT ${address}`;
}

/** The label a feed carries in a browser that cannot decode the camera video. */
export const NO_DECODER_LABEL = "BROWSER: NO H.264 DECODER";
