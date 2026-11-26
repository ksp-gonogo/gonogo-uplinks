import { GRID_HEIGHT, GRID_WIDTH } from "../Planning/scanModel.js";
import { HELD, type ScannerHeat } from "./accumulate.js";

/** The hue each family of scan types is drawn in, as red, green and blue. One hue a family, so a scanner of two types is one colour. */
export const FAMILY_RGB = {
  altimetry: [74, 163, 255],
  biome: [61, 220, 132],
  anomaly: [255, 176, 32],
  resources: [255, 95, 162],
} as const;
export type Family = keyof typeof FAMILY_RGB;

/** The family a scanner is drawn as: biome if it takes biomes, else altimetry, anomalies, and resources last. */
export function familyOf(types: number): Family {
  if (types & 8) return "biome";
  if (types & 3) return "altimetry";
  if (types & 48) return "anomaly";
  return "resources";
}

/** The opacity of a cell every run covers, on the one scale brightness uses: the share of the plan's runs that cover it. */
export const SHARE_OPACITY = 0.5;
/** The share of its opacity a cell keeps where the save already holds it. */
export const HELD_KEEPS = 0.15;
/** The opacity of the fine dots drawn over a cell every run covers at or above the scanner's best height. */
export const BEST_HEIGHT_DOTS = 0.7;
/** The stronger opacity a cell of unknown coverage is hatched at, as a multiple of its own. */
const HATCH_BOOST = 1.6;

/** How strongly one cell of a scanner's heat is drawn, from 0 to 1: the share of runs that cover it, less where the save already holds it. */
export function cellOpacity(heat: ScannerHeat, cell: number): number {
  const base = ((heat.weak[cell] ?? 0) + (heat.strong[cell] ?? 0) + (heat.maybe[cell] ?? 0)) * SHARE_OPACITY;
  return heat.held[cell] === HELD.yes ? base * HELD_KEEPS : base;
}

/** How strongly the best-height dots are drawn on one cell, from 0 to 1: the share of runs that cover it at or above the scanner's best height. */
export function dotOpacity(heat: ScannerHeat, cell: number): number {
  const base = (heat.strong[cell] ?? 0) * BEST_HEIGHT_DOTS;
  return heat.held[cell] === HELD.yes ? base * HELD_KEEPS : base;
}

/** The subset of the 2D context the drawing touches. */
export type HeatContext = Pick<
  CanvasRenderingContext2D,
  "fillRect" | "fillStyle" | "globalAlpha" | "globalCompositeOperation"
>;

/** What the drawing is given besides the heat. */
export interface HeatDrawing {
  /** The overlay layer's pixel size. */
  width: number;
  height: number;
  /** Device pixels to a pixel of the layer: cells are cut at whole device pixels so neighbours meet without overlapping. Defaults to 1. */
  pixelRatio?: number;
  /** The pixels one world spans across, after which the map repeats. */
  repeatWidth: number;
  /** Where a latitude and longitude land on the overlay, as the map draws them. */
  project: (lat: number, lon: number) => { x: number; y: number };
  /** The fill for cells whose coverage is not known: a hatch in the family's colour. */
  hatch: (rgb: readonly [number, number, number]) => CanvasPattern | string;
  /** The fine dot fill for cells covered at or above the scanner's best height, in the family's colour. */
  dots: (rgb: readonly [number, number, number]) => CanvasPattern | string;
}

/**
 * Draws every scanner's heat as one flat cell a degree square for each cell the
 * plan's runs cover, drawn on black with each cell taking the lighter of what
 * is there and its own colour, so scanners that overlap mix their hues and
 * never burn out to white. A caller lays the layer over the map with a screen
 * blend, which leaves the black clear.
 *
 * The map is a plain grid of latitude and longitude, repeated east and west
 * every `repeatWidth` pixels, so a cell is placed from its own corner and
 * drawn again in every repeat that reaches the layer.
 */
export function drawHeat(
  ctx: HeatContext,
  heats: readonly ScannerHeat[],
  drawing: HeatDrawing,
): void {
  const { width, height, repeatWidth, project } = drawing;
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  if (!(repeatWidth > 0)) return;
  ctx.globalCompositeOperation = "lighten";
  const cellWidth = repeatWidth / 360;
  const ratio = drawing.pixelRatio ?? 1;
  const snap = (v: number) => Math.round(v * ratio) / ratio;
  for (const heat of heats) {
    const rgb = FAMILY_RGB[familyOf(heat.scanner.types)];
    const solid = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
    const hatched = drawing.hatch(rgb);
    const dotted = drawing.dots(rgb);
    for (let c = 0; c < GRID_WIDTH * GRID_HEIGHT; c++) {
      const opacity = cellOpacity(heat, c);
      const dot = dotOpacity(heat, c);
      if (opacity <= 0.004 && dot <= 0.004) continue;
      const column = Math.floor(c / GRID_HEIGHT);
      const row = c % GRID_HEIGHT;
      const below = project(row - 90, column - 180);
      const above = project(row - 89, column - 180);
      const x = below.x;
      const y = Math.min(below.y, above.y);
      const span = Math.abs(above.y - below.y);
      const unknown = heat.held[c] === HELD.unknown || (heat.maybe[c] ?? 0) > 0;
      const first = Math.ceil(-(x + cellWidth) / repeatWidth);
      const last = Math.ceil((width - x) / repeatWidth) - 1;
      const top = snap(y);
      const h = snap(y + span) - top;
      const fill = (style: CanvasPattern | string, alpha: number) => {
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.fillStyle = style;
        for (let k = first; k <= last; k++) {
          const left = snap(x + k * repeatWidth);
          ctx.fillRect(left, top, snap(x + k * repeatWidth + cellWidth) - left, h);
        }
      };
      fill(unknown ? hatched : solid, unknown ? opacity * HATCH_BOOST : opacity);
      if (!unknown && dot > 0.004) fill(dotted, dot);
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}
