import { registerPilot } from "@ksp-gonogo/sitrep-sdk";
import type { KosArchiveEntry } from "../__generated__/contract.js";
import { filesOf, parseLoadout } from "../dataSource/kosLoadout.js";
import {
  BOOT_FILE_STEP,
  BOOT_FILES_STEP,
  type KosPilotSettings,
  SCRIPT_STEP,
  WAIT_SCRIPT_STEP,
} from "./pilot/kosRun.js";
import { relay } from "./relay.js";
import "./steps.js";
import "./pinned.js";
import "./loadoutHold.js";

/** What the kOS pilot's runs begin with: the name tags of the craft's CPUs in the VAB or SPH, or null while they are not known, and the content hash of each file the CPUs carry, so a saved script makes a new prediction. */
export function kosPilotSettings(
  scene: { scene?: string | null } | undefined,
  loadout: unknown,
  archive?: readonly KosArchiveEntry[],
): KosPilotSettings {
  if (scene?.scene !== "Editor" || loadout === undefined) return { tags: null, files: {} };
  const cpus = parseLoadout(loadout);
  const hashes = new Map((archive ?? []).map((e) => [e.path, e.hash ?? null]));
  /* The hash, not the revision, so a save that kept the bytes changes nothing. A file the Archive does not list reads as null. */
  const files = Object.fromEntries(cpus.flatMap(filesOf).map((path) => [path, hashes.get(path) ?? null]));
  return { tags: cpus.flatMap((c) => (c.tag ? [c.tag] : [])), files };
}

registerPilot({
  id: "kos",
  steps: [BOOT_FILE_STEP, BOOT_FILES_STEP, SCRIPT_STEP, WAIT_SCRIPT_STEP],
  module: { export: "kosPilot" },
  deps: ["spaceCenter.scene", "kos.loadout", "kos.archive.files"],
  settings: (topics) => kosPilotSettings(topics["spaceCenter.scene"], topics["kos.loadout"], topics["kos.archive.files"]),
  relay,
});
