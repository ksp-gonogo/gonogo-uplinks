import { CameraLifecycle, type CameraState } from "@ksp-gonogo/kerbcast";
import { isNetworkCamera } from "@ksp-gonogo/kerbcast-react";

/**
 * Whether `next` is the same camera network as `before` under a new name.
 * Kerbcast rebuilds a network's camera for a rename and reports a new `attach`
 * for it, while the picture goes on from the same game time. Useful for keeping
 * the frames already held for a network through a rename. Used by the camera
 * feed's delay. The member on air may differ, as it may at any cut.
 */
export function isNetworkRename(
  before: CameraState | null | undefined,
  next: CameraState | null | undefined,
): boolean {
  return (
    !!before &&
    !!next &&
    before.flightId === next.flightId &&
    before.vesselName !== next.vesselName &&
    isNetworkCamera(before) &&
    isNetworkCamera(next) &&
    before.lifecycle !== CameraLifecycle.Destroyed &&
    next.lifecycle !== CameraLifecycle.Destroyed
  );
}
