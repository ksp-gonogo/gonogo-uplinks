import type {
  PlanFigureEntry,
  PlanFigureSeries,
  StepFigureEntry,
} from "@ksp-gonogo/sitrep-sdk";
import { KERBALISM } from "../uplink.js";

/*
 * A figure slot's entries are worked out once, before any profile is read, so
 * these name the supplies of Kerbalism's own default profile. A craft that
 * holds none of one draws no line for it.
 */
const SUPPLIES = ["Food", "Water", "Oxygen"] as const;

/** What is left of a supply as a share of what the craft holds. */
const left = (resource: string): PlanFigureSeries => {
  const current = {
    topic: "vessel.resources",
    field: `resources.${resource}.current`,
  };
  return {
    id: resource.toLowerCase(),
    label: resource,
    source: current,
    derive: {
      op: "ratio",
      inputs: [
        current,
        { topic: "vessel.resources", field: `resources.${resource}.max` },
      ],
      scale: 100,
    },
  };
};

const FIGURE = {
  subject: "supplies",
  series: SUPPLIES.map(left),
  unit: "%",
  source: "Kerbalism",
} as const;

KERBALISM.registerContribution({
  id: "kerbalism-plan-figures",
  contributes: "flight-plan.plan-figures",
  requires: "kerbalism",
  compute: (): PlanFigureEntry[] => [{ category: "Resources", ...FIGURE }],
});

KERBALISM.registerContribution({
  id: "kerbalism-step-figures",
  contributes: "flight-plan.step-figures",
  requires: "kerbalism",
  compute: (): StepFigureEntry[] => [{ step: "*", ...FIGURE }],
});
