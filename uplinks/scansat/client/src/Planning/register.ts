import {
  hydrate,
  isValue,
  type PlanDevice,
  type PlanStepKind,
  type PlanStepValue,
  type PredictionModelDefinition,
  type PredictionSwitch,
  registerFlightSource,
  registerPredictionModel,
  registerWaitEnd,
  type StepMeterEntry,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import { NULL_DISPLAY, speakFullDuration, writeQuantity } from "@ksp-gonogo/ui-kit";
import "../topics.js";
import { SCANSAT } from "../uplink.js";
import { coverageRead, relay } from "./coverageRead.js";
import { deviceOnSpans } from "./scanSpans.js";
import {
  BILLING_TOPICS,
  billedDraws,
  rememberBilled,
  rememberedBilled,
} from "./billedDraw.js";

import {
  type HeldScanner,
  rememberedScanners,
  rememberScanners,
  craftOfScene,
  rememberCraft,
} from "./scanners.js";
import { COVERAGE_TYPES, SCAN_STEP_KINDS, SCAN_STEP_TYPES, scanTypeOfKind } from "./scanTypes.js";
import { COVERED, coveredBits } from "./coverageSource.js";

const DEPS = [
  "spaceCenter.scene",
  "scansat.editor.scanners",
  "scansat.vessel.scanners",
] as const;

/* The billing Topics are another Uplink's, which this one's types do not name. */
const POWER_DEPS = [...DEPS, ...(BILLING_TOPICS as unknown as typeof DEPS)] as const;

const SOURCE_DEPS = [...DEPS, "trackingStation.bodies"] as const;

/** The scanner rows a run in the worker begins with, each with the id of its switch. */
const scannerRows = (scanners: readonly HeldScanner[]) => {
  const ids = scannerDevices(scanners);
  return scanners.map((s, i) => ({
    device: ids[i] as string,
    types: s.types,
    fov: s.fov,
    minAlt: s.minAlt,
    maxAlt: s.maxAlt,
    bestAlt: s.bestAlt,
    requireLight: s.requireLight,
  }));
};

/**
 * The coverage the craft's scanners gain through the whole flight, whatever
 * step the plan is in, made into a store for each scan type. It starts from
 * the coverage the save holds, read over the same relay a scan step uses.
 */
registerFlightSource({
  id: "scansat.coverage",
  owner: SCANSAT,
  requires: "scansat",
  module: { export: "scanCoverageSource" },
  deps: SOURCE_DEPS,
  settings: (topics) => {
    const craft = craftOfScene(topics);
    if (!craft || craft.scanners.length === 0) return null;
    const bodies: Record<string, { radius: number; soiRadius: number }> = {};
    for (const b of topics["trackingStation.bodies"]?.bodies ?? []) {
      const radius = Number(b.radius);
      const reach = b.sphereOfInfluence == null ? Number.NaN : Number(b.sphereOfInfluence);
      /* A body with no sphere of influence of its own, such as the star, has no edge to scan up to. */
      if (!b.name || !(radius > 0)) continue;
      bodies[b.name] = {
        radius,
        soiRadius: Number.isFinite(reach) ? reach - radius : Number.POSITIVE_INFINITY,
      };
    }
    return {
      daylightCheck: craft.daylightCheck,
      homeRadius: craft.homeRadius,
      scanners: scannerRows(craft.scanners),
      bodies,
    };
  },
  relay,
});

/**
 * The part actions and events of one scanner, each by the exact label the game
 * gives it for this scanner, as the mod reads them off the module. The toggle
 * action flips the scanner whatever an action group says, so it does not follow
 * its group. A label the mod did not give is not declared, so an action bound to
 * the part that is not one of these leaves the scanner not known.
 */
function actionsOf(
  labels: HeldScanner["labels"],
): NonNullable<PredictionSwitch["actions"]> {
  const out: { label: string; sets: "on" | "off" | "toggle" }[] = [];
  const add = (label: string | undefined, sets: "on" | "off" | "toggle") => {
    if (label !== undefined && !out.some((a) => a.label === label && a.sets === sets))
      out.push({ label, sets });
  };
  add(labels?.startAction, "on");
  add(labels?.stopAction, "off");
  add(labels?.toggleAction, "toggle");
  add(labels?.startEvent, "on");
  add(labels?.stopEvent, "off");
  return out;
}

import { scannerDevice, scannerDevices } from "./deviceId.js";

export { scannerDevice };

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
  /* "Any new coverage" ends on a rise from wherever the scan started, which no fixed reading can say. */
  aboardEnd: (inputs) =>
    body(inputs) !== "" && coverage(inputs) > 0
      ? {
          topic: `scansat.coverage.${body(inputs)}.${type.bit}`,
          field: "",
          op: ">=" as const,
          value: coverage(inputs),
        }
      : undefined,
}));

SCANSAT.registerContribution({
  id: "scansat-plan-steps",
  contributes: "flight-plan.steps",
  requires: "scansat",
  compute: () => SCAN_KINDS,
});

registerWaitEnd({
  id: "scansat.scan",
  owner: SCANSAT,
  requires: "scansat",
  steps: SCAN_STEP_KINDS,
  module: { export: "scanWaitEnd" },
  deps: DEPS,
  settings: (topics) => {
    const craft = craftOfScene(topics);
    rememberCraft(craft);
    if (!craft) return null;
    rememberScanners(craft.scanners);
    const ids = scannerDevices(craft.scanners);
    return {
      daylightCheck: craft.daylightCheck,
      homeRadius: craft.homeRadius,
      scanners: craft.scanners.map((s, i) => ({
        device: ids[i] as string,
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
 *
 * A scanner whose draw the part does not state is left to a mod that states it
 * and charges it itself; where none does, the charge is not known while the
 * scanner is on.
 */
export const scannerPower: PredictionModelDefinition<typeof POWER_DEPS> = {
  id: "scansat.scanners",
  owner: SCANSAT,
  requires: "scansat",
  deps: POWER_DEPS,
  build: (topics) => {
    const billed = billedDraws(topics);
    rememberBilled(billed);
    const craft = craftOfScene(topics);
    rememberCraft(craft);
    const scanners = craft?.scanners;
    if (!scanners) return null;
    if (scanners.length === 0) return null;
    const seen = new Map<string, number>();
    const devices = scanners.map((s) => {
      const n = seen.get(s.partId) ?? 0;
      seen.set(s.partId, n + 1);
      return {
        scanner: s,
        id: scannerDevice(s.partId, n),
        sw: {
          id: scannerDevice(s.partId, n),
          partId: s.partId,
          label: s.partTitle,
          ...(s.scanning === undefined ? {} : { initially: s.scanning }),
          actions: actionsOf(s.labels),
        },
      };
    });
    return {
      id: "scansat.scanners",
      switches: devices.map((d) => d.sw),
      resources: devices.flatMap((d) =>
        d.scanner.rate !== undefined && d.scanner.rate > 0
          ? [
              {
                partId: d.scanner.partId,
                resource: "ElectricCharge",
                perSecond: -d.scanner.rate,
                switch: d.id,
              },
            ]
          : [],
      ),
      /* A scanner whose draw nothing states leaves the charge not known while it is on, so no total leaves it out. */
      processes: devices
        .filter((d) => d.scanner.rate === undefined && !billed.has(d.id))
        .map((d) => ({
          partId: d.scanner.partId,
          inputs: { ElectricCharge: 0 },
          outputs: {},
          switch: d.id,
          notKnownWhile: [],
        })),
      /* What each scan type gains along the flight, in percent of the body, made by the coverage source. */
      stores: coveredBits(scanners).map((bit) => ({
        resource: COVERED(bit),
        capacity: 100,
        label: `${titled(COVERAGE_TYPES.find((t) => t.bit === bit)?.noun ?? "")} coverage gained`,
      })),
      conditions: [
        {
          id: "scansat-scanners",
          resource: "ElectricCharge",
          atOrBelow: 0,
          supplyBelow: 0.9,
          effects: ["no-scan"],
        },
      ],
    };
  },
};

registerPredictionModel(scannerPower);

const titled = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** The step's stretch of the prediction as a duration the operator reads. */
const durationOf = (stretch: { from: number; to: number }): string =>
  writeQuantity(value("s", Math.max(0, stretch.to - stretch.from)));

/** The same duration spelled whole, or nothing when the written form already says it all. */
const wholeDuration = (stretch: { from: number; to: number }): string | undefined =>
  speakFullDuration(value("s", Math.max(0, stretch.to - stretch.from)));

const percent = (n: number): string => writeQuantity(value("%", n));

const chargeRate = (n: number): string =>
  writeQuantity(value("units/s", n), { format: "EC/s" });

/* The kit writes an unknown quantity as its bare mark, and a draw keeps its unit beside the mark so it is read as a draw. */
const unknownDraw = (): string => chargeRate(0).replace(/^\S+/, NULL_DISPLAY);


/** A step's stretch of the prediction, with the craft's devices as the run it reads has them. */
interface DeviceStretch {
  from: number;
  to: number;
  devices?: readonly PlanDevice[];
}

/** Whether the run has the device on at any time inside the stretch. One that is off, not known or not stated is not. */
const onDuring = (devices: readonly PlanDevice[], id: string, stretch: DeviceStretch): boolean =>
  deviceOnSpans(devices, id)?.some((s) => s.fromUt < stretch.to && s.toUt > stretch.from) ?? false;

/** The draw of each scanner switched on while a scan step of this kind is flown, `undefined` where nothing states one. Nothing for another kind of step, or where the run states no devices. */
function scannersOn(kind: string, stretch: DeviceStretch): (number | undefined)[] | undefined {
  const type = scanTypeOfKind(kind);
  const { devices } = stretch;
  if (!type || !devices) return undefined;
  const scanners = rememberedScanners();
  const ids = scannerDevices(scanners);
  const billed = rememberedBilled();
  return scanners.flatMap((s, i) => {
    const id = ids[i] as string;
    return (s.types & type.bit) !== 0 && onDuring(devices, id, stretch)
      ? [s.rate ?? billed.get(id)]
      : [];
  });
}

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
    valueForStep: (step, stretch) => {
      const taking = scannersOn(step.kind, stretch);
      if (!taking) return undefined;
      /* A scanner whose draw nothing states makes the total not known: it is never counted as nothing. */
      if (taking.some((rate) => rate === undefined)) return `${taking.length}, ${unknownDraw()}`;
      const draw = taking.reduce<number>((sum, rate) => sum + (rate as number), 0);
      return `${taking.length}, ${chargeRate(draw)}`;
    },
    /* The mark alone says nothing to a screen reader, so the tip says it in words. */
    hintForStep: (step, stretch) =>
      scannersOn(step.kind, stretch)?.some((rate) => rate === undefined) ? "Draw not known" : undefined,
  },
];

SCANSAT.registerContribution({
  id: "scansat-plan-step-meters",
  contributes: "flight-plan.step-meters",
  compute: () => scanMeters,
});
