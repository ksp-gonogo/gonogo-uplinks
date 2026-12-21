import { getUplinkHandle, useViewClockOptional } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useState, useSyncExternalStore } from "react";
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
  const [reached, setReached] = useState(false);

  useEffect(() => {
    if (endUt === null) {
      setReached(false);
      return;
    }
    /* With no telemetry stream there is no delay, so the end is already shown. */
    if (!view) {
      setReached(true);
      return;
    }
    const check = () => {
      const due = delayedViewReached(endUt, site, view) === true;
      setReached(due);
      return due;
    };
    if (check()) return;
    const timer = setInterval(() => {
      if (check()) clearInterval(timer);
    }, END_CHECK_MS);
    return () => clearInterval(timer);
  }, [endUt, view, site]);

  return reported || (endUt !== null && reached);
}
