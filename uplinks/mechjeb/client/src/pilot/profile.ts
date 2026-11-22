/**
 * The ascent settings of a craft's MechJeb, as the pilot flies by them. Metres,
 * degrees, seconds and pascals, as MechJeb saves them.
 */
export interface AscentProfile {
  /** The MechJeb version that saved the settings, such as `"2.15.4.0"`. */
  version: string;
  /** Which guidance flies the ascent: `"classic"` or another MechJeb has, which the pilot does not model. */
  guidance: string;
  /** True for MechJeb to set the turn from the body's air, false for the fixed turn below. */
  autoPath: boolean;
  /** The share of the air's depth at which an automatic turn starts. */
  autoTurnPercent: number;
  /** The factor an automatic turn's start speed comes from, as its cube over 64. */
  autoTurnSpeedFactor: number;
  turnStartAltitude: number;
  turnStartVelocity: number;
  turnEndAltitude: number;
  turnEndAngle: number;
  turnShapeExponent: number;
  correctiveSteering: boolean;
  correctiveSteeringGain: number;
  /** True to limit angle of attack by dynamic pressure times angle (the Q-alpha limiter). */
  limitQaEnabled: boolean;
  limitQa: number;
  /** True to limit angle of attack to `maxAoA`, with a fade-out under `aoaLimitFadeoutPressure`, when `limitQaEnabled` is false. */
  limitAoA: boolean;
  maxAoA: number;
  aoaLimitFadeoutPressure: number;
  skipCircularization: boolean;
  autostage: boolean;
  autostagePreDelay: number;
  autostagePostDelay: number;
  autostageLimit: number;
}

/** The settings MechJeb starts a new craft with. */
export const DEFAULT_PROFILE: AscentProfile = {
  version: "",
  guidance: "classic",
  autoPath: true,
  autoTurnPercent: 0.05,
  autoTurnSpeedFactor: 18.5,
  turnStartAltitude: 500,
  turnStartVelocity: 50,
  turnEndAltitude: 60_000,
  turnEndAngle: 0,
  turnShapeExponent: 0.4,
  correctiveSteering: false,
  correctiveSteeringGain: 3,
  limitQaEnabled: true,
  limitQa: 2000,
  limitAoA: true,
  maxAoA: 5,
  aoaLimitFadeoutPressure: 2500,
  skipCircularization: false,
  autostage: true,
  autostagePreDelay: 0,
  autostagePostDelay: 0.5,
  autostageLimit: 0,
};

/** The MechJeb release line the Uplink is built against: the major and minor of `mod.builtAgainst` in `uplink.json`. */
const MODELLED = /^2\.15\./;

/**
 * What a pilot's runs begin with: the craft's ascent settings, or the reason
 * the pilot cannot fly by them.
 */
export type PilotSettings =
  | { kind: "profile"; profile: AscentProfile }
  | { kind: "unmodelled"; reason: string };

/**
 * The settings a run begins with, from the profile the editor Topic carried.
 * A profile saved by a MechJeb version the pilot is not written against, or
 * for a guidance other than Classic, is returned as the reason it is not flown.
 */
export function settingsFrom(profile: AscentProfile): PilotSettings {
  if (!MODELLED.test(profile.version))
    return {
      kind: "unmodelled",
      reason: `MechJeb ${profile.version || "of an unknown version"} settings are not modelled`,
    };
  if (profile.guidance !== "classic")
    return {
      kind: "unmodelled",
      reason: `MechJeb's ${profile.guidance} ascent guidance is not modelled`,
    };
  return { kind: "profile", profile };
}
