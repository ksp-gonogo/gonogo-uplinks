import { registerPilot } from "@ksp-gonogo/sitrep-sdk";
import { parseLoadout } from "../dataSource/kosLoadout.js";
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

/** What the kOS pilot's runs begin with: the name tags of the craft's CPUs in the VAB or SPH, or null while they are not known. */
export function kosPilotSettings(scene: { scene?: string | null } | undefined, loadout: unknown): KosPilotSettings {
  if (scene?.scene !== "Editor" || loadout === undefined) return { tags: null };
  return { tags: parseLoadout(loadout).flatMap((c) => (c.tag ? [c.tag] : [])) };
}

registerPilot({
  id: "kos",
  steps: [BOOT_FILE_STEP, BOOT_FILES_STEP, SCRIPT_STEP, WAIT_SCRIPT_STEP],
  module: { export: "kosPilot" },
  deps: ["spaceCenter.scene", "kos.loadout"],
  settings: (topics) => kosPilotSettings(topics["spaceCenter.scene"], topics["kos.loadout"]),
  relay,
});
