import {
  cellIndexOf,
  CoverageGrid,
  forEachFootprintCell,
  footprintAt,
  GRID_HEIGHT,
  GRID_WIDTH,
  latCell,
  lonCell,
  readoutOf,
  surfaceScaleOf,
  type ScannerFigures,
} from "./scanModel.js";

/** The stock SAR-class radar altimeter: 3.5° at 100 km, taking data from 50 km to 500 km. */
const SEASAT: ScannerFigures = {
  fov: 3.5,
  minAlt: 50_000,
  maxAlt: 500_000,
  bestAlt: 100_000,
  requireLight: false,
};
const KERBIN = { soiRadius: 84_159_286, surfaceScale: 1 };
const EQUATOR = latCell(0);

describe("the footprint of one scanner", () => {
  it("is the full field of view at and above its best height", () => {
    expect(footprintAt(SEASAT, KERBIN, 100_000, EQUATOR)).toEqual({
      down: 3,
      up: 3,
      west: 3,
      east: 3,
    });
  });

  it("narrows in proportion to the height below its best height", () => {
    /* 3.5° * 50/100 = 1.75°: one cell, and the 0.75 rounds up to a second. */
    expect(footprintAt(SEASAT, KERBIN, 50_000, EQUATOR)).toEqual({
      down: 1,
      up: 2,
      west: 1,
      east: 2,
    });
  });

  it("takes data only between its lowest and highest heights", () => {
    expect(footprintAt(SEASAT, KERBIN, 49_999, EQUATOR)).toBeUndefined();
    expect(footprintAt(SEASAT, KERBIN, 500_001, EQUATOR)).toBeUndefined();
    expect(footprintAt(SEASAT, KERBIN, 500_000, EQUATOR)).toBeDefined();
  });

  it("rounds a half to the even cell, as the game does", () => {
    /* 3.5: the half goes to 0 over 3, which is even-side down. */
    expect(footprintAt({ ...SEASAT, fov: 2.5 }, KERBIN, 100_000, EQUATOR)?.up).toBe(2 + 0);
    expect(footprintAt({ ...SEASAT, fov: 3.5 }, KERBIN, 100_000, EQUATOR)?.up).toBe(3 + 0);
    expect(footprintAt({ ...SEASAT, fov: 4.5 }, KERBIN, 100_000, EQUATOR)?.up).toBe(4 + 0);
    expect(footprintAt({ ...SEASAT, fov: 3.6 }, KERBIN, 100_000, EQUATOR)?.up).toBe(4);
  });

  it("stops at 20 degrees however wide the scanner is", () => {
    const box = footprintAt({ ...SEASAT, fov: 30 }, KERBIN, 100_000, EQUATOR);
    expect(box?.down).toBe(20);
    expect(box?.up).toBe(20);
  });

  it("stretches along a parallel by the inverse cosine of the latitude, up to 120 cells", () => {
    const at60 = footprintAt(SEASAT, KERBIN, 100_000, latCell(60));
    /* 3.5 / cos 60 is 7, and the game's own cosine table puts it a hair under, so its cell count truncates to 6 with the seventh as the rounding. */
    expect(at60?.west).toBe(6);
    expect(at60?.east).toBe(7);
    const nearPole = footprintAt(SEASAT, KERBIN, 100_000, latCell(89.9));
    expect(nearPole?.west).toBe(120);
  });

  it("widens on a body smaller than the home body", () => {
    const scale = surfaceScaleOf(60_000, 600_000);
    expect(scale).toBeCloseTo(Math.sqrt(10), 6);
    const box = footprintAt(SEASAT, { soiRadius: 2_247_428, surfaceScale: scale }, 100_000, EQUATOR);
    expect(box?.down).toBe(11);
  });

  it("scales against the home body it is given, so a larger home body widens Kerbin", () => {
    expect(surfaceScaleOf(600_000, 2_400_000)).toBe(2);
  });

  it("leaves a body as large as the home body unscaled", () => {
    expect(surfaceScaleOf(600_000, 600_000)).toBe(1);
    expect(surfaceScaleOf(1_000_000, 600_000)).toBe(1);
  });

  it("drops a scanner's lowest height inside a small sphere of influence", () => {
    const small = { soiRadius: 130_000, surfaceScale: 1 };
    /* 130 000 - 100 000 = 30 000 m, under the scanner's 50 000 m. */
    expect(footprintAt(SEASAT, small, 31_000, EQUATOR)).toBeDefined();
  });
});

describe("the coverage grid", () => {
  it("starts uncovered and reads as nothing scanned", () => {
    const grid = new CoverageGrid();
    expect(grid.percent()).toBe(0);
    expect(grid.count()).toBe(0);
  });

  it("covers the box of cells around a point", () => {
    const grid = new CoverageGrid();
    grid.mark(lonCell(0), EQUATOR, { down: 3, up: 3, west: 3, east: 3 });
    expect(grid.count()).toBe(49);
    expect(grid.percent()).toBeCloseTo(49 / 360 / 180 * 100, 1);
  });

  it("wraps a box over the date line", () => {
    const grid = new CoverageGrid();
    grid.mark(0, EQUATOR, { down: 0, up: 0, west: 2, east: 0 });
    expect(grid.count()).toBe(3);
    const wrapped = grid.clone();
    expect(wrapped.count()).toBe(3);
  });

  it("mirrors a box over the pole onto the far side of the globe", () => {
    const grid = new CoverageGrid();
    /* Row 179 is the cell under the north pole; the two rows above it land on rows 179 and 178 of the opposite longitude. */
    grid.mark(0, GRID_HEIGHT - 1, { down: 0, up: 2, west: 0, east: 0 });
    expect(grid.count()).toBe(3);
    const cells: number[] = [];
    forEachFootprintCell(0, GRID_HEIGHT - 1, { down: 0, up: 2, west: 0, east: 0 }, (i) => cells.push(i));
    expect(cells).toEqual([0 * 180 + 179, 180 * 180 + 179, 180 * 180 + 178]);
  });

  it("weighs a polar cell for less than an equatorial one", () => {
    const equatorial = new CoverageGrid();
    equatorial.mark(0, EQUATOR, { down: 0, up: 0, west: 9, east: 0 });
    const polar = new CoverageGrid();
    polar.mark(0, 175, { down: 0, up: 0, west: 9, east: 0 });
    expect(equatorial.percent()).toBeGreaterThan(polar.percent());
  });

  it("is read from the mod's packed bits, one a cell with the first cell the most significant bit", () => {
    const bits = new Uint8Array((GRID_WIDTH * GRID_HEIGHT + 7) >> 3);
    bits[0] = 0b1000_0001;
    const grid = CoverageGrid.fromBits(bits);
    expect(grid.count()).toBe(2);
  });

  it("clones without sharing what a scan covers afterwards", () => {
    const grid = new CoverageGrid();
    const copy = grid.clone();
    copy.mark(0, EQUATOR, { down: 1, up: 1, west: 1, east: 1 });
    expect(grid.count()).toBe(0);
    expect(copy.count()).toBe(9);
  });
});

describe("the readout", () => {
  it("is 100 only when nothing is uncovered, and 99.9 until then", () => {
    expect(readoutOf(0)).toBe(100);
    expect(readoutOf(0.0001)).toBe(99.9);
  });

  it("is never below nothing, as the game's readout is not", () => {
    expect(readoutOf(1e9)).toBe(0);
  });
});

describe("the cells a footprint covers", () => {
  it("wraps a longitude over the date line", () => {
    expect(cellIndexOf(-2, 90)).toBe(358 * GRID_HEIGHT + 90);
    expect(cellIndexOf(361, 90)).toBe(1 * GRID_HEIGHT + 90);
  });

  it("reflects a latitude past a pole back, with the longitude half a turn round", () => {
    // One cell past the north pole's last row is the last row again, on the far side.
    expect(cellIndexOf(10, GRID_HEIGHT)).toBe(190 * GRID_HEIGHT + (GRID_HEIGHT - 1));
    expect(cellIndexOf(10, -1)).toBe(190 * GRID_HEIGHT + 1);
  });

  it("covers a box over the date line and the pole, cell by cell", () => {
    /*
     * Columns 355 to 359 and 0 to 4, rows 176 to 179 on each, and the two rows past the
     * pole on rows 179 and 178 of the column half a turn round: 40 cells and 20 more.
     */
    const expected = new Set<number>();
    for (const column of [355, 356, 357, 358, 359, 0, 1, 2, 3, 4]) {
      for (const row of [176, 177, 178, 179]) expected.add(column * 180 + row);
      const far = (column + 180) % 360;
      for (const row of [179, 178]) expected.add(far * 180 + row);
    }
    const box = { down: 2, up: 3, west: 4, east: 5 };
    const seen = new Set<number>();
    forEachFootprintCell(359, GRID_HEIGHT - 2, box, (i) => seen.add(i));
    expect([...seen].sort((a, b) => a - b)).toEqual([...expected].sort((a, b) => a - b));
    const grid = new CoverageGrid();
    grid.mark(359, GRID_HEIGHT - 2, box);
    expect(grid.count()).toBe(60);
  });
});
