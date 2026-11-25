import { getAugmentsForSlot } from "@ksp-gonogo/sitrep-sdk";
import { PREDICTED_LAYER_OPACITY } from "@ksp-gonogo/ui-kit";
import { describe, expect, it } from "vitest";
import "../index.js";
import { FAMILY_RGB } from "./drawHeat.js";
import { PREDICTED_HEAT_ID } from "./PredictedHeatLayer.js";
import { dotSwatch, swatch } from "./PredictedLegend.js";

describe("the predicted heat's layer", () => {
  it("draws on the slot under the predicted path, in planning only", () => {
    const heat = getAugmentsForSlot("ground-track.predicted").find(
      (a) => a.id === PREDICTED_HEAT_ID,
    );

    expect(heat).toBeDefined();
    expect(heat?.planning).toBeDefined();
    expect(heat?.requires).toBe("scansat");
  });

  it("leaves the live footprints on the overlay slot with no planning drawing of their own", () => {
    const overlay = getAugmentsForSlot("ground-track.overlay").find(
      (a) => a.id === "scansat-footprint-overlay",
    );

    expect(overlay).toBeDefined();
    expect(overlay?.planning).toBeUndefined();
  });

  it("keys the heat in the legend at the strength the map draws it", () => {
    const rgb = FAMILY_RGB.altimetry;

    expect(swatch(rgb, 0.5).opacity).toBe(PREDICTED_LAYER_OPACITY);
    expect(swatch(rgb, 0.5, true).opacity).toBe(PREDICTED_LAYER_OPACITY);
    expect(dotSwatch(rgb).opacity).toBe(PREDICTED_LAYER_OPACITY);
  });
});
