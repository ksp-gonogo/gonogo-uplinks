/** Cells of SCANsat's coverage grid in longitude and in latitude, each cell one degree. */
export const GRID_WIDTH = 360;
export const GRID_HEIGHT = 180;

/** The summed weight of a blank grid, which SCANsat divides by to get a percentage, in square degrees. */
export const GRID_WEIGHT = 41251.914;

/** The most SCANsat's own readout shows before every cell is covered, in %. */
export const READOUT_CAP = 99.9;

/** The field of view SCANsat never exceeds, in degrees. */
const FOV_CAP = 20;
/** The widest a footprint reaches along a parallel, in cells. */
const WIDTH_CAP = 120;
/** The distance under a body's sphere of influence below which a scanner's lowest height no longer counts, in metres. */
const SOI_MARGIN = 100_000;

/* SCANsat's own constant, not Math.PI / 180, so the weights match its readout to the last digit. */
const DEGREES_TO_RADIANS = 0.0174532924;

/** The weight of each row of the grid: the cosine of the row's latitude, as SCANsat's lookup table holds it. */
export const ROW_WEIGHT: readonly number[] = Array.from({ length: GRID_HEIGHT }, (_, y) =>
  Math.cos((y - 90) * DEGREES_TO_RADIANS),
);

/** One scanner of the craft, in the figures the part declares. */
export interface ScannerFigures {
  /** The field of view at the scanner's best height, in degrees. */
  fov: number;
  /** The lowest height at which it takes data, in metres above the datum. */
  minAlt: number;
  /** The highest height at which it takes data, in metres above the datum. */
  maxAlt: number;
  /** The height from which it sees its full field, in metres above the datum. */
  bestAlt: number;
  /** True for a scanner that takes no data on the night side of the body. */
  requireLight: boolean;
}

/** The body the craft scans, in the figures its footprint depends on. */
export interface ScanBody {
  /** The height of the edge of the sphere of influence above the datum, in metres. */
  soiRadius: number;
  /** Kerbin's radius over this body's, which widens a small body's footprint: 1 for a body as large as Kerbin or larger. */
  surfaceScale: number;
}

/** SCANsat's widening of a footprint on a body smaller than the game's home body, as the square root of the radius ratio. */
export function surfaceScaleOf(bodyRadius: number, homeRadius: number): number {
  return Math.sqrt(Math.max(1, homeRadius / bodyRadius));
}

/* C#'s Math.Round, which takes a half to the even neighbour. */
function roundHalfEven(x: number): number {
  const floor = Math.floor(x);
  const diff = x - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** The longitude cell of a longitude in degrees, as SCANsat's `fixLonInt` reads it. */
export const lonCell = (lon: number): number =>
  Math.floor((((lon + 360 + 180) % 360) + 360) % 360);

/** The latitude cell of a latitude in degrees, as SCANsat's `fixLatInt` reads it. */
export const latCell = (lat: number): number =>
  Math.floor((((lat + 180 + 90) % 180) + 180) % 180);

/** The box of cells one scanner covers around a point: half extents in latitude and in longitude. */
export interface Footprint {
  down: number;
  up: number;
  west: number;
  east: number;
}

/**
 * The cells a scanner at height `alt` metres over latitude cell `row` takes
 * in, or `undefined` when the height is outside the band it works in.
 * SCANsat's own rule: the field narrows in proportion to the height below the
 * best height, grows with the body's smallness, stops at 20°, and stretches
 * along a parallel by the inverse of its cosine up to 120 cells.
 */
export function footprintAt(
  scanner: ScannerFigures,
  body: ScanBody,
  alt: number,
  row: number,
): Footprint | undefined {
  const lowest = Math.max(0, Math.min(scanner.minAlt, body.soiRadius - SOI_MARGIN));
  if (alt < lowest) return undefined;
  if (alt > Math.min(scanner.maxAlt, body.soiRadius)) return undefined;
  let fov = scanner.fov;
  const best = Math.min(scanner.bestAlt, body.soiRadius);
  if (alt < best) fov = (alt / best) * fov;
  fov *= body.surfaceScale;
  if (fov > FOV_CAP) fov = FOV_CAP;
  const f = Math.trunc(fov);
  let fovWide = fov * (1 / ROW_WEIGHT[row]);
  if (fovWide > WIDTH_CAP) fovWide = WIDTH_CAP;
  const w = Math.trunc(fovWide);
  return {
    down: f,
    up: f + roundHalfEven(fov - f),
    west: w,
    east: w + roundHalfEven(fovWide - w),
  };
}

/** What SCANsat's readout shows for an uncovered weight, in %. */
export function readoutOf(uncovered: number): number {
  if (uncovered <= 0) return 100;
  return Math.max(0, Math.min(READOUT_CAP, 100 - (uncovered * 100) / GRID_WEIGHT));
}

/**
 * The index of the cell a longitude and latitude cell, given as they are before
 * they are wrapped over the date line and the poles, land on: a latitude past
 * a pole reflects back with the longitude half a turn round, as SCANsat's scan
 * pass does it. The index is longitude cell times the grid's height plus
 * latitude cell.
 */
export function cellIndexOf(lon: number, lat: number): number {
  let x = lon;
  let y = lat;
  if (y > GRID_HEIGHT - 1) {
    y = 359 - y;
    x += 180;
    y = (y + 180) % 180;
  } else if (y < 0) {
    y = -y;
    x += 180;
    y = (y + 180) % 180;
  }
  if (x > GRID_WIDTH - 1 || x < 0) x = (x + 360) % 360;
  return x * GRID_HEIGHT + y;
}

/** Calls `visit` with the index of every cell a footprint centred on a longitude and latitude cell covers, a cell more than once where the footprint folds over a pole. */
export function forEachFootprintCell(
  lon: number,
  row: number,
  box: Footprint,
  visit: (index: number) => void,
): void {
  for (let x = -box.west; x <= box.east; x++) {
    const clamp = lon + x;
    const wrapped = clamp > GRID_WIDTH - 1 || clamp < 0 ? (clamp + 360) % 360 : clamp;
    for (let y = -box.down; y <= box.up; y++) visit(cellIndexOf(wrapped, row + y));
  }
}

/**
 * One scan type's coverage of one body, a byte a cell: 1 covered, 0 not. Cells
 * are indexed as the mod's `scansat.mask` Topic indexes them, longitude cell
 * times the grid's height plus latitude cell, with latitude cell 0 at the
 * south pole.
 */
export class CoverageGrid {
  private readonly covered: Uint8Array;
  private uncoveredWeight: number;
  private added = 0;

  constructor(covered?: Uint8Array) {
    this.covered = covered ? covered.slice() : new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
    let weight = 0;
    for (let x = 0; x < GRID_WIDTH; x++)
      for (let y = 0; y < GRID_HEIGHT; y++)
        if (this.covered[x * GRID_HEIGHT + y] === 0) weight += ROW_WEIGHT[y];
    this.uncoveredWeight = weight;
  }

  /** The grid a `scansat.mask` payload's packed bits describe: one bit a cell, most significant first. */
  static fromBits(bits: Uint8Array): CoverageGrid {
    const covered = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
    for (let i = 0; i < covered.length; i++)
      covered[i] = (bits[i >> 3] >> (7 - (i & 7))) & 1;
    return new CoverageGrid(covered);
  }

  /** How many cells have been covered since this grid was made, which a clone starts at none. */
  get gained(): number {
    return this.added;
  }

  /** A grid with the same cells covered, which scanning changes without changing this one. */
  clone(): CoverageGrid {
    return new CoverageGrid(this.covered);
  }

  /** The coverage SCANsat's readout would show, in %. */
  percent(): number {
    return readoutOf(this.uncoveredWeight);
  }

  /** How many cells are covered. */
  count(): number {
    let n = 0;
    for (const c of this.covered) n += c;
    return n;
  }

  /** Covers one cell, given as it is before it is wrapped over the date line and the poles. */
  private cover(lon: number, lat: number): void {
    const i = cellIndexOf(lon, lat);
    if (this.covered[i] === 0) {
      this.covered[i] = 1;
      this.added += 1;
      this.uncoveredWeight -= ROW_WEIGHT[i % GRID_HEIGHT] ?? 0;
    }
  }

  /** Covers a footprint centred on a cell. */
  mark(lon: number, row: number, box: Footprint): void {
    forEachFootprintCell(lon, row, box, (i) => {
      if (this.covered[i] === 0) {
        this.covered[i] = 1;
        this.added += 1;
        this.uncoveredWeight -= ROW_WEIGHT[i % GRID_HEIGHT] ?? 0;
      }
    });
  }
}
