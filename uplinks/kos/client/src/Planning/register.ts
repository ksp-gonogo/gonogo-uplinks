import { registerPilot } from "@ksp-gonogo/sitrep-sdk";
import { BOOT_FILE_STEP, BOOT_FILES_STEP, SCRIPT_STEP } from "./pilot/kosRun.js";
import { relay } from "./relay.js";
import "./steps.js";
import "./pinned.js";

registerPilot({
  id: "kos",
  steps: [BOOT_FILE_STEP, BOOT_FILES_STEP, SCRIPT_STEP],
  module: { export: "kosPilot" },
  deps: [],
  settings: () => ({}),
  relay,
});
