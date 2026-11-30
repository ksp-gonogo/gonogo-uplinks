import type { PinnedPlanStep } from "@ksp-gonogo/sitrep-sdk";
import type { KosLoadoutCpu } from "../__generated__/contract.js";
import { KOS } from "../uplink.js";
import { BOOT_FILE_STEP, BOOT_FILES_STEP, NO_TAG } from "./pilot/kosRun.js";

/** The pinned step for the boot files on the craft in the editor, or none when no CPU has one. */
export function bootStep(cpus: readonly KosLoadoutCpu[]): PinnedPlanStep[] {
  const booting = cpus.filter((c) => c.bootFile);
  if (booting.length === 0) return [];
  return [
    {
      id: "kos.boot",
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

KOS.registerContribution({
  id: "kos-boot-step",
  contributes: "flight-plan.pinned-steps",
  deps: ["kos.loadout"],
  compute: ({ "kos.loadout": loadout }) =>
    loadout?.state === "observed" || loadout?.state === "held" ? bootStep(loadout.value) : null,
});
