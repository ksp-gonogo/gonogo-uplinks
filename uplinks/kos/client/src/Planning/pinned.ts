import type { PinnedPlanStep } from "@ksp-gonogo/sitrep-sdk";
import type {
  KosCpuScripts,
  KosLoadoutCpu,
  KosProcessorInfo,
} from "../__generated__/contract.js";
import { KOS } from "../uplink.js";
import { BOOT_FILE_STEP, BOOT_FILES_STEP, NO_TAG } from "./pilot/kosRun.js";

/** What the craft in flight says of its CPUs, as far as it has arrived. */
interface Flight {
  processors?: readonly KosProcessorInfo[];
  scripts?: readonly KosCpuScripts[];
}

/** A file's name without its volume, folders or extension, as the same program is named from any drive. */
const programName = (path: string) =>
  path
    .replace(/^.*[/:]/, "")
    .replace(/\.ksm?$/i, "")
    .toLowerCase();

/** Whether a CPU still runs its boot file, `null` while that cannot be told. */
function stillRunning(cpu: KosLoadoutCpu, { processors, scripts }: Flight): boolean | null {
  if (!processors?.length || !scripts) return null;
  const aboard = processors.filter((p) => (p.tag ?? "") === (cpu.tag ?? ""));
  let unknown = false;
  for (const processor of aboard) {
    const row = scripts.find((r) => r.coreId === processor.coreId);
    if (!row?.activity) unknown = true;
    else if (row.activity === "idle") unknown ||= !processor.hasBooted;
    else if (!row.script) unknown = true;
    else if (programName(row.script) === programName(cpu.bootFile ?? "")) return true;
  }
  return unknown ? null : false;
}

/** Whether any of the boot files still runs, `null` while none is known to and one cannot be told. */
function anyRunning(cpus: readonly KosLoadoutCpu[], flight: Flight): boolean | null {
  const each = cpus.map((c) => stillRunning(c, flight));
  if (each.includes(true)) return true;
  return each.includes(null) ? null : false;
}

/** Whether a CPU's boot file stopped on an error the last time it ran, and is not running again. */
function bootFailed(cpu: KosLoadoutCpu, { processors, scripts }: Flight): boolean {
  const boot = programName(cpu.bootFile ?? "");
  return (processors ?? [])
    .filter((p) => (p.tag ?? "") === (cpu.tag ?? ""))
    .some((processor) => {
      const row = scripts?.find((r) => r.coreId === processor.coreId);
      if (!row || (row.script && programName(row.script) === boot)) return false;
      /* kOS can stop a program before naming it, and then only the file of the error says which it was. */
      const last = row.recent.find((end) => programName(end.script ?? end.errorFile ?? "") === boot);
      return last?.how === "error";
    });
}

/**
 * The pinned step for the boot files on the craft in the editor, or none when
 * no CPU has one. In flight it says whether any of them still runs, and whether
 * any stopped on an error.
 */
export function bootStep(
  cpus: readonly KosLoadoutCpu[],
  flight: Flight = {},
): (PinnedPlanStep & { running?: boolean | null; failed?: boolean })[] {
  const booting = cpus.filter((c) => c.bootFile);
  if (booting.length === 0) return [];
  return [
    {
      id: "kos.boot",
      /* A craft still being built has nothing to run yet. */
      ...(booting.some((c) => c.inFlight) 
        ? { running: anyRunning(booting, flight), failed: booting.some((c) => bootFailed(c, flight)) }
        : {}),
      kind: booting.length === 1 ? BOOT_FILE_STEP : BOOT_FILES_STEP,
      inputs: {
        files: booting.map((c) => `${c.tag || NO_TAG} · ${c.bootFile}`).join(", "),
        /* The same list for the pilot, which cannot tell the names in `files` apart. A step input holds no array. */
        boots: JSON.stringify(booting.map((c) => [c.tag ?? "", c.bootFile])),
      },
      reason:
        booting.length === 1
          ? "Remove the boot file in kOS CPUs to remove this step"
          : "Remove the boot files in kOS CPUs to remove this step",
    },
  ];
}

const known = <T>(reading: { state: string; value?: T } | undefined): T | undefined =>
  reading?.state === "observed" || reading?.state === "held" ? reading.value : undefined;

KOS.registerContribution({
  id: "kos-boot-step",
  contributes: "flight-plan.pinned-steps",
  deps: ["kos.loadout", "kos.processors", "kos.scripts"],
  compute: ({ "kos.loadout": loadout, "kos.processors": processors, "kos.scripts": scripts }) => {
    const cpus = known(loadout);
    return cpus ? bootStep(cpus, { processors: known(processors), scripts: known(scripts) }) : null;
  },
});
