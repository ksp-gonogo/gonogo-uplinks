import type { CameraState } from "@ksp-gonogo/kerbcast";
import { CameraKind } from "@ksp-gonogo/kerbcast";
import { isNetworkCamera } from "@ksp-gonogo/kerbcast-react";
import type { TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import type { KerbcastCameraSite } from "../__generated__/contract.js";
import type { SiteRun } from "../siteRuns.js";

/** Up to which instant a picture may be released, and at what delay. */
export interface FrameRelease {
  /** The delay the frames now being released are held for; null while nothing may be. */
  delaySeconds: number | null;
  /** The instant not to release past while the next site's frames still wait out their own delay. */
  notAfterUt?: number;
}

/* Game seconds short of a cut, so the first frame of the next site is never let out with the last of this one. */
const BEFORE_CUT_SECONDS = 0.001;

/**
 * Whether a command camera's picture comes from home: a camera network, which
 * home puts together from what its members send, or a camera that stands on a
 * craft. Each frame is drawn as its site sees it at that moment, so it is held
 * for the way from that site to home.
 */
export function comesFromHome(
  camera: Pick<CameraState, "kind" | "flightId" | "commandCentre"> | undefined,
): boolean {
  if (camera?.kind !== CameraKind.Command) return false;
  return isNetworkCamera(camera) || isCraftSite(siteKeyOf(camera));
}

const STATION_PREFIX = "ground:";

/** Kerbcast's key for the site `camera` is seen from now, as its frames carry it. */
export function siteKeyOf(camera: Pick<CameraState, "commandCentre">): string | undefined {
  const id = camera.commandCentre?.stationId;
  return id?.startsWith(STATION_PREFIX) ? id.slice(STATION_PREFIX.length) : id;
}

/** Whether Kerbcast's key for a site names a craft and not a place on the ground. */
export const isCraftSite = (siteKey: string | undefined): boolean =>
  siteKey?.startsWith("vessel:") === true;

/**
 * How long a network's frame seen from `siteKey` takes to be at home: a craft's
 * own delay from `kerbcast.cameraSites`, which the roster does not list by that
 * key, and the routed path to its command centre for a ground station or launch
 * site, unless `kerbcast.cameraSites` gives it one, as it does while signal
 * delay is off. Null while no path reaches the site, and for a site nothing says the
 * delay of, which must never be shown as if it had none.
 */
export function delayToHome(
  siteKey: string,
  roster: TopicPayload<"commandCentre.roster"> | undefined,
  separation: TopicPayload<"commandCentre.separation"> | undefined,
  sites: readonly KerbcastCameraSite[] | undefined,
): number | null {
  const site = sites?.find((entry) => entry.siteKey === siteKey);
  const said = site?.delaySeconds?.magnitude;
  if (said !== undefined || isCraftSite(siteKey)) return said ?? null;
  const home = roster?.find((entry) => entry.isHome)?.id;
  const centre = site?.centre ?? `${STATION_PREFIX}${siteKey}`;
  if (!home) return null;
  if (centre === home) return 0;
  return (
    separation?.pairs.find((p) => p.from === home && p.to === centre)
      ?.oneWaySeconds?.magnitude ?? null
  );
}

/**
 * Whether a craft's site had lost its path to home at game time `atUt`, by the
 * craft's own clock. A screen asks about the instant the news now reaching it
 * was sent, so a picture still on its way when the path went plays out first.
 */
export function pathLostAt(site: KerbcastCameraSite | undefined, atUt: number): boolean {
  const lost = site?.lostUt?.magnitude;
  const returned = site?.returnedUt?.magnitude;
  return lost !== undefined && atUt >= lost && (returned === undefined || atUt < returned);
}

/**
 * The release of a picture whose site changes, at game time `nowUt`: each
 * frame is held for the delay of the site it was seen from, so after a cut the
 * frames still on their way from the last site arrive at that site's delay and
 * the next site's at its own.
 *
 * `delayOf` is the delay of one site, null while no path reaches it. The frames
 * of a site with no path are passed over once a later site has frames to show.
 * `undefined` when no run is known.
 */
export function releaseBySite(
  runs: readonly SiteRun[],
  nowUt: number,
  delayOf: (siteKey: string) => number | null,
): FrameRelease | undefined {
  if (runs.length === 0) return undefined;
  const at = runOnScreen(runs, nowUt, delayOf);
  const cut = runs[at + 1]?.fromUt;
  return {
    delaySeconds: delayOf(runs[at].siteKey),
    notAfterUt: cut === undefined ? undefined : cut - BEFORE_CUT_SECONDS,
  };
}

/**
 * {@link releaseBySite} for a picture that comes by way of home: each frame is
 * held for the way from its site to home and the `fromHome` seconds on to the
 * command centre the screen views from. Used by the camera feed widget to
 * release the picture, and by the camera end keeper to know when it has played.
 */
export function releaseViaHome(
  runs: readonly SiteRun[],
  nowUt: number,
  fromHome: number,
  roster: TopicPayload<"commandCentre.roster"> | undefined,
  separation: TopicPayload<"commandCentre.separation"> | undefined,
  sites: readonly KerbcastCameraSite[] | undefined,
): FrameRelease | undefined {
  return releaseBySite(runs, nowUt, (siteKey) => {
    const toHome = delayToHome(siteKey, roster, separation, sites);
    return toHome === null ? null : toHome + fromHome;
  });
}

/**
 * The index of the run whose frames are on screen at `nowUt`, by the rule of
 * {@link releaseBySite}: a run gives way once all its frames have been shown
 * and the first of the next has arrived.
 */
export function runOnScreen(
  runs: readonly SiteRun[],
  nowUt: number,
  delayOf: (siteKey: string) => number | null,
): number {
  let at = 0;
  for (; at + 1 < runs.length; at += 1) {
    const cutUt = runs[at + 1].fromUt;
    const delay = delayOf(runs[at].siteKey);
    const next = delayOf(runs[at + 1].siteKey);
    const allReleased = delay === null || nowUt - delay >= (runs[at].toUt ?? cutUt);
    if (!allReleased || next === null || nowUt - next < cutUt) break;
  }
  return at;
}
