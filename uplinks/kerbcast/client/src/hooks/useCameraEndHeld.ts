import { getUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import { useSyncExternalStore } from "react";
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
