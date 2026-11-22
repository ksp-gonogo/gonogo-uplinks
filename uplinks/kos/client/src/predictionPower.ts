import {
  type PredictionModelDefinition,
  registerPredictionModel,
} from "@ksp-gonogo/sitrep-sdk";
import "./topics.js";

/* The share of what it asks for below which kOS stops a processor (kOSProcessor's ProcessElectricity). */
const HALT_SHARE = 0.5;

/**
 * The electric charge each kOS processor on the craft draws, as a prediction
 * model: the editor craft's in the vehicle editor and the active vessel's in
 * flight. A processor that is switched off draws nothing. With the charge
 * gone and the craft making under half what it draws, the processors stop,
 * which the Timeline marks.
 */
export const kosProcessorPower: PredictionModelDefinition<
  readonly ["spaceCenter.scene", "kos.editor.power", "kos.vessel.power"]
> = {
  id: "kos.processors",
  requires: "kos",
  deps: ["spaceCenter.scene", "kos.editor.power", "kos.vessel.power"],
  build: (topics) => {
    const scene = topics["spaceCenter.scene"]?.scene;
    const rows =
      scene === "Editor"
        ? topics["kos.editor.power"]?.processors
        : scene === "Flight"
          ? topics["kos.vessel.power"]?.processors
          : undefined;
    const drawing = (rows ?? []).filter(
      (r) => r.on && Number(r.rate) > 0,
    );
    if (drawing.length === 0) return null;
    return {
      id: "kos.processors",
      resources: drawing.map((r) => ({
        partId: r.partId,
        resource: "ElectricCharge",
        perSecond: -Number(r.rate),
      })),
      conditions: [
        {
          id: "kos-processors",
          resource: "ElectricCharge",
          atOrBelow: 0,
          supplyBelow: HALT_SHARE,
          effects: [],
          mark: "kOS processors stop",
          restoredMark: "kOS processors restart",
        },
      ],
    };
  },
};

registerPredictionModel(kosProcessorPower);
