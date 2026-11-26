import {
  type Footprint,
  footprintAt,
  forEachFootprintCell,
  GRID_HEIGHT,
  GRID_WIDTH,
  latCell,
  lonCell,
  type ScanBody,
  type ScannerFigures,
} from "../Planning/scanModel.js";

/** One place on a run's track: a moment, the latitude and longitude in degrees, and the height above the datum in metres. */
export interface RunSample {
  ut: number;
  latitude: number;
  longitude: number;
  altitude: number;
}

/** One alternative flight of the plan, with the share of the likelihood it stands for. `samples` run in time order. */
export interface PredictedRun {
  weight: number;
  samples: readonly RunSample[];
  /** Where the run may scan and its steps do not say: the samples inside a scan step the flight could not state, or the whole track of a run that states no steps. */
  maybe?: readonly RunSample[];
}

/** One scanner of the craft: its figures, which scan types it takes in as SCANsat's bits, and a name to tell it by. */
export interface HeatScanner extends ScannerFigures {
  id: string;
  /** The shared device id of the scanner, for the plan's account of when it is on. */
  device?: string;
  /** SCANsat's scan type bits this scanner contributes, such as 1 for low-resolution altimetry and 8 for biomes. */
  types: number;
  /** The part's name, for a legend. */
  partTitle?: string;
}

/** The sun's place over the body at a moment: the point on the surface it is straight overhead, in degrees. */
export interface SubsolarPoint {
  latitude: number;
  longitude: number;
}

/**
 * What the save's coverage holds, one grid of cells (1 covered) for each scan
 * type bit it has published. A type with no entry is not known, which is not
 * the same as none covered.
 */
export type SaveCoverage = Readonly<Record<number, Uint8Array | undefined>>;

/** What the save holds of one cell for a scanner: not held, held in every type the scanner takes, or not known. */
export const HELD = { no: 0, yes: 1, unknown: 2 } as const;

/** One scanner's heat over the body: for each cell, the share of the runs that cover it, split by how strongly. */
export interface ScannerHeat {
  scanner: HeatScanner;
  /** Cell by cell, the share of the runs that cover it while below the scanner's best height and not at or above it in any run. */
  weak: Float32Array;
  /** Cell by cell, the share of the runs that cover it at or above the scanner's best height at some point. */
  strong: Float32Array;
  /** Cell by cell, the share of the runs whose steps are not known and whose track reaches the cell, which may or may not scan it. */
  maybe: Float32Array;
  /** Cell by cell, what the save holds of it: {@link HELD}. */
  held: Uint8Array;
  /** False when the scanner needs light and the sun's place was not given or not known at a step, so it was not accumulated. */
  lightKnown: boolean;
}

/** Everything the accumulation reads. */
export interface HeatInput {
  runs: readonly PredictedRun[];
  scanners: readonly HeatScanner[];
  body: ScanBody;
  /** Where the sun is overhead at a moment, or undefined where it is not known. */
  subsolarAt?: (ut: number) => SubsolarPoint | undefined;
  /** False when SCANsat's daylight check is off, so no scanner is held to the light. */
  daylightCheck: boolean;
  coverage: SaveCoverage;
  /** How far along a track, in degrees, a footprint is placed from the last. 0.5 reaches every cell. */
  stepDegrees?: number;
}

const DEG = Math.PI / 180;
const STEP_DEGREES = 0.5;

/**
 * Whether SCANsat's daylight check would take the craft as in the light: it is
 * dark when it is on the side of the body away from the sun, whatever its
 * height, which is whether its sub-point is more than a quarter turn from the
 * sun's.
 */
export function inLight(
  latitude: number,
  longitude: number,
  sun: SubsolarPoint,
): boolean {
  return (
    Math.sin(latitude * DEG) * Math.sin(sun.latitude * DEG) +
      Math.cos(latitude * DEG) *
        Math.cos(sun.latitude * DEG) *
        Math.cos((longitude - sun.longitude) * DEG) >=
    0
  );
}

/**
 * The scan types the mod publishes a coverage mask for, the same set as
 * `ScanChannels.ClientScanTypes`. A scanner's visual and anomaly-detail types
 * have no mask, so what the save holds of those cannot be read.
 */
export const PUBLISHED_SCAN_TYPES: readonly number[] = [1, 2, 8, 16, 128, 256];

/** Every scan type bit set in `types` that the mod publishes a mask for. */
const bitsOf = (types: number): number[] =>
  PUBLISHED_SCAN_TYPES.filter((bit) => (types & bit) !== 0);

/** What the save holds, cell by cell, of every type the scanner takes that the mod publishes a mask for. A scanner with none of those is not known. */
function heldOf(scanner: HeatScanner, coverage: SaveCoverage): Uint8Array {
  const held = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
  const bits = bitsOf(scanner.types);
  if (bits.length === 0 || bits.some((bit) => coverage[bit] === undefined)) {
    held.fill(HELD.unknown);
    return held;
  }
  for (let c = 0; c < held.length; c++)
    held[c] = bits.every((bit) => coverage[bit]?.[c] === 1) ? HELD.yes : HELD.no;
  return held;
}

/**
 * A pass over one run for one scanner: the strongest each cell is covered, as 1
 * below the best height and 2 at or above it. False when a step needed light
 * and the sun's place at it was not known, which leaves the pass unfinished.
 */
function markRun(
  samples: readonly RunSample[],
  input: HeatInput,
  scanner: HeatScanner,
  flags: Uint8Array,
): boolean {
  const best = Math.min(scanner.bestAlt, input.body.soiRadius);
  let sunKnown = true;
  const step = (ut: number, lat: number, lon: number, alt: number) => {
    if (!sunKnown) return;
    if (scanner.requireLight && input.daylightCheck) {
      const sun = input.subsolarAt?.(ut);
      if (!sun) {
        sunKnown = false;
        return;
      }
      if (!inLight(lat, lon, sun)) return;
    }
    const row = latCell(lat);
    const box: Footprint | undefined = footprintAt(
      scanner,
      input.body,
      Math.max(0, alt),
      row,
    );
    if (!box) return;
    const strength = alt >= best ? 2 : 1;
    forEachFootprintCell(lonCell(lon), row, box, (c) => {
      if ((flags[c] ?? 0) < strength) flags[c] = strength;
    });
  };
  const spacing = input.stepDegrees ?? STEP_DEGREES;
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i] as RunSample;
    const b = samples[i + 1] as RunSample;
    let dLon = b.longitude - a.longitude;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    const along = Math.hypot(
      b.latitude - a.latitude,
      dLon * Math.cos(((a.latitude + b.latitude) / 2) * DEG),
    );
    const n = Math.max(1, Math.ceil(along / spacing));
    for (let k = 0; k < n; k++) {
      const f = k / n;
      step(
        a.ut + (b.ut - a.ut) * f,
        a.latitude + (b.latitude - a.latitude) * f,
        a.longitude + dLon * f,
        a.altitude + (b.altitude - a.altitude) * f,
      );
    }
  }
  const last = samples[samples.length - 1];
  if (last) step(last.ut, last.latitude, last.longitude, last.altitude);
  return sunKnown;
}

/** A scanner's empty heat, with what the save holds of every cell already read. */
function emptyHeat(input: HeatInput, scanner: HeatScanner): ScannerHeat {
  return {
    scanner,
    weak: new Float32Array(GRID_WIDTH * GRID_HEIGHT),
    strong: new Float32Array(GRID_WIDTH * GRID_HEIGHT),
    maybe: new Float32Array(GRID_WIDTH * GRID_HEIGHT),
    held: heldOf(scanner, input.coverage),
    lightKnown:
      !scanner.requireLight ||
      !input.daylightCheck ||
      input.subsolarAt !== undefined,
  };
}

/** Adds one run's weight, as a share of the whole, to each cell the run's flags cover. */
function addRun(heat: ScannerHeat, flags: Uint8Array, share: number): void {
  for (let c = 0; c < flags.length; c++) {
    if (flags[c] === 2) heat.strong[c] = (heat.strong[c] ?? 0) + share;
    else if (flags[c] === 1) heat.weak[c] = (heat.weak[c] ?? 0) + share;
  }
}

/** Adds one run's share to the cells it may cover, which its steps do not say. */
function addMaybe(heat: ScannerHeat, flags: Uint8Array, share: number): void {
  for (let c = 0; c < flags.length; c++)
    if ((flags[c] ?? 0) > 0) heat.maybe[c] = (heat.maybe[c] ?? 0) + share;
}

/**
 * One run's whole part in one scanner's heat: the cells it claims, and the
 * cells it may claim. A run that meets a step with the sun's place not known
 * empties the heat and marks its light not known.
 */
function takeRun(
  heat: ScannerHeat,
  run: PredictedRun,
  input: HeatInput,
  flags: Uint8Array,
  share: number,
): void {
  flags.fill(0);
  if (!markRun(run.samples, input, heat.scanner, flags)) return lightUnknown(heat);
  addRun(heat, flags, share);
  if (run.maybe && run.maybe.length > 0) {
    flags.fill(0);
    if (!markRun(run.maybe, input, heat.scanner, flags)) return lightUnknown(heat);
    addMaybe(heat, flags, share);
  }
}

function lightUnknown(heat: ScannerHeat): void {
  heat.lightKnown = false;
  heat.weak.fill(0);
  heat.strong.fill(0);
  heat.maybe.fill(0);
}

/**
 * The share of the plan's runs, by weight, that cover each cell of the body
 * with each scanner, at the height above the datum each run's track has: no
 * terrain is read. A run covers a cell once however often it passes over it,
 * so what a cell's value counts is how likely the plan is to cover it, not how
 * many times. A scanner that needs light is held to the sun's place; with
 * none given, or none known at a step, it is left unaccumulated and says so in
 * `lightKnown`.
 *
 * The footprints are SCANsat's own scan rule as `footprintAt` ports it. A
 * track is stepped between its samples, which is no propagation of its own.
 */
export function accumulateHeat(input: HeatInput): ScannerHeat[] {
  const total = input.runs.reduce((sum, run) => sum + run.weight, 0);
  return input.scanners.map((scanner) => {
    const heat = emptyHeat(input, scanner);
    if (!heat.lightKnown || total <= 0) return heat;
    const flags = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
    for (const run of input.runs) {
      if (!heat.lightKnown) break;
      takeRun(heat, run, input, flags, run.weight / total);
    }
    return heat;
  });
}

/**
 * {@link accumulateHeat} in pieces, giving the page back between runs so the
 * screen keeps drawing while a long prediction is worked through. `signal`
 * stops it early; the result is then `undefined`.
 */
export async function accumulateHeatAsync(
  input: HeatInput,
  options: { signal?: AbortSignal; runsPerTurn?: number } = {},
): Promise<ScannerHeat[] | undefined> {
  const total = input.runs.reduce((sum, run) => sum + run.weight, 0);
  const perTurn = Math.max(1, options.runsPerTurn ?? 4);
  const heats = input.scanners.map((scanner) => emptyHeat(input, scanner));
  const flags = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
  let done = 0;
  for (const run of input.runs) {
    for (const heat of heats) {
      if (!heat.lightKnown || total <= 0) continue;
      takeRun(heat, run, input, flags, run.weight / total);
    }
    done += 1;
    if (done % perTurn === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (options.signal?.aborted) return undefined;
    }
  }
  return options.signal?.aborted ? undefined : heats;
}
