import { observedValue, useTelemetry } from "@ksp-gonogo/sitrep-sdk";
import { CameraKind, type CameraState } from "@ksp-gonogo/kerbcast";

const ELECTRIC_CHARGE = "ElectricCharge";

/** Whether a camera's craft has no power, and the game instant of the reading that says it has some. */
export interface CraftPower {
  lost: boolean;
  poweredUt: number | undefined;
}

const NOT_KNOWN: CraftPower = { lost: false, poweredUt: undefined };

/**
 * Whether the part camera `camera` has no power: it is a camera on the active
 * vessel and that vessel's Electric Charge reads empty. False for a command
 * camera or a kerbal face camera, for a camera on another vessel, and while the
 * vessel's resources or name are not currently reported, because a missing
 * reading is not an empty battery. `craftId` is the craft the camera is on,
 * when known: two craft can share a name. Used by {@link CameraFeed} to cover the
 * picture of a camera that cannot be running.
 */
export function useCraftPowerLost(
  camera: CameraState | undefined,
  craftId?: string,
): CraftPower {
  const identity = observedValue(useTelemetry("vessel.identity"));
  const reading = useTelemetry("vessel.resources");
  const resources = observedValue(reading);
  if (!camera || camera.kind === CameraKind.Command || camera.kind === CameraKind.Kerbal) {
    return NOT_KNOWN;
  }
  if (!identity || identity.name !== camera.vesselName) return NOT_KNOWN;
  if (craftId && identity.vesselId && craftId.replace(/^vessel:/, "") !== identity.vesselId) {
    return NOT_KNOWN;
  }
  const charge = resources?.resources?.[ELECTRIC_CHARGE];
  if (!charge || reading.state !== "observed") return NOT_KNOWN;
  return charge.current.magnitude <= 0
    ? { lost: true, poweredUt: undefined }
    : { lost: false, poweredUt: reading.atUt.magnitude };
}
