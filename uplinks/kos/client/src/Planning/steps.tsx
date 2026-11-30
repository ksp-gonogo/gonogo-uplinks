import { getActiveTelemetryClient, type PlanStepInput, type PlanStepKind, type PlanStepValue } from "@ksp-gonogo/sitrep-sdk";
import { filesOf } from "../dataSource/kosLoadout.js";
import { KOS } from "../uplink.js";
import { CopyAtLaunch, copyQuestion } from "./copyAtLaunch.js";
import { archiveFileSource, carriesAtLaunch, cpuMissing, cpuTagSource, loadoutCpu } from "./optionSources.js";
import { BOOT_FILE_STEP, BOOT_FILES_STEP, noCpuText, SCRIPT_STEP, WAIT_SCRIPT_STEP } from "./pilot/kosRun.js";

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

/** What a kOS script step's card adds after its file when the chosen CPU does not take that file onto its drive at launch. */
export const NOT_CARRIED = "not copied to CPU";

/** The fault the step's editor shows beside the file for the same case. */
export const NOT_CARRIED_FAULT = "Not copied to CPU";

/** What a kOS script step's card adds after its file when the craft in the editor has no CPU with the chosen name tag. */
export const NO_CPU = "no CPU with this name tag";

/*
 * The file is picked from the whole Archive, so a pick the chosen CPU does not
 * carry asks whether to add it to that CPU's launch files. Declining keeps the
 * pick, and the fault beside the file says the CPU will not carry it.
 */
const FILE_INPUT: PlanStepInput = {
  label: "File",
  default: "",
  optionsSource: archiveFileSource(),
  onPick: (file, inputs, actions) => {
    const cpu = loadoutCpu(String(inputs.cpu ?? ""));
    const client = getActiveTelemetryClient();
    if (!cpu?.tag || !client || filesOf(cpu).includes(file)) return;
    actions.openDialog((close) => <CopyAtLaunch client={client} cpu={cpu} file={file} onDone={close} />, {
      title: copyQuestion(file, cpu.tag),
    });
  },
  faultFor: (inputs) =>
    carriesAtLaunch(String(inputs.cpu ?? ""), String(inputs.file ?? "")) === false ? NOT_CARRIED_FAULT : undefined,
};

const CPU_INPUT: PlanStepInput = {
  label: "CPU",
  default: "",
  optionsSource: cpuTagSource(),
  faultFor: (inputs) => (cpuMissing(String(inputs.cpu ?? "")) ? noCpuText(String(inputs.cpu)) : undefined),
};

/**
 * A file run on one of the craft's CPUs when the predicted flight reaches
 * this step, as the player would type it in that CPU's terminal. In the live
 * flight it runs nothing: running it is the player's own step. The CPU is
 * picked from the craft's CPU name tags and the file from the whole Archive,
 * and the step's editor and card say when the CPU will not carry the file, or
 * when the craft has no CPU of that name.
 */
export const SCRIPT_KIND: PlanStepKind = {
  id: SCRIPT_STEP,
  name: "kOS script",
  group: "kOS",
  inputs: {
    cpu: CPU_INPUT,
    file: FILE_INPUT,
    args: { label: "Parameters", default: "", optional: true },
  },
  target: (inputs) => {
    const args = String(inputs.args ?? "").trim();
    const cpu = String(inputs.cpu ?? "");
    const target = `${inputs.cpu} · ${inputs.file}${args ? ` (${args})` : ""}`;
    if (cpuMissing(cpu)) return `${target} · ${NO_CPU}`;
    return carriesAtLaunch(cpu, String(inputs.file ?? "")) === false ? `${target} · ${NOT_CARRIED}` : target;
  },
};

/**
 * Holds the plan until the script a boot or kOS script step started on a CPU
 * has ended. The plan stalls on it once that script can no longer end, such
 * as one waiting for something no step before this one gives.
 */
export const WAIT_SCRIPT_KIND: PlanStepKind = {
  id: WAIT_SCRIPT_STEP,
  name: "Wait for script",
  group: "kOS",
  inputs: {
    cpu: CPU_INPUT,
    file: { label: "File", default: "", optionsSource: archiveFileSource() },
  },
  target: (inputs) => {
    const cpu = String(inputs.cpu ?? "");
    const target = `${inputs.cpu} · ${inputs.file}`;
    return cpuMissing(cpu) ? `${target} · ${NO_CPU}` : target;
  },
};

KOS.registerContribution({
  id: "kos-plan-steps",
  contributes: "flight-plan.steps",
  compute: () => [BOOT_FILE_KIND, BOOT_FILES_KIND, SCRIPT_KIND, WAIT_SCRIPT_KIND],
});
