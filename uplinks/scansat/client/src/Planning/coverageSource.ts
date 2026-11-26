import type { FlightSource, FlightSourceState, PilotLink } from "@ksp-gonogo/sitrep-sdk";
import { type ScanEndSettings, savedCoverage, savedTerrain } from "./scanEnd.js";
import { type CoverageGrid, footprintAt, latCell, lonCell, surfaceScaleOf } from "./scanModel.js";
import { COVERAGE_TYPES } from "./scanTypes.js";
import type { TerrainGrid } from "./terrain.js";

/** The store the coverage a scan type gains along a flight is made into, in percent of the body, by SCANsat's bit for the type. */
export const COVERED = (bit: number): string => `scansat.covered.${bit}`;

/** What a run of the source begins with: the craft's scanners and the bodies it may fly about. */
export interface CoverageSourceSettings extends ScanEndSettings {
  /** Each body's radius and the height of the edge of its sphere of influence above its datum, in metres, by name. */
  bodies: Readonly<Record<string, { radius: number; soiRadius: number }>>;
}

/** Degrees of arc between two samples of the craft's path, as half a cell of the grid. */
const HALF_CELL = 0.5;
/** The most samples one step is cut into. */
const MOST_SAMPLES = 720;

const RAD = Math.PI / 180;

type Vec3 = [number, number, number];
const onBody = (latitude: number, longitude: number): Vec3 => [
  Math.cos(latitude * RAD) * Math.cos(longitude * RAD),
  Math.cos(latitude * RAD) * Math.sin(longitude * RAD),
  Math.sin(latitude * RAD),
];

/** Each bit set in `types`, lowest first. */
function bitsOf(types: number): number[] {
  const out: number[] = [];
  for (let bit = 1; bit <= types; bit *= 2) if ((types & bit) !== 0) out.push(bit);
  return out;
}

/** The scan types the scanners take that SCANsat keeps coverage for, each by its bit, lowest first. */
export function coveredBits(scanners: readonly { types: number }[]): number[] {
  const kept = new Set(COVERAGE_TYPES.map((t) => t.bit));
  return [...new Set(scanners.flatMap((x) => bitsOf(x.types)))].filter((bit) => kept.has(bit)).sort((a, b) => a - b);
}

/**
 * The coverage the craft's scanners gain at every step of a flight, reckoned
 * the way SCANsat accrues it and the way a scan step's own rule does: each
 * scanner that is on covers a box of one-degree cells around the point below
 * the craft while the craft is inside the scanner's heights, and in daylight
 * for a scanner that needs it. Each scan type's gain is made into
 * {@link COVERED} of its bit, in percent of the body a second, starting from
 * the coverage the save holds. A type is not known while a scanner that takes
 * it has a switch that is not known, while the craft is not placed and such a
 * scanner is on, and about a body whose coverage or figures could not be read.
 */
export const scanCoverageSource: FlightSource = {
  begin(given, link) {
    const settings = given as CoverageSourceSettings | undefined;
    const scanners = (settings?.scanners ?? []).map((x) => ({
      ...x,
      requireLight: x.requireLight && settings?.daylightCheck !== false,
    }));
    const bits = coveredBits(scanners);
    const grids = new Map<string, CoverageGrid>();
    const terrains = new Map<string, TerrainGrid>();
    /* Where the craft was at the end of the last step, to fill in the ground between two steps. */
    let last: { body: string; t: number; at: Vec3; altitude: number } | undefined;

    const prepare = async (body: string) => {
      if (!link) return;
      const reach = link as PilotLink;
      for (const bit of bits) {
        if (grids.has(`${body}|${bit}`)) continue;
        try {
          grids.set(`${body}|${bit}`, (await savedCoverage(reach, body, bit)).clone());
        } catch {
          /* A plane that could not be read leaves the type not known about this body. */
        }
      }
      if (!terrains.has(body)) {
        try {
          terrains.set(body, await savedTerrain(reach, body));
        } catch {
          /* Without terrain the scanners' heights are taken from the datum. */
        }
      }
    };

    const step = (state: FlightSourceState, seconds: number) => {
      const out: Record<string, number | null> = {};
      const figures = settings?.bodies[state.body];
      const lit =
        state.up && state.sunDirection
          ? state.up[0] * state.sunDirection[0] + state.up[1] * state.sunDirection[1] + state.up[2] * state.sunDirection[2] >= 0
          : undefined;
      const here = state.place ? onBody(state.place.latitude, state.place.longitude) : undefined;
      const from = last && last.body === state.body ? last : undefined;
      for (const bit of bits) {
        const taking = scanners.filter((x) => (x.types & bit) !== 0);
        const states = taking.map((x) => state.on(x.device));
        const key = COVERED(bit);
        if (states.some((s) => s === undefined)) {
          out[key] = null;
          continue;
        }
        const active = taking.filter((_, i) => states[i] === true);
        if (active.length === 0) {
          out[key] = 0;
          continue;
        }
        const grid = grids.get(`${state.body}|${bit}`);
        if (!here || !grid || !figures || !(settings && settings.homeRadius > 0)) {
          out[key] = null;
          continue;
        }
        if (active.some((x) => x.requireLight) && lit === undefined) {
          out[key] = null;
          continue;
        }
        /* A step of no length covers nothing: the ground under the craft is taken in by the step that follows. */
        if (!(seconds > 0)) {
          out[key] = 0;
          continue;
        }
        const body = {
          soiRadius: figures.soiRadius,
          surfaceScale: surfaceScaleOf(figures.radius, settings.homeRadius),
        };
        const terrain = terrains.get(state.body);
        const before = grid.percent();
        const arc = from
          ? Math.acos(Math.max(-1, Math.min(1, from.at[0] * here[0] + from.at[1] * here[1] + from.at[2] * here[2])))
          : 0;
        const samples = from ? Math.min(MOST_SAMPLES, Math.max(1, Math.ceil(arc / RAD / HALF_CELL))) : 1;
        for (let n = 1; n <= samples; n++) {
          const f = n / samples;
          /* Along the great circle between the two places, on the body's own turning axes. */
          const a = from && arc > 1e-12 ? Math.sin((1 - f) * arc) / Math.sin(arc) : 0;
          const b = from && arc > 1e-12 ? Math.sin(f * arc) / Math.sin(arc) : 1;
          const p: Vec3 = from
            ? [a * from.at[0] + b * here[0], a * from.at[1] + b * here[1], a * from.at[2] + b * here[2]]
            : here;
          const latitude = Math.asin(Math.max(-1, Math.min(1, p[2]))) / RAD;
          const longitude = Math.atan2(p[1], p[0]) / RAD;
          const altitude = from ? from.altitude + (state.altitude - from.altitude) * f : state.altitude;
          const row = latCell(latitude);
          const column = lonCell(longitude);
          const ground = terrain ? Math.max(0, terrain.heightAt(latitude, longitude)) : 0;
          for (const scanner of active) {
            if (scanner.requireLight && lit !== true) continue;
            const box = footprintAt(scanner, body, altitude, row);
            if (box) grid.mark(column, row, box);
            if (ground > 0 && altitude - ground >= 0) {
              const lower = footprintAt(scanner, body, altitude - ground, row);
              if (lower) grid.mark(column, row, lower);
            }
          }
        }
        const gained = grid.percent() - before;
        out[key] = gained / seconds;
      }
      last = here ? { body: state.body, t: state.t, at: here, altitude: state.altitude } : undefined;
      return out;
    };

    return { prepare, step };
  },
};
