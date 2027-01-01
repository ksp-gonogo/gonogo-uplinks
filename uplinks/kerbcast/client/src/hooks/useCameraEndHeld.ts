import { getUplinkHandle, useViewClockOptional } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useSyncExternalStore } from "react";
import { useCameraSite } from "../CameraFeed/cameraSite.js";
import { delayedViewReached, type RevealClock } from "../cameraEndDue.js";
import { END_CHECK_MS } from "../CameraEndKeeper.js";
import type { KerbcastDataSource } from "../KerbcastDataSource.js";

const NEVER = () => () => {};

/**
 * Whether Kerbcast has reported the end of camera `flightId` (destroyed, gone
 * from the list, moved to another craft) and the signal delay has not brought
 * the screen to it yet. False with no camera or no Kerbcast data source. It
 * says nothing the picture has not shown, so use it only to explain a picture
 * that has already stopped. Used by {@link CameraFeed}.
 */
export function useCameraEndHeld(flightId: number | null): boolean {
  const ds = getUplinkHandle<KerbcastDataSource>("kerbcast");
  return useSyncExternalStore(
    ds ? ds.cameraEnds.subscribe : NEVER,
    () => (ds && flightId !== null ? ds.cameraEnds.holds(flightId) : false),
  );
}

/**
 * What Kerbcast says of camera `flightId` with no delay: whether it has taken
 * the camera off its list, and whether it has reported its part destroyed.
 * Useful for telling a camera left behind with its craft from one that ended.
 * Used by {@link CameraFeed}.
 */
export function useCameraRemoval(flightId: number | null): { unlisted: boolean; destroyed: boolean } {
  const ds = getUplinkHandle<KerbcastDataSource>("kerbcast");
  const subscribe = ds ? ds.cameraEnds.subscribe : NEVER;
  /* The client's own list is read here too: a hold ends before a screen's copy of the list has caught up, and the two disagreeing would read as the camera coming back. */
  const unlisted = useSyncExternalStore(subscribe, () =>
    ds && flightId !== null
      ? ds.cameraEnds.unlisted(flightId) ||
        !ds.getClient().cameras.some((c) => c.flightId === flightId)
      : false,
  );
  const destroyed = useSyncExternalStore(subscribe, () =>
    ds && flightId !== null ? ds.cameraEnds.partDestroyedAt(flightId) !== null : false,
  );
  return { unlisted, destroyed };
}

/**
 * Whether the end the screen shows for camera `flightId` is its part's
 * destruction, rather than the camera leaving the list, its craft unloading or
 * the game leaving flight. Kerbcast says so either by reporting the camera
 * destroyed, or by keeping the camera past its part and flagging the part
 * destroyed; the flag is believed once the delayed view of the camera reaches
 * the time the part ended. False with no camera, no Kerbcast data source, or
 * a Kerbcast that sends neither. Used by {@link CameraFeed} to name a
 * destroyed camera LOST.
 */
export function useCameraPartDestroyed(flightId: number | null): boolean {
  const ds = getUplinkHandle<KerbcastDataSource>("kerbcast");
  const reported = useSyncExternalStore(
    ds ? ds.cameraEnds.subscribe : NEVER,
    () => (ds && flightId !== null ? ds.cameraEnds.partDestroyed(flightId) : false),
  );
  const endUt = useSyncExternalStore(
    ds ? ds.cameraEnds.subscribe : NEVER,
    () => (ds && flightId !== null ? ds.cameraEnds.partDestroyedAt(flightId) : null),
  );
  const view = useViewClockOptional() as RevealClock | undefined;
  const site = useCameraSite(flightId);
  const shown = useSyncExternalStore(
    ds ? ds.cameraEnds.subscribe : NEVER,
    () => (ds && flightId !== null ? ds.cameraEnds.partDestroyedShown(flightId) : false),
  );

  useEffect(() => {
    if (!ds || flightId === null || endUt === null || shown) return;
    const check = () => {
      /* With no telemetry stream there is no delay, so the end is already shown. */
      if (!view || delayedViewReached(endUt, site, view) === true) {
        ds.cameraEnds.notePartDestroyedShown(flightId, endUt);
      }
    };
    check();
    const timer = setInterval(check, END_CHECK_MS);
    return () => clearInterval(timer);
  }, [ds, flightId, endUt, shown, view, site]);

  return reported || shown;
}

/**
 * Whether the camera network that ran as camera `flightId` has been deleted.
 * Kerbcast says so with no delay, so use it only to explain a picture that has
 * already ended. Used by {@link CameraFeed}.
 */
export function useNetworkDeleted(flightId: number | null): boolean {
  const ds = getUplinkHandle<KerbcastDataSource>("kerbcast");
  return useSyncExternalStore(
    ds ? ds.deletedNetworks.subscribe : NEVER,
    () => (ds && flightId !== null ? ds.deletedNetworks.has(flightId) : false),
  );
}
