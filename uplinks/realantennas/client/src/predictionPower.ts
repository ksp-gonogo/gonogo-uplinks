import {
  type PredictionModelDefinition,
  type PredictionResourceRate,
  registerPredictionModel,
} from "@ksp-gonogo/sitrep-sdk";
import "./topics.js";

const MODEL_ID = "realantennas.idle";

/* A condition of the flags RealAntennas names, joined by a comma and a space. */
const conditionNames = (condition: string | null | undefined): string[] =>
  (condition ?? "").split(",").map((name) => name.trim());

/*
 * Whether the game draws an antenna's idle charge. Without Kerbalism, the
 * antenna's own module draws it unless the antenna is Disabled or
 * PermanentShutdown. With Kerbalism, its handler sets the draw from the sum over
 * every antenna of the craft, inactive ones included.
 */
const drawsIdle = (
  kerbalism: boolean,
  condition: string | null | undefined,
): boolean => {
  if (kerbalism) return true;
  const names = conditionNames(condition);
  return !names.includes("Disabled") && !names.includes("PermanentShutdown");
};

/* The part an antenna row is on, from "<part id>/<ordinal>". The fallback "index/<n>" names no part. */
const partOfAntennaId = (antennaId: string): string | null => {
  const part = antennaId.split("/")[0];
  return /^\d+$/.test(part) ? part : null;
};

/**
 * The idle electric charge each RealAntennas antenna on the craft draws, as a
 * prediction model: the editor craft's in the vehicle editor and the active
 * vessel's in flight. An antenna draws its idle charge whether or not it
 * transmits, so a craft with an antenna drains even with nothing else running.
 * With Kerbalism installed every antenna counts, as Kerbalism sums them; without
 * it an antenna that is disabled or permanently shut down draws nothing.
 */
export const realAntennasIdlePower: PredictionModelDefinition<
  readonly [
    "spaceCenter.scene",
    "system.uplinks",
    "realantennas.editor.power",
    "realantennas.antennas",
  ]
> = {
  id: MODEL_ID,
  requires: "realantennas",
  deps: [
    "spaceCenter.scene",
    "system.uplinks",
    "realantennas.editor.power",
    "realantennas.antennas",
  ],
  build: (topics) => {
    const scene = topics["spaceCenter.scene"]?.scene;
    const kerbalism = (topics["system.uplinks"]?.uplinks ?? []).some(
      (uplink) => uplink.id === "kerbalism" && uplink.available,
    );

    const rows: { partId: string; draw: unknown; condition: string | null | undefined }[] =
      [];
    if (scene === "Editor") {
      for (const antenna of topics["realantennas.editor.power"]?.antennas ?? []) {
        rows.push({
          partId: antenna.partId,
          draw: antenna.idlePowerDrawEc,
          condition: antenna.condition,
        });
      }
    } else if (scene === "Flight") {
      for (const antenna of topics["realantennas.antennas"] ?? []) {
        const partId = partOfAntennaId(antenna.antennaId);
        if (partId === null) continue;
        rows.push({
          partId,
          draw: antenna.idlePowerDrawEc,
          condition: antenna.condition,
        });
      }
    }

    const resources: PredictionResourceRate[] = [];
    for (const row of rows) {
      if (row.draw == null) continue;
      const perSecond = Number(row.draw);
      if (!(perSecond > 0) || !drawsIdle(kerbalism, row.condition)) continue;
      resources.push({
        partId: row.partId,
        resource: "ElectricCharge",
        perSecond: -perSecond,
      });
    }
    if (resources.length === 0) return null;
    return { id: MODEL_ID, resources };
  },
};

registerPredictionModel(realAntennasIdlePower);
