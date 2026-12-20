import {
  type PredictionModel,
  type PredictionModelDefinition,
  registerPredictionModel,
} from "@ksp-gonogo/sitrep-sdk";
import type { KosProcessorDraw } from "./__generated__/contract.js";
import "./topics.js";

/* The share of what it asks for below which kOS stops a processor (kOSProcessor's ProcessElectricity). */
const HALT_SHARE = 0.5;

/** Which of a processor's three figures a model bills: what it draws now, or one end of what it can draw. */
type DrawEnd = "least" | "rate" | "most";

/**
 * The model with every processor of `open` billed at one figure, and every
 * other at the draw measured for it.
 */
function modelAt(
  rows: readonly KosProcessorDraw[],
  open: ReadonlySet<KosProcessorDraw>,
  end: DrawEnd,
): PredictionModel {
  return {
    id: "kos.processors",
    resources: rows.map((r) => ({
      partId: r.partId,
      resource: "ElectricCharge",
      perSecond: -Number(open.has(r) ? r[end] : r.rate),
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
}

/**
 * The electric charge each kOS processor on the craft draws, as a prediction
 * model: the editor craft's in the vehicle editor and the active vessel's in
 * flight. A processor that is switched off draws nothing. With the charge
 * gone and the craft making under half what it draws, the processors stop,
 * which the Timeline marks.
 *
 * In flight each processor is billed the draw kOS measured for it. What a
 * program goes on to draw is not known, so a processor running one is also
 * flown at the least and at the most it can draw, as the model's `bounds`.
 * One running no program is billed its measured draw alone. In the vehicle
 * editor no program runs yet, so every processor is billed the most it can
 * draw, with the least as the other end of the range.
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
    const drawing = (rows ?? []).filter((r) => r.on && Number(r.most) > 0);
    if (drawing.length === 0) return null;
    const open = new Set(
      drawing.filter(
        (r) =>
          (scene === "Editor" || r.running) &&
          Number(r.least) < Number(r.most),
      ),
    );
    const model = modelAt(drawing, open, "rate");
    if (open.size === 0) return model;
    return {
      ...model,
      bounds: {
        least: modelAt(drawing, open, "least"),
        most: modelAt(drawing, open, "most"),
      },
    };
  },
};

registerPredictionModel(kosProcessorPower);
