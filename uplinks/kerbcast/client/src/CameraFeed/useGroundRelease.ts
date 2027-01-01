import type { TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import {
  getUplinkHandle,
  useLatestValue,
  useObservedVantage,
} from "@ksp-gonogo/sitrep-sdk";
import { CameraKind } from "@ksp-gonogo/kerbcast";
import { useKerbcastCameras } from "../hooks/useKerbcastCameras.js";
import type { KerbcastDataSource } from "../KerbcastDataSource.js";
import { type CameraLink, delayFromHome, resolveCameraLink } from "./cameraLink.js";
import { comesFromHome, type FrameRelease, releaseViaHome } from "./networkRelease.js";
import { useCameraSites } from "./useCameraSites.js";

const NO_CRAFT_LINK: CameraLink = {
  connected: undefined,
  signalStrength: undefined,
  oneWay: undefined,
};

/**
 * At what delay, and up to which instant, the frames of ground camera
 * `flightId` are released at game time `nowUt`, as the camera feed releases
 * them. Useful for telling when the last picture a deleted camera network sent
 * has played. Used by the camera end keeper. It answers `undefined` for a
 * camera that is not a ground camera, and while nothing gives its delay.
 */
export function useGroundRelease(
  flightId: number,
): (nowUt: number) => FrameRelease | undefined {
  const camera = useKerbcastCameras().find((c) => c.flightId === flightId);
  const roster = useLatestValue<TopicPayload<"commandCentre.roster">>("commandCentre.roster");
  const separation = useLatestValue<TopicPayload<"commandCentre.separation">>(
    "commandCentre.separation",
  );
  const vantage = useObservedVantage();
  const sites = useCameraSites();
  const ds = getUplinkHandle<KerbcastDataSource>("kerbcast");
  return (nowUt) => {
    if (camera?.kind !== CameraKind.Command) return undefined;
    if (comesFromHome(camera)) {
      const fromHome = delayFromHome(roster, separation, vantage, sites);
      const bySite =
        fromHome == null
          ? undefined
          : releaseViaHome(ds?.frameSites(flightId) ?? [], nowUt, fromHome, roster, separation, sites);
      if (bySite) return bySite;
    }
    const oneWay = resolveCameraLink(camera, NO_CRAFT_LINK, roster, separation, vantage, sites)
      .oneWay?.magnitude;
    return oneWay === undefined ? undefined : { delaySeconds: oneWay };
  };
}
