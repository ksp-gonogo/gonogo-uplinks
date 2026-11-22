import type {
  Pilot,
  PilotHandSlack,
  PilotPlanStep,
  PilotRun,
} from "@ksp-gonogo/sitrep-sdk";
import { AscentRun, ascentStepOf } from "./ascentRun.js";
import type { PilotSettings } from "./profile.js";

/** The default target orbit of an ascent step with no figure for it: 100 km, equatorial. */
const DEFAULT_ALTITUDE = 100_000;

/** A run that flies nothing: the plan has no ascent step, or begins from a craft already in flight. */
const IDLE: PilotRun = {
  reached: new Map(),
  covers: new Set(),
  events: [],
  finished: true,
  error: undefined,
  step: () => ({ throttle: 0 }),
};

/** A run that covers the ascent step and stops at once with the reason the step cannot be flown. */
function refused(stepId: string, reason: string): PilotRun {
  return {
    reached: new Map(),
    covers: new Set([stepId]),
    events: [],
    finished: false,
    error: reason,
    step: () => ({ throttle: 0 }),
  };
}

/*
 * The pilot is bundled alone and run in a worker, so it cannot carry the
 * SDK's unit algebra. A typed input arrives as its `{ magnitude, unit }`
 * shape and is converted here by the units an ascent step can be edited in.
 */
const IN_METRES: Readonly<Record<string, number>> = {
  m: 1,
  km: 1_000,
  Mm: 1_000_000,
};
const IN_DEGREES: Readonly<Record<string, number>> = {
  "°": 1,
  rad: 180 / Math.PI,
};

const figure = (
  step: PilotPlanStep,
  key: string,
  factors: Readonly<Record<string, number>>,
  fallback: number,
): number => {
  const v = step.inputs[key];
  if (typeof v !== "object") return fallback;
  const factor = factors[v.unit];
  return factor === undefined ? fallback : v.magnitude * factor;
};

/**
 * MechJeb's Classic ascent guidance as a pilot for predicted runs. It flies a
 * plan that begins with a `mechjeb.ascent` step, by the ascent settings the
 * craft's MechJeb holds, and hands the craft on once it is in orbit.
 */
export const mechjebAscentPilot: Pilot = {
  id: "mechjeb.ascent",
  begin(
    plan: readonly PilotPlanStep[],
    hand?: PilotHandSlack,
    flying?: boolean,
    settings?: unknown,
  ): PilotRun {
    const step = flying ? undefined : ascentStepOf(plan);
    if (!step) return IDLE;
    const given = settings as PilotSettings | undefined;
    if (!given) return refused(step.id, "MechJeb's settings for this craft were not read");
    if (given.kind === "unmodelled") return refused(step.id, given.reason);
    return new AscentRun(
      step.id,
      figure(step, "altitude", IN_METRES, DEFAULT_ALTITUDE),
      figure(step, "inclination", IN_DEGREES, 0),
      given.profile,
      hand,
    );
  },
};
