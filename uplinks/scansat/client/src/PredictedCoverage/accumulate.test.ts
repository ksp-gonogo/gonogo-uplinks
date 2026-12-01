import { GRID_HEIGHT, GRID_WIDTH, latCell, lonCell, surfaceScaleOf } from "../Planning/scanModel.js";
import { claimedRuns } from "../Planning/scanSpans.js";
import {
  accumulateHeat,
  accumulateHeatAsync,
  HELD,
  type HeatScanner,
  inLight,
  type PredictedRun,
  type RunSample,
} from "./accumulate.js";

const KERBIN = { soiRadius: 84_159_286, surfaceScale: surfaceScaleOf(600_000, 600_000) };
/** Takes data from 20 to 250 km, its full field of 3 degrees from 70 km up. Needs light. */
const MULTISPECTRAL: HeatScanner = {
  id: "ms-1",
  types: 12,
  fov: 3,
  minAlt: 20_000,
  maxAlt: 250_000,
  bestAlt: 70_000,
  requireLight: true,
};
/** Takes data from 50 to 500 km, its full field of 3.5 degrees from 100 km up. Day and night. */
const RADAR: HeatScanner = {
  id: "r-eo-1",
  types: 1,
  fov: 3.5,
  minAlt: 50_000,
  maxAlt: 500_000,
  bestAlt: 100_000,
  requireLight: false,
};
const SUN_OVER_GREENWICH = () => ({ latitude: 0, longitude: 0 });
const cell = (lon: number, lat: number) => lonCell(lon) * GRID_HEIGHT + latCell(lat);

/** A craft going due east along the equator at one height, a sample every 10 degrees from `from` to `to`. */
const east = (from: number, to: number, altitude: number): RunSample[] => {
  const out: RunSample[] = [];
  for (let lon = from; lon <= to; lon += 10)
    out.push({ ut: lon * 10, latitude: 0, longitude: lon, altitude });
  return out;
};
const run = (weight: number, samples: RunSample[]): PredictedRun => ({ weight, samples });
const input = (runs: PredictedRun[], scanners: HeatScanner[], extra = {}) => ({
  runs,
  scanners,
  body: KERBIN,
  daylightCheck: true,
  coverage: { 1: new Uint8Array(GRID_WIDTH * GRID_HEIGHT), 4: new Uint8Array(GRID_WIDTH * GRID_HEIGHT), 8: new Uint8Array(GRID_WIDTH * GRID_HEIGHT) },
  ...extra,
});

describe("the share of the runs that cover a cell", () => {
  it("is 1 for a cell every run covers and 0 away from the track", () => {
    const [heat] = accumulateHeat(input([run(0.5, east(0, 50, 120_000)), run(0.5, east(0, 50, 120_000))], [RADAR]));
    expect(heat?.strong[cell(25, 0)]).toBeCloseTo(1, 5);
    expect(heat?.strong[cell(25, 20)]).toBe(0);
    expect(heat?.weak[cell(25, 0)]).toBe(0);
  });

  it("is each run's weight as a share of the total where only some runs cover a cell", () => {
    const runs = [run(3, east(0, 50, 120_000)), run(1, east(0, 50, 120_000).map((s) => ({ ...s, latitude: 20 })))];
    const [heat] = accumulateHeat(input(runs, [RADAR]));
    expect(heat?.strong[cell(25, 0)]).toBeCloseTo(0.75, 5);
    expect(heat?.strong[cell(25, 20)]).toBeCloseTo(0.25, 5);
  });

  it("counts a run once however often it passes over a cell", () => {
    const twice = [...east(0, 50, 120_000), ...east(0, 50, 120_000).map((s) => ({ ...s, ut: s.ut + 1_000 }))];
    const [heat] = accumulateHeat(input([run(1, twice)], [RADAR]));
    expect(heat?.strong[cell(25, 0)]).toBeCloseTo(1, 5);
  });
});

describe("the two strengths", () => {
  it("count a run below the scanner's best height as weak and one at or above it as strong", () => {
    const [heat] = accumulateHeat(input([run(1, east(0, 50, 60_000))], [RADAR]));
    expect(heat?.weak[cell(25, 0)]).toBeCloseTo(1, 5);
    expect(heat?.strong[cell(25, 0)]).toBe(0);
    const [high] = accumulateHeat(input([run(1, east(0, 50, 100_000))], [RADAR]));
    expect(high?.strong[cell(25, 0)]).toBeCloseTo(1, 5);
  });

  it("leave a run outside the scanner's heights uncounted", () => {
    const [heat] = accumulateHeat(input([run(1, east(0, 50, 10_000))], [RADAR]));
    expect(heat?.weak[cell(25, 0)]).toBe(0);
    expect(heat?.strong[cell(25, 0)]).toBe(0);
  });
});

describe("the width of a swath", () => {
  it("is SCANsat's own box: 3 cells each side at the best height at the equator", () => {
    const [heat] = accumulateHeat(input([run(1, east(0, 50, 100_000))], [RADAR]));
    expect(heat?.strong[cell(25, 3)]).toBeCloseTo(1, 5);
    expect(heat?.strong[cell(25, 5)]).toBe(0);
  });

  it("wraps over the date line", () => {
    const [heat] = accumulateHeat(input([run(1, east(170, 190, 100_000).map((s) => ({ ...s, longitude: s.longitude > 180 ? s.longitude - 360 : s.longitude })))], [RADAR]));
    expect(heat?.strong[cell(-175, 0)]).toBeCloseTo(1, 5);
    expect(heat?.strong[cell(175, 0)]).toBeCloseTo(1, 5);
  });
});

describe("the daylight rule", () => {
  it("holds a scanner that needs light to the stretch of the track in daylight", () => {
    // The sun is over longitude 0, so longitudes within 90 degrees of it are in the light.
    const [heat] = accumulateHeat(input([run(1, east(-170, 170, 120_000))], [MULTISPECTRAL], { subsolarAt: SUN_OVER_GREENWICH }));
    expect(heat?.strong[cell(0, 0)]).toBeCloseTo(1, 5);
    expect(heat?.strong[cell(80, 0)]).toBeCloseTo(1, 5);
    expect(heat?.strong[cell(120, 0)]).toBe(0);
    expect(heat?.strong[cell(-120, 0)]).toBe(0);
  });

  it("does not hold a scanner to the light when SCANsat's daylight check is off", () => {
    const [heat] = accumulateHeat(input([run(1, east(-170, 170, 120_000))], [MULTISPECTRAL], { daylightCheck: false, subsolarAt: SUN_OVER_GREENWICH }));
    expect(heat?.strong[cell(150, 0)]).toBeCloseTo(1, 5);
  });

  it("leaves a scanner that needs light unaccumulated when the sun's place is asked for and not known", async () => {
    const noSun = { subsolarAt: () => undefined };
    const [heat] = accumulateHeat(input([run(1, east(0, 50, 120_000))], [MULTISPECTRAL], noSun));
    expect(heat?.lightKnown).toBe(false);
    expect(heat?.strong.some((v) => v > 0)).toBe(false);
    const [later] = (await accumulateHeatAsync(input([run(1, east(0, 50, 120_000))], [MULTISPECTRAL], noSun))) ?? [];
    expect(later?.lightKnown).toBe(false);
  });

  it("leaves a scanner that needs light unaccumulated with no sun given, and says so", () => {
    const [heat] = accumulateHeat(input([run(1, east(0, 50, 120_000))], [MULTISPECTRAL]));
    expect(heat?.lightKnown).toBe(false);
    expect(heat?.strong.some((v) => v > 0)).toBe(false);
  });

  it("calls a point dark when it is more than a quarter turn from the sun", () => {
    expect(inLight(0, 80, { latitude: 0, longitude: 0 })).toBe(true);
    expect(inLight(0, 100, { latitude: 0, longitude: 0 })).toBe(false);
    expect(inLight(80, 0, { latitude: 0, longitude: 0 })).toBe(true);
  });
});

describe("what the save already holds", () => {
  const types = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
  types[cell(25, 0)] = 1;

  it("marks a cell held when the save holds every type the scanner takes", () => {
    const [heat] = accumulateHeat(input([run(1, east(0, 50, 120_000))], [RADAR], { coverage: { 1: types } }));
    expect(heat?.held[cell(25, 0)]).toBe(HELD.yes);
    expect(heat?.held[cell(25, 5)]).toBe(HELD.no);
  });

  it("needs every type: a scanner of two types is not held where only one is", () => {
    const [heat] = accumulateHeat(input([run(1, east(0, 50, 120_000))], [MULTISPECTRAL], { subsolarAt: SUN_OVER_GREENWICH, coverage: { 4: types, 8: new Uint8Array(GRID_WIDTH * GRID_HEIGHT) } }));
    expect(heat?.held[cell(25, 0)]).toBe(HELD.no);
  });

  it("reads a type the save has not published as not known, never as none", () => {
    const [heat] = accumulateHeat(input([run(1, east(0, 50, 120_000))], [RADAR], { coverage: {} }));
    expect(heat?.held.every((v) => v === HELD.unknown)).toBe(true);
  });

  it("reads a blank save as none held", () => {
    const [heat] = accumulateHeat(input([run(1, east(0, 50, 120_000))], [RADAR]));
    expect(heat?.held.every((v) => v === HELD.no)).toBe(true);
  });
});

describe("the same answer in pieces", () => {
  it("gives what the whole pass gives, and stops when told to", async () => {
    const runs = Array.from({ length: 9 }, (_, i) => run(1, east(0, 50, 100_000).map((s) => ({ ...s, latitude: i }))));
    const whole = accumulateHeat(input(runs, [RADAR]));
    const pieces = await accumulateHeatAsync(input(runs, [RADAR]), { runsPerTurn: 2 });
    expect(pieces?.[0]?.strong).toEqual(whole[0]?.strong);
    const controller = new AbortController();
    controller.abort();
    expect(await accumulateHeatAsync(input(runs, [RADAR]), { signal: controller.signal, runsPerTurn: 1 })).toBeUndefined();
  });
});

describe("the types the mod publishes a mask for", () => {
  it("reads a scanner with a visual type by the types that have a mask, so the visual one does not make it unknown", () => {
    const biome = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
    biome[cell(25, 0)] = 1;
    const [heat] = accumulateHeat(input([run(1, east(0, 50, 120_000))], [MULTISPECTRAL], { subsolarAt: SUN_OVER_GREENWICH, coverage: { 8: biome } }));
    expect(heat?.held[cell(25, 0)]).toBe(HELD.yes);
    expect(heat?.held[cell(25, 5)]).toBe(HELD.no);
  });

  it("leaves a scanner that takes only unpublished types not known", () => {
    const visualOnly: HeatScanner = { ...MULTISPECTRAL, id: "visual", types: 4 };
    const [heat] = accumulateHeat(input([run(1, east(0, 50, 120_000))], [visualOnly], { subsolarAt: SUN_OVER_GREENWICH, coverage: {} }));
    expect(heat?.held.every((v) => v === HELD.unknown)).toBe(true);
  });
});

describe("the heat of a scanner that stops itself in the middle of a scan step", () => {
  it("covers the cells of the stretch the device is on and none of the cells it flew over after", () => {
    const samples = east(0, 90, 120_000);
    const [steppedOn] = claimedRuns(
      [
        {
          weight: 1,
          samples,
          steps: [{ id: "s", kind: "scansat.scan.altimetry-low", fromUt: 0, toUt: 1_000 }],
          devices: [{ id: "d", label: "Radar", on: [{ fromUt: 0, toUt: 450 }] }],
        },
      ],
      1,
      "d",
    );
    const [heat] = accumulateHeat(input([run(1, (steppedOn?.samples ?? []) as RunSample[])], [RADAR]));
    /* Longitude 40 is flown at ut 400, with the device on; longitude 70 at ut 700, after it stopped. */
    expect(heat?.strong[cell(40, 0)]).toBeGreaterThan(0.9);
    expect(heat?.strong[cell(70, 0)]).toBe(0);
    expect(heat?.weak[cell(70, 0)]).toBe(0);
  });
});

describe("a run whose steps are not known", () => {
  it("is held apart from the cells the other runs claim, over the cells its track reaches", () => {
    const [heat] = accumulateHeat(
      input(
        [run(0.5, east(0, 50, 120_000)), { weight: 0.5, samples: [], maybe: east(0, 50, 120_000) }],
        [RADAR],
      ),
    );
    expect(heat?.strong[cell(25, 0)]).toBeCloseTo(0.5, 5);
    expect(heat?.maybe[cell(25, 0)]).toBeCloseTo(0.5, 5);
    expect(heat?.maybe[cell(25, 20)]).toBe(0);
  });

  it("leaves a run that states its steps and never scans claiming nothing, with nothing unknown", () => {
    const [heat] = accumulateHeat(input([run(1, [])], [RADAR]));
    expect(heat?.strong.every((v) => v === 0)).toBe(true);
    expect(heat?.maybe.every((v) => v === 0)).toBe(true);
  });
});
