import { registerPilot } from "@ksp-gonogo/sitrep-sdk";
import type { MechJebEditorAscent } from "./__generated__/contract.js";
import { ASCENT_STEP } from "./pilot/ascentRun.js";
import { type AscentProfile, settingsFrom } from "./pilot/profile.js";

/** A figure the stream gives as a quantity or as a bare number. */
const figure = (v: unknown): number => (typeof v === "number" ? v : Number(v));

/** The pilot's profile from the settings the mod read for the craft in the editor. */
export function profileOf(payload: MechJebEditorAscent): AscentProfile {
  return {
    version: payload.mechJebVersion ?? "",
    guidance: payload.guidance ?? "",
    autoPath: payload.autoPath,
    autoTurnPercent: figure(payload.autoTurnPercent),
    autoTurnSpeedFactor: figure(payload.autoTurnSpeedFactor),
    turnStartAltitude: figure(payload.turnStartAltitude),
    turnStartVelocity: figure(payload.turnStartVelocity),
    turnEndAltitude: figure(payload.turnEndAltitude),
    turnEndAngle: figure(payload.turnEndAngle),
    turnShapeExponent: figure(payload.turnShapeExponent),
    correctiveSteering: payload.correctiveSteering,
    correctiveSteeringGain: figure(payload.correctiveSteeringGain),
    limitQaEnabled: payload.limitQaEnabled,
    limitQa: figure(payload.limitQa),
    limitAoA: payload.limitAoA,
    maxAoA: figure(payload.maxAoA),
    aoaLimitFadeoutPressure: figure(payload.aoaLimitFadeoutPressure) * 1000,
    skipCircularization: payload.skipCircularization,
    autostage: payload.autostage,
    autostagePreDelay: figure(payload.autostagePreDelay),
    autostagePostDelay: figure(payload.autostagePostDelay),
    autostageLimit: figure(payload.autostageLimit),
  };
}

registerPilot({
  id: "mechjeb.ascent",
  steps: [ASCENT_STEP],
  module: { export: "mechjebAscentPilot" },
  deps: ["mechjeb.editorAscent"],
  settings: ({ "mechjeb.editorAscent": payload }) =>
    payload ? settingsFrom(profileOf(payload)) : null,
});
