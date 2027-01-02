import type { CameraState } from "@ksp-gonogo/kerbcast";
import { CameraKind } from "@ksp-gonogo/kerbcast";
import type { TopicPayload, Value } from "@ksp-gonogo/sitrep-sdk";
import { value } from "@ksp-gonogo/sitrep-sdk";
import type { KerbcastCameraSite } from "../__generated__/contract.js";
import { comesFromHome, delayToHome, isCraftSite, pathSeenLost, siteKeyOf } from "./networkRelease.js";

/** The link a feed's signal level, badge and control mode are read from. */
export interface CameraLink {
  connected: boolean | undefined;
  signalStrength: Value<"ratio"> | undefined;
  /** One-way delay the operator's command takes to reach the camera; null when there is no path. */
  oneWay: Value<"s"> | null | undefined;
}

/**
 * The link a camera is reached over: the active craft's own link for a part
 * camera, and the link from the command centre the screen views from to the
 * camera's command centre for a command camera. Useful for keeping a camera on
 * the ground at full signal through a craft blackout. Used by the camera feed
 * widget for its signal badge, the picture degrade, the control mode and the
 * delay its picture is held for.
 *
 * A launch site is reached through the command centre `kerbcast.cameraSites`
 * names for it. A command camera at the viewing centre, or on the ground where
 * no command centre is known, reads full signal and no delay. A listed
 * centre other than the viewing one reads the delay of its routed path from the
 * viewing centre, and no link when `commandCentre.separation` holds no pair for
 * it. A camera network, and a command camera that stands on a craft, read the
 * way from the site on air to home and on to the viewing centre, since their
 * picture is put together at home. While nothing gives a craft's delay nothing
 * is claimed, neither full signal nor a lost link. They read no link from one delay after
 * the craft loses its path to home until one delay after it returns, which
 * `nowUt`, the game's present, tells; a network does only while none of its
 * members can be heard from. Until the roster has arrived and a viewing
 * centre is known (the observed vantage, else the roster's home), and for a
 * site on a craft until `kerbcast.cameraSites` has, nothing is claimed, so a
 * camera is never shown dark on news that has not arrived.
 */
export function resolveCameraLink(
  camera: Pick<CameraState, "kind" | "flightId" | "commandCentre"> | undefined,
  craft: CameraLink,
  roster: TopicPayload<"commandCentre.roster"> | undefined,
  separation: TopicPayload<"commandCentre.separation"> | undefined,
  observedVantage: string | undefined,
  sites: readonly KerbcastCameraSite[] | undefined,
  nowUt?: number,
): CameraLink {
  if (camera?.kind !== CameraKind.Command) return craft;

  const home = roster?.find((entry) => entry.isHome)?.id;
  const viewing = observedVantage ?? home;
  if (!viewing) return UNKNOWN;

  if (comesFromHome(camera)) {
    const siteKey = siteKeyOf(camera);
    if (!home || !siteKey) return UNKNOWN;
    const onward = delayFromHome(roster, separation, observedVantage, sites);
    const toHome = delayToHome(siteKey, roster, separation, sites);
    if (onward === null) return NO_LINK;
    if (onward === undefined) return UNKNOWN;
    /* `undefined` where nothing says: a delay that is not known is not a lost path. */
    const heardFrom = (key: string): boolean | undefined => {
      const way = delayToHome(key, roster, separation, sites);
      const site = sites?.find((entry) => entry.siteKey === key);
      if (way !== null) return nowUt === undefined || !pathSeenLost(site, nowUt - onward, way);
      if (!isCraftSite(key)) return separation ? false : undefined;
      return site?.lostUt != null && site.returnedUt == null ? false : undefined;
    };
    const members = [siteKey, ...otherMembers(camera, siteKey)].map(heardFrom);
    if (!members.includes(true)) return members.includes(undefined) ? UNKNOWN : NO_LINK;
    return { ...FULL, oneWay: toHome === null ? undefined : value("s", toHome + onward) };
  }

  const centre =
    sites?.find((site) => site.siteKey === siteKeyOf(camera))?.centre ??
    camera.commandCentre?.stationId;
  const listed =
    centre !== undefined && roster?.some((entry) => entry.id === centre);
  if (!listed || centre === viewing) return FULL;

  const pair = separation?.pairs.find(
    (p) => p.from === viewing && p.to === centre,
  );
  return pair ? { ...FULL, oneWay: pair.oneWaySeconds } : NO_LINK;
}

/* Members that are there no longer send nothing, though the last word of them may be of a path that stood. */
const NOT_THERE = new Set(["gone", "disabled", "unresolved"]);

function otherMembers(camera: Pick<CameraState, "commandCentre">, onAir: string): string[] {
  return (camera.commandCentre?.network?.vantages ?? [])
    .filter((member) => member.siteKey !== onAir && !NOT_THERE.has(member.state))
    .map((member) => member.siteKey);
}

/**
 * Seconds a picture put together at home takes to reach the command centre the
 * screen views from: none at home, null while no path joins the two, and
 * `undefined` while nothing says which centre is home or how far the craft
 * viewed from is. A viewing centre on a
 * craft is as far from home as `kerbcast.cameraSites` says, which is the route
 * the game has the craft on; `commandCentre.separation` gives the quickest one
 * planned, which can be another.
 */
export function delayFromHome(
  roster: TopicPayload<"commandCentre.roster"> | undefined,
  separation: TopicPayload<"commandCentre.separation"> | undefined,
  observedVantage: string | undefined,
  sites: readonly KerbcastCameraSite[] | undefined,
): number | null | undefined {
  const home = roster?.find((entry) => entry.isHome)?.id;
  if (!home) return undefined;
  if (observedVantage === undefined || observedVantage === home) return 0;
  const planned = separation?.pairs.find((p) => p.from === observedVantage && p.to === home);
  if (!planned) return null;
  const own = sites?.find((site) => site.centre === observedVantage && isCraftSite(site.siteKey));
  return own ? own.delaySeconds?.magnitude : planned.oneWaySeconds.magnitude;
}

const UNKNOWN: CameraLink = {
  connected: undefined,
  signalStrength: undefined,
  oneWay: undefined,
};

const FULL: CameraLink = {
  connected: true,
  signalStrength: value("ratio", 1),
  oneWay: value("s", 0),
};

const NO_LINK: CameraLink = {
  connected: false,
  signalStrength: value("ratio", 0),
  oneWay: null,
};
