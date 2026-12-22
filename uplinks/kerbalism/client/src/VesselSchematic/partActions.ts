import type {
  ContributionEntry,
  InstrumentEntry,
} from "@ksp-gonogo/sitrep-sdk";
import { lastValue } from "../lastValue.js";
import { readKerbalismScienceInstrumentExt } from "../science.js";
import { KERBALISM } from "../uplink.js";

type PartActionEntry = ContributionEntry<"vessel-schematic.part-actions">;

/**
 * The switches Kerbalism's experiments give a part's menu on the Vessel
 * Schematic, one per experiment, Running or Stopped. An experiment whose state
 * is unread keeps its switch, with neither side lit.
 * Kerbalism builds its own part-window buttons only while that window is open,
 * so the part's own list never carries them; these are read from the
 * experiment's state on `science.instruments` and sent through the science
 * commands.
 *
 * Exported so a test can call it against plain fixtures.
 */
export function computeKerbalismPartActions(
  instruments: readonly InstrumentEntry[] | null | undefined,
): PartActionEntry[] {
  const entries: PartActionEntry[] = [];
  for (const instrument of instruments ?? []) {
    const ext = readKerbalismScienceInstrumentExt(instrument);
    // A scanner is switched from its own widget, and a stock row has no Kerbalism namespace at all.
    if (ext?.kind !== "experiment") continue;
    if (!instrument.partId || !instrument.experimentId) continue;

    const args = {
      partId: instrument.partId,
      experimentId: instrument.experimentId,
    };
    entries.push({
      partId: instrument.partId,
      name: `${instrument.experimentId}.running`,
      label: instrument.title || instrument.experimentId,
      group: "Science",
      // A broken experiment cannot be switched.
      active: ext.runningState !== "Broken" && ext.expStatus !== "Broken",
      command: "science.experiment.start",
      args,
      switch: {
        state: instrument.running ?? null,
        off: { command: "science.experiment.stop", args },
        onWord: "Running",
        offWord: "Stopped",
      },
    });
  }
  return entries;
}

KERBALISM.registerContribution({
  id: "vessel-schematic-part-actions",
  contributes: "vessel-schematic.part-actions",
  deps: ["science.instruments"],
  requires: "kerbalism",
  compute: (topics) =>
    computeKerbalismPartActions(lastValue(topics["science.instruments"])),
});
