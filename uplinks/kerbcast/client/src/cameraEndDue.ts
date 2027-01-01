import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import { DEFAULT_PACING_MAX_LEAD_SECONDS } from "@ksp-gonogo/sitrep-sdk/media";
import type { CameraSite } from "./CameraFeed/cameraSite.js";
import type { FrameRelease } from "./CameraFeed/networkRelease.js";
import { UNHEARD_AFTER_MS } from "./CameraFeed/unheardCameras.js";

/**
 * How far past a camera's end the delayed view must run before the end is
 * shown, in game seconds: the longest the frame pacer may still be holding a
 * frame captured before it.
 */
export const END_REVEAL_MARGIN_SECONDS = DEFAULT_PACING_MAX_LEAD_SECONDS;

/** The shared view clock as the reveal reads it: the delayed edge and the game's present. */
export type RevealClock = DelayClockLike & { utNowEstimate?(): number };

/** A camera's end as {@link cameraEndDue} judges it. */
export interface DatedEnd {
  /** The game time the end was reported at. */
  ut: number;
  /** Whether this screen first heard of the camera as destroyed. */
  neverLive: boolean;
  /** How long the end has been held, in wall-clock milliseconds. */
  heldMs: number;
}

/**
 * Whether the delayed view of the place a camera stands has reached the game
 * time `ut`, so that something which happened there at `ut` may be shown.
 *
 * A camera on the craft being flown is judged by the shared view clock's delayed
 * edge. A command camera is judged by the delay its own frames are released at,
 * which `groundRelease` gives for the game's present, and by the shared edge
 * while that is not known. A camera on another craft, and a kerbal's
 * face camera aboard one no longer flown, are judged by the game's present less
 * that craft's own signal delay. `undefined` when nothing says: the craft the
 * camera is on is not known yet, or nothing has ever been heard from it.
 */
export function delayedViewReached(
  ut: number,
  site: CameraSite,
  shared: RevealClock,
  groundRelease?: (nowUt: number) => FrameRelease | undefined,
): boolean | undefined {
  if (site.kind === "none" || site.kind === "pending") return undefined;
  if (site.kind === "ground") {
    const now = shared.utNowEstimate?.();
    const release =
      now !== undefined && Number.isFinite(now) ? groundRelease?.(now) : undefined;
    if (now === undefined || release?.delaySeconds == null) {
      return shared.confirmedEdgeUt() >= ut;
    }
    return Math.min(now - release.delaySeconds, release.notAfterUt ?? Infinity) >= ut;
  }
  const delaySeconds =
    site.kind === "elsewhere" ? site.delaySeconds : site.leftDelaySeconds;
  if (site.kind === "active" && delaySeconds === undefined) {
    return !site.outOfContact && shared.confirmedEdgeUt() >= ut;
  }
  if (delaySeconds === undefined) return undefined;
  const present = shared.utNowEstimate?.();
  if (present === undefined || !Number.isFinite(present)) return undefined;
  /* A craft out of contact sends no news of what happens to it, however long ago it was. */
  return !site.outOfContact && present - delaySeconds >= ut;
}

/**
 * Whether a camera's end may now be shown: the delayed view of the place it
 * stands has run {@link END_REVEAL_MARGIN_SECONDS} past the end, so every frame
 * captured before it has played.
 *
 * A camera first heard of as destroyed, on a craft nothing has been heard from
 * for {@link UNHEARD_AFTER_MS}, was never known alive here, and its end is due.
 * Any other end that cannot be dated stays held.
 */
export function cameraEndDue(
  end: DatedEnd,
  site: CameraSite,
  shared: RevealClock,
  groundRelease?: (nowUt: number) => FrameRelease | undefined,
): boolean {
  const reached = delayedViewReached(
    end.ut + END_REVEAL_MARGIN_SECONDS,
    site,
    shared,
    groundRelease,
  );
  if (reached !== undefined) return reached;
  return (
    end.neverLive &&
    site.kind === "elsewhere" &&
    end.heldMs >= UNHEARD_AFTER_MS
  );
}

/** Whether nothing can say when an end at this site is due. */
export function endUndatable(site: CameraSite, shared: RevealClock): boolean {
  return delayedViewReached(0, site, shared) === undefined;
}
