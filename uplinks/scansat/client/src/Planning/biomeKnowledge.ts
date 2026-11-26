import { type BiomeCoverage, registerBiomeKnowledge } from "@ksp-gonogo/sitrep-sdk";
import "../topics.js";
import { SCANSAT } from "../uplink.js";
import { GRID_HEIGHT, GRID_WIDTH } from "./scanModel.js";

/** The bit SCANsat's scan type for the biome map has in a scan-type mask. */
export const BIOME_SCAN_BIT = 8;

/**
 * Sets, in `cells`, every cell a coverage plane marks. A plane is the
 * `scansat.saved` or `scansat.mask` payload: one bit a cell, most significant
 * first, at the longitude cell times the grid's height plus the latitude cell,
 * with latitude cell 0 at the south pole. `cells` is the planner's grid, a byte
 * a cell, row 0 at the north and column 0 at longitude -180. Returns whether the
 * payload was a plane of this grid.
 */
function addPlane(cells: Uint8Array, payload: unknown): boolean {
  const plane = payload as { width?: unknown; height?: unknown; bits?: unknown } | null | undefined;
  if (
    typeof plane?.bits !== "string" ||
    plane.width !== GRID_WIDTH ||
    plane.height !== GRID_HEIGHT
  )
    return false;
  const text = atob(plane.bits);
  if (text.length * 8 < GRID_WIDTH * GRID_HEIGHT) return false;
  for (let lon = 0; lon < GRID_WIDTH; lon++) {
    for (let lat = 0; lat < GRID_HEIGHT; lat++) {
      const i = lon * GRID_HEIGHT + lat;
      if (((text.charCodeAt(i >> 3) >> (7 - (i & 7))) & 1) === 0) continue;
      cells[(GRID_HEIGHT - 1 - lat) * GRID_WIDTH + lon] = 1;
    }
  }
  return true;
}

/**
 * The cells of a body whose biome SCANsat's biome scan has covered, from the
 * newest payloads of its two biome planes: the save's own, which answers in a
 * scene with no SCANsat controller, and the live one. A cell either plane marks
 * is known. `undefined` until either plane has answered, which is not the same
 * as a plane with nothing in it: that is a body whose biome is known nowhere.
 */
export function biomeCoverageOf(
  body: string,
  payloads: Readonly<Record<string, unknown>>,
): BiomeCoverage | undefined {
  const cells = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
  let answered = false;
  for (const topic of biomeTopicsOf(body))
    if (addPlane(cells, payloads[topic])) answered = true;
  return answered ? { width: GRID_WIDTH, height: GRID_HEIGHT, cells } : undefined;
}

/** The two Topics a body's biome coverage is read from. */
export const biomeTopicsOf = (body: string): readonly string[] => [
  `scansat.saved.${body}.${BIOME_SCAN_BIT}`,
  `scansat.mask.${body}.${BIOME_SCAN_BIT}`,
];

registerBiomeKnowledge({
  id: "scansat.biome",
  requires: "scansat",
  topicsFor: biomeTopicsOf,
  known: biomeCoverageOf,
  owner: SCANSAT,
});
