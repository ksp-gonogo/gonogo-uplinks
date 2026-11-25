import {
  hydrate,
  isValue,
  type PlanStepKind,
  type PlanStepValue,
  type PredictionModelDefinition,
  registerPredictionModel,
  registerWaitEnd,
  type StepMeterEntry,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import { speakFullDuration, writeQuantity } from "@ksp-gonogo/ui-kit";
import "../topics.js";
import { SCANSAT } from "../uplink.js";
import { coverageRead, relay } from "./coverageRead.js";

import {
  rememberedScanners,
  rememberScanners,
  craftOfScene,
  rememberCraft,
} from "./scanners.js";
import { SCAN_STEP_KINDS, SCAN_STEP_TYPES, scanTypeOfKind } from "./scanTypes.js";

const DEPS = [
  "spaceCenter.scene",
  "scansat.editor.scanners",
  "scansat.vessel.scanners",
] as const;

/** The most SCANsat's own readout shows before every cell is covered, in %. */
const READOUT_CAP = 99.9;

/** A target as typed: whole when it is whole, else to the tenth the game's readout is read to. */
const targetPercent = (n: number): string =>
  writeQuantity(value("%", n), { decimals: Number.isInteger(n) ? 0 : 1 });

/** What a scan step with no coverage asked for waits for. */
const ANY_NEW_COVERAGE = "any new coverage";

const body = (inputs: Readonly<Record<string, PlanStepValue>>) =>
  typeof inputs.body === "string" ? inputs.body : "";
const coverage = (inputs: Readonly<Record<string, PlanStepValue>>) => {
  const v = inputs.coverage;
  return isValue(v) ? hydrate(v).in("%").valueOf() : Number(v);
};

/** One scan step kind per scan type, each holding the craft on its orbit until the body's coverage of the type reaches the target. */
export const SCAN_KINDS: readonly PlanStepKind[] = SCAN_STEP_TYPES.map((type) => ({
  id: type.kind,
  name: type.name,
  group: "SCANsat",
  inputs: {
    body: { label: "Body", default: "Kerbin" },
    coverage: { label: "Coverage", default: value("%", 50) },
  },
  covers: ["wait"],
  target: (inputs) =>
    `${body(inputs)} · ${
      coverage(inputs) > 0 ? targetPercent(coverage(inputs)) : ANY_NEW_COVERAGE
    }`,
}));

SCANSAT.registerContribution({
  id: "scansat-plan-steps",
  contributes: "flight-plan.steps",
  requires: "scansat",
  compute: () => SCAN_KINDS,
});

registerWaitEnd({
  id: "scansat.scan",
  requires: "scansat",
  steps: SCAN_STEP_KINDS,
  module: { export: "scanWaitEnd" },
  deps: DEPS,
  settings: (topics) => {
    const craft = craftOfScene(topics);
    rememberCraft(craft);
    if (!craft) return null;
    rememberScanners(craft.scanners);
    return {
      daylightCheck: craft.daylightCheck,
      homeRadius: craft.homeRadius,
      scanners: craft.scanners.map((s) => ({
        types: s.types,
        fov: s.fov,
        minAlt: s.minAlt,
        maxAlt: s.maxAlt,
        bestAlt: s.bestAlt,
        requireLight: s.requireLight,
      })),
    };
  },
  relay,
});

/**
 * The charge each SCANsat scanner on the craft draws while a scan step for one
 * of its types runs, and the condition under which the scanners stop: the
 * charge gone and the craft making under 90 % of what it draws, which is the
 * share SCANsat itself stops a scanner at. The end rule reads the stop as the
 * craft's `"no-scan"` effect.
 */
export const scannerPower: PredictionModelDefinition<typeof DEPS> = {
  id: "scansat.scanners",
  requires: "scansat",
  deps: DEPS,
  build: (topics) => {
    const craft = craftOfScene(topics);
    rememberCraft(craft);
    const scanners = craft?.scanners;
    if (!scanners) return null;
    const drawing = scanners.filter((s) => s.rate !== undefined && s.rate > 0);
    const undeclared = scanners.some((s) => s.rate === undefined);
    if (drawing.length === 0 && !undeclared) return null;
    return {
      id: "scansat.scanners",
      resources: drawing.flatMap((s) =>
        SCAN_STEP_TYPES.filter((t) => (s.types & t.bit) !== 0).map((t) => ({
          partId: s.partId,
          resource: "ElectricCharge",
          perSecond: -(s.rate as number),
          when: { kind: "plan-step" as const, stepKind: t.kind },
        })),
      ),
      conditions: [
        {
          id: "scansat-scanners",
          resource: "ElectricCharge",
          atOrBelow: 0,
          supplyBelow: 0.9,
          effects: ["no-scan"],
        },
      ],
      ...(undeclared
        ? {
            gaps: [
              {
                id: "scansat-no-draw",
                label: "A SCANsat scanner declares no charge draw, so it is not charged",
              },
            ],
          }
        : {}),
    };
  },
};

registerPredictionModel(scannerPower);

/** The step's stretch of the prediction as a duration the operator reads. */
const durationOf = (stretch: { from: number; to: number }): string =>
  writeQuantity(value("s", Math.max(0, stretch.to - stretch.from)));

/** The same duration spelled whole, or nothing when the written form already says it all. */
const wholeDuration = (stretch: { from: number; to: number }): string | undefined =>
  speakFullDuration(value("s", Math.max(0, stretch.to - stretch.from)));

const percent = (n: number): string => writeQuantity(value("%", n));


/** The figures under a scan step's card. */
export const scanMeters: StepMeterEntry[] = [
  {
    step: SCAN_STEP_KINDS,
    label: "Coverage now",
    value: "",
    source: "SCANsat",
    valueForStep: (step) => {
      const type = scanTypeOfKind(step.kind);
      const read = type ? coverageRead(body(step.inputs), type.bit) : undefined;
      return read === undefined ? undefined : percent(read);
    },
  },
  {
    step: SCAN_STEP_KINDS,
    label: "Coverage at the end",
    value: "",
    source: "SCANsat",
    valueForStep: (step) => {
      const target = coverage(step.inputs);
      return Number.isFinite(target) && target > 0
        ? targetPercent(Math.min(target, READOUT_CAP))
        : undefined;
    },
  },
  {
    step: SCAN_STEP_KINDS,
    label: "Waits for",
    value: "",
    source: "SCANsat",
    valueForStep: (step) =>
      coverage(step.inputs) > 0 ? undefined : "Any new coverage",
  },
  {
    step: SCAN_STEP_KINDS,
    label: "Time to target",
    value: "",
    source: "SCANsat",
    valueForStep: (step, stretch) =>
      coverage(step.inputs) > 0 ? durationOf(stretch) : undefined,
    hintForStep: (step, stretch) =>
      coverage(step.inputs) > 0 ? wholeDuration(stretch) : undefined,
  },
  {
    step: SCAN_STEP_KINDS,
    label: "Time to new coverage",
    value: "",
    source: "SCANsat",
    valueForStep: (step, stretch) =>
      coverage(step.inputs) > 0 ? undefined : durationOf(stretch),
    hintForStep: (step, stretch) =>
      coverage(step.inputs) > 0 ? undefined : wholeDuration(stretch),
  },
  {
    step: SCAN_STEP_KINDS,
    label: "Scanners on",
    value: "",
    source: "SCANsat",
    valueForStep: (step) => {
      const type = scanTypeOfKind(step.kind);
      if (!type) return undefined;
      const taking = rememberedScanners().filter((s) => (s.types & type.bit) !== 0);
      const rated = taking.filter((s) => s.rate !== undefined);
      const draw = rated.reduce((sum, s) => sum + (s.rate as number), 0);
      return `${taking.length}, ${writeQuantity(value("units/s", draw), { format: "EC/s" })}`;
    },
  },
];

SCANSAT.registerContribution({
  id: "scansat-plan-step-meters",
  contributes: "flight-plan.step-meters",
  compute: () => scanMeters,
});
