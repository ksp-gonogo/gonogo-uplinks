import type { PlanningSlotProps } from "@ksp-gonogo/sitrep-sdk";
import { registerAugment } from "@ksp-gonogo/sitrep-sdk";
import { PREDICTED_LAYER_OPACITY, useWidgetScope } from "@ksp-gonogo/ui-kit";
import type { CSSProperties } from "react";
import { SCANSAT } from "../uplink.js";
import { PUBLISHED_SCAN_TYPES } from "./accumulate.js";
import { FAMILY_RGB, familyOf, HELD_KEEPS, SHARE_OPACITY } from "./drawHeat.js";
import { usePlannedScanners } from "./usePlannedScanners.js";

/** The id the legend is registered under. */
export const PREDICTED_LEGEND_ID = "scansat-predicted-legend";

export const swatch = (
  rgb: readonly [number, number, number],
  opacity: number,
  hatched = false,
): CSSProperties => ({
  width: "14px",
  height: "9px",
  display: "inline-block",
  opacity: PREDICTED_LAYER_OPACITY,
  background: hatched
    ? `repeating-linear-gradient(135deg, rgba(${rgb.join(",")},${Math.min(1, opacity * 1.6)}) 0 2px, transparent 2px 5px)`
    : `rgba(${rgb.join(",")},${opacity})`,
});

export const dotSwatch = (rgb: readonly [number, number, number]): CSSProperties => ({
  width: "14px",
  height: "9px",
  display: "inline-block",
  opacity: PREDICTED_LAYER_OPACITY,
  background: `radial-gradient(circle, rgb(${rgb.join(",")}) 0.6px, transparent 0.8px) 0 0 / 3px 3px, rgba(${rgb.join(",")},${SHARE_OPACITY})`,
});

const ROW: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "var(--gap-related-comfortable)",
  fontSize: "var(--font-size-2xs)",
  color: "var(--color-text-primary)",
};

const FAINT: CSSProperties = { color: "var(--color-text-faint)" };

/**
 * What the heat drawn under the predicted path is made of, for the Ground
 * Track's legend in planning mode, its swatches at the strength the map draws
 * the heat at: each scanner with its hue at the two strengths, whether it
 * needs daylight, and the swatches for a cell the save already holds and for
 * one whose coverage is not known.
 */
export function PredictedLegend(
  _props: PlanningSlotProps<"ground-track.sections">,
) {
  const scope = useWidgetScope("ground-track");
  const { scanners, coverage } = usePlannedScanners(scope?.bodyName);
  if (scanners.length === 0) return null;
  const unknown = scanners.some((s) => {
    const bits = PUBLISHED_SCAN_TYPES.filter((bit) => (s.types & bit) !== 0);
    return bits.length === 0 || bits.some((bit) => coverage[bit] === undefined);
  });
  const first = FAMILY_RGB[familyOf(scanners[0]?.types ?? 0)];
  return (
    <div
      data-predicted-legend
      style={{
        display: "grid",
        gap: "var(--gap-related-compact)",
        padding: "var(--inset-below-rule) 0",
      }}
    >
      {scanners.map((s) => {
        const rgb = FAMILY_RGB[familyOf(s.types)];
        return (
          <div key={s.id} style={ROW}>
            <span style={{ display: "inline-flex", gap: "2px" }}>
              <i style={swatch(rgb, SHARE_OPACITY)} />
              <i style={dotSwatch(rgb)} />
            </span>
            <span>{s.partTitle ?? s.id}</span>
            {s.requireLight ? (
              <span style={{ ...FAINT, marginLeft: "auto" }}>Daylight only</span>
            ) : null}
          </div>
        );
      })}
      <div style={{ ...ROW, ...FAINT }}>
        <i style={swatch(first, SHARE_OPACITY * HELD_KEEPS)} />
        <span>Already scanned</span>
        {unknown ? (
          <>
            <i style={{ ...swatch(first, SHARE_OPACITY, true), marginLeft: "auto" }} />
            <span>Coverage not known</span>
          </>
        ) : null}
      </div>
    </div>
  );
}

registerAugment({
  id: PREDICTED_LEGEND_ID,
  augments: "ground-track.sections",
  requires: "scansat",
  component: () => null,
  planning: PredictedLegend,
  owner: SCANSAT,
});

