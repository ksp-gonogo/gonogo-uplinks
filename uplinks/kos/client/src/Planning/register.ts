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

/**
 * A key for everything the kOS pilot's relay answers from, or null when that cannot be summed up.
 * The simulation runs the scripts the craft's CPUs carry and whatever a script or boot file runs in
 * turn, which may be any file the Archive holds, so the key takes the content hash of every file
 * the Archive lists along with each CPU as the loadout describes it. A CPU file the Archive does
 * not list or cannot hash, an Archive not yet heard and a craft not in the VAB or SPH give null.
 */
export function kosRelayKey(
  scene: { scene?: string | null } | undefined,
  loadout: unknown,
  archive: readonly KosArchiveEntry[] | undefined,
): string | null {
  if (scene?.scene !== "Editor" || loadout === undefined || archive === undefined) return null;
  const cpus = parseLoadout(loadout);
  const hashes = new Map(archive.map((e) => [e.path, e.hash ?? null]));
  if (cpus.flatMap(filesOf).some((path) => hashes.get(path) == null)) return null;
  const files = archive
    .filter((e) => !e.isDir)
    .map((e) => [e.path, e.hash ?? null] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify({
    cpus: cpus.map((c) => [c.partId, c.part, c.tag, c.bootFile, c.capacity, c.files]),
    files,
  });
}

registerPilot({
  id: "kos",
  steps: [BOOT_FILE_STEP, BOOT_FILES_STEP, SCRIPT_STEP, WAIT_SCRIPT_STEP],
  module: { export: "kosPilot" },
  deps: ["spaceCenter.scene", "kos.loadout", "kos.archive.files"],
  settings: (topics) => kosPilotSettings(topics["spaceCenter.scene"], topics["kos.loadout"], topics["kos.archive.files"]),
  relay,
  relayKey: (topics) => kosRelayKey(topics["spaceCenter.scene"], topics["kos.loadout"], topics["kos.archive.files"]),
});
