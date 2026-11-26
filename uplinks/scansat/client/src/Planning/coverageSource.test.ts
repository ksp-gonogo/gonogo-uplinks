import type { FlightSourceState, PilotState, WaitEndContext } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it, vi } from "vitest";
import { COVERED, type CoverageSourceSettings, scanCoverageSource } from "./coverageSource.js";
import { type PlaneAnswer, scanWaitEnd } from "./scanEnd.js";
import type { HeightAnswer } from "./terrain.js";

const MU = 3_531_600_000_000;
const RADIUS = 600_000;
const ORBIT = RADIUS + 100_000;
const SPEED = Math.sqrt(MU / ORBIT);
const PERIOD = 2 * Math.PI * Math.sqrt(ORBIT ** 3 / MU);
const SPIN = 21_600;
const DEG = 180 / Math.PI;
const SOI = 84_159_286;
const SCANNER = "device:101:SCANsat:0";
const LOW = COVERED(1);

const settings = (over: Partial<CoverageSourceSettings["scanners"][number]> = {}): CoverageSourceSettings => ({
  daylightCheck: true,
  homeRadius: RADIUS,
  bodies: { Kerbin: { radius: RADIUS, soiRadius: SOI } },
  scanners: [
    { device: SCANNER, types: 1, fov: 3.5, minAlt: 50_000, maxAlt: 500_000, bestAlt: 100_000, requireLight: false, ...over },
  ],
});

const blank = (): PlaneAnswer => ({ bits: btoa(String.fromCharCode(...new Uint8Array(8_100))) });
const level = (metres: number): HeightAnswer => {
  const cells = new Int16Array(720 * 360).fill(metres);
  const bytes = new Uint8Array(cells.buffer);
  let text = "";
  for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return { width: 720, height: 360, heights: btoa(text) };
};
const link = (plane: PlaneAnswer | Error = blank()) => ({
  send: vi.fn(async (message: unknown) => {
    if (typeof message === "object" && message !== null && "height" in message) return level(0);
    if (plane instanceof Error) throw plane;
    return plane;
  }),
});

/** A craft on a polar circular orbit, which crosses the equator at longitude 0 going north at t = 0. */
const placeAt = (t: number) => {
  const turn = (2 * Math.PI * t) / PERIOD;
  const position: [number, number, number] = [ORBIT * Math.cos(turn), 0, ORBIT * Math.sin(turn)];
  return {
    position,
    velocity: [-SPEED * Math.sin(turn), 0, SPEED * Math.cos(turn)] as [number, number, number],
    latitude: Math.asin(position[2] / ORBIT) * DEG,
    longitude: Math.atan2(position[1], position[0]) * DEG - (360 * t) / SPIN,
  };
};

const stateAt = (
  t: number,
  on: boolean | "unknown" = true,
  over: Partial<FlightSourceState> = {},
): FlightSourceState => {
  const p = placeAt(t);
  return {
    t,
    body: "Kerbin",
    altitude: 100_000,
    place: { latitude: p.latitude, longitude: p.longitude },
    up: [p.position[0] / ORBIT, p.position[1] / ORBIT, p.position[2] / ORBIT],
    on: (id) => (id === SCANNER && on !== "unknown" ? on : undefined),
    ...over,
  };
};

const begun = async (given = settings(), via: ReturnType<typeof link> | "none" = link()) => {
  const run = scanCoverageSource.begin(given, via === "none" ? undefined : via);
  await run.prepare?.("Kerbin");
  return run;
};

/** Flies the source to `until` in steps of `every` seconds and answers the percent it made in all. */
const gainedBy = (run: Awaited<ReturnType<typeof begun>>, until: number, every = 8, from = 0) => {
  let total = 0;
  run.step(stateAt(from), 0);
  for (let t = from + every; t <= until; t += every) total += (run.step(stateAt(t), every)[LOW] ?? 0) * every;
  return total;
};

describe("the coverage a scanner gains along a flight", () => {
  it("is made into the store of its scan type, in percent of the body a second", async () => {
    const run = await begun();
    const gained = gainedBy(run, 600);
    /* A swath a few degrees wide along a quarter of a polar orbit is a few tenths of a percent of the body. */
    expect(gained).toBeGreaterThan(0.2);
    expect(gained).toBeLessThan(5);
  });

  it("gains the same whatever the length of the steps it is asked at", async () => {
    const fine = gainedBy(await begun(), 600, 2);
    const coarse = gainedBy(await begun(), 600, 40);
    /* The cells a sample lands in differ by a few at the edges of the swath. */
    expect(coarse).toBeCloseTo(fine, 2);
  });

  it("gains nothing over ground the save already holds or it has already covered", async () => {
    const run = await begun();
    gainedBy(run, 600);
    expect(gainedBy(run, 600)).toBe(0);
    const full = { bits: btoa(String.fromCharCode(...new Uint8Array(8_100).fill(255))) };
    expect(gainedBy(await begun(settings(), link(full)), 600)).toBe(0);
  });

  it("gains nothing while the scanner is off or outside its heights", async () => {
    const off = await begun();
    off.step(stateAt(0, false), 0);
    expect(off.step(stateAt(8, false), 8)).toEqual({ [LOW]: 0 });
    const high = await begun();
    high.step(stateAt(0, true, { altitude: 600_000 }), 0);
    expect(high.step(stateAt(8, true, { altitude: 600_000 }), 8)).toEqual({ [LOW]: 0 });
  });

  it("is not known while the scanner's switch is not known", async () => {
    const run = await begun();
    run.step(stateAt(0, "unknown"), 0);
    expect(run.step(stateAt(8, "unknown"), 8)).toEqual({ [LOW]: null });
  });

  it("is not known where the craft is not placed and a scanner is on, and nothing where every scanner is off", async () => {
    const run = await begun();
    const unplaced = (on: boolean): FlightSourceState => ({
      t: 8,
      body: "Kerbin",
      altitude: 100_000,
      on: () => on,
    });
    expect(run.step(unplaced(true), 8)).toEqual({ [LOW]: null });
    expect(run.step(unplaced(false), 8)).toEqual({ [LOW]: 0 });
  });

  it("is not known where the body's coverage could not be read, or the body's figures are not known", async () => {
    const unread = await begun(settings(), link(new Error("no stream")));
    unread.step(stateAt(0), 0);
    expect(unread.step(stateAt(8), 8)).toEqual({ [LOW]: null });
    const unlinked = await begun(settings(), "none");
    expect(unlinked.step(stateAt(8), 8)).toEqual({ [LOW]: null });
    const noBody = await begun({ ...settings(), bodies: {} });
    expect(noBody.step(stateAt(8), 8)).toEqual({ [LOW]: null });
  });

  it("takes nothing on the night side for a scanner that needs light, and is not known where the star's place is not", async () => {
    const lit = await begun(settings({ requireLight: true }));
    lit.step(stateAt(0, true, { sunDirection: [1, 0, 0] }), 0);
    expect(lit.step(stateAt(8, true, { sunDirection: [1, 0, 0] }), 8)[LOW]).toBeGreaterThan(0);
    const dark = await begun(settings({ requireLight: true }));
    dark.step(stateAt(0, true, { sunDirection: [-1, 0, 0] }), 0);
    expect(dark.step(stateAt(8, true, { sunDirection: [-1, 0, 0] }), 8)).toEqual({ [LOW]: 0 });
    const unknown = await begun(settings({ requireLight: true }));
    expect(unknown.step(stateAt(8), 8)).toEqual({ [LOW]: null });
    /* With SCANsat's daylight check off no scanner needs light. */
    const unchecked = await begun({ ...settings({ requireLight: true }), daylightCheck: false });
    unchecked.step(stateAt(0), 0);
    expect(unchecked.step(stateAt(8), 8)[LOW]).toBeGreaterThan(0);
  });

  it("makes a store for each scan type a scanner takes", async () => {
    const run = await begun(settings({ types: 1 | 8 }));
    run.step(stateAt(0), 0);
    expect(Object.keys(run.step(stateAt(8), 8)).sort()).toEqual([COVERED(1), COVERED(8)].sort());
  });

  it("reaches a coverage when a scan step of the same scanner over the same orbit ends", async () => {
    const TARGET = 6;
    const context: WaitEndContext = {
      mu: MU,
      radius: RADIUS,
      soiRadius: SOI,
      rotationPeriod: SPIN,
      sunDirection: () => undefined,
      horizon: 72 * 3_600,
      coast: async (from, until) => ({
        kind: "path",
        points: Array.from({ length: Math.max(2, Math.ceil((until - from.t) / 10) + 1) }, (_, i) => {
          const t = from.t + ((until - from.t) * i) / (Math.max(2, Math.ceil((until - from.t) / 10) + 1) - 1);
          const p = placeAt(t);
          return { t, position: p.position, velocity: p.velocity };
        }),
      }),
    };
    const pilot = (t: number): PilotState =>
      ({
        t,
        body: "Kerbin",
        ...placeAt(t),
        apoapsis: 100_000,
        periapsis: 100_000,
        effects: [],
        devices: [{ id: SCANNER, partId: "101", label: "SeaSAT", on: true }],
      }) as unknown as PilotState;
    const step = scanWaitEnd.begin(
      { id: "scan", kind: "scansat.scan.altimetry-low", inputs: { body: "Kerbin", coverage: TARGET } },
      context,
      settings(),
      link(),
    );
    let ended = 0;
    for (let n = 0; n < 5_000; n++) {
      const answer = await step.step(pilot(ended));
      if (answer.done) break;
      ended += Math.min(answer.holdFor ?? 5, 5);
    }
    const run = await begun();
    let reached = 0;
    let total = 0;
    run.step(stateAt(0), 0);
    while (total < TARGET && reached < 20_000) {
      reached += 5;
      total += (run.step(stateAt(reached), 5)[LOW] ?? 0) * 5;
    }
    expect(ended).toBeGreaterThan(100);
    expect(Math.abs(reached - ended)).toBeLessThanOrEqual(15);
  });
});
