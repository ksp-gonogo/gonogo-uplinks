import { type PlanStepKind, value } from "@ksp-gonogo/sitrep-sdk";
import { MECHJEB } from "./uplink.js";
import { ASCENT_STEP } from "./pilot/ascentRun.js";

/**
 * The Flight Plan step for MechJeb's Classic ascent: the orbit to reach, as
 * MechJeb's own Desired Orbit Altitude and Desired Inclination, with the rest
 * of the ascent flown by the settings the craft's MechJeb holds.
 */
export const MECHJEB_ASCENT_KIND: PlanStepKind = {
  id: ASCENT_STEP,
  name: "MechJeb ascent",
  group: "MechJeb",
  inputs: {
    altitude: { label: "Orbit altitude", default: value("km", 100) },
    inclination: { label: "Inclination", default: value("°", 0) },
  },
  covers: ["launch", "reach-orbit"],
};

MECHJEB.registerContribution({
  id: "mechjeb-ascent-step",
  contributes: "flight-plan.steps",
  compute: () => [MECHJEB_ASCENT_KIND],
});
