import type { PlanningSlotProps } from "@ksp-gonogo/sitrep-sdk";
import { registerAugment } from "@ksp-gonogo/sitrep-sdk";
import { useAugmentSettings } from "@ksp-gonogo/ui-kit";
import { FOOTPRINT_OVERLAY_ID } from "../FootprintOverlay/index.js";
import { SCANSAT } from "../uplink.js";
import { PREDICTED_HEAT_CHANNELS, PredictedHeat } from "./PredictedHeat.js";

/** The id the predicted heat is registered under. */
export const PREDICTED_HEAT_ID = "scansat-predicted-heat";

/** The predicted heat in planning mode, under the one layer setting the footprints are drawn under. */
function PredictedHeatLayer(
  props: PlanningSlotProps<"ground-track.predicted">,
) {
  const { values } = useAugmentSettings(FOOTPRINT_OVERLAY_ID);
  if (values.show === false) return null;
  return <PredictedHeat {...props} />;
}

registerAugment({
  id: PREDICTED_HEAT_ID,
  augments: "ground-track.predicted",
  requires: "scansat",
  // What the planning component reads of the game besides the plan: the bodies' spheres of influence.
  channels: PREDICTED_HEAT_CHANNELS,
  component: () => null,
  planning: PredictedHeatLayer,
  owner: SCANSAT,
});
