import type { PlanStepKind, PlanStepValue } from "@ksp-gonogo/sitrep-sdk";
import { KOS } from "../uplink.js";
import { BOOT_FILE_STEP, BOOT_FILES_STEP, SCRIPT_STEP } from "./pilot/kosRun.js";

const files = (inputs: Readonly<Record<string, PlanStepValue>>) => String(inputs.files ?? "");

/** The pinned step for a craft whose one CPU with a boot file runs it from the pad. */
export const BOOT_FILE_KIND: PlanStepKind = {
  id: BOOT_FILE_STEP,
  name: "Boot file",
  group: "kOS",
  pinned: true,
  inputs: { files: { label: "Files", default: "" } },
  target: files,
};

/** The pinned step for a craft with several CPUs that each run a boot file from the pad, together. */
export const BOOT_FILES_KIND: PlanStepKind = {
  ...BOOT_FILE_KIND,
  id: BOOT_FILES_STEP,
  name: "Boot files",
};

/**
 * A file run on one of the craft's CPUs when the predicted flight reaches
 * this step, as the player would type it in that CPU's terminal. In the live
 * flight it runs nothing: running it is the player's own step.
 */
export const SCRIPT_KIND: PlanStepKind = {
  id: SCRIPT_STEP,
  name: "kOS script",
  group: "kOS",
  inputs: {
    cpu: { label: "CPU", default: "" },
    file: { label: "File", default: "" },
    args: { label: "Parameters", default: "" },
  },
  target: (inputs) => {
    const args = String(inputs.args ?? "").trim();
    return `${inputs.cpu} · ${inputs.file}${args ? ` (${args})` : ""}`;
  },
};

KOS.registerContribution({
  id: "kos-plan-steps",
  contributes: "flight-plan.steps",
  compute: () => [BOOT_FILE_KIND, BOOT_FILES_KIND, SCRIPT_KIND],
});
