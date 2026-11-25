import type { PilotState, WaitEndContext } from "@ksp-gonogo/sitrep-sdk";
import { type PlaneAnswer, type ScannerRow, scanWaitEnd } from "./scanEnd.js";
import type { HeightAnswer } from "./terrain.js";

const MU = 3_531_600_000_000;
const RADIUS = 600_000;
const ORBIT = RADIUS + 100_000;
const SPEED = Math.sqrt(MU / ORBIT);
const PERIOD = 2 * Math.PI * Math.sqrt(ORBIT ** 3 / MU);
const SPIN = 21_600;
const DEG = 180 / Math.PI;

const SEASAT: ScannerRow = {
  types: 1,
  fov: 3.5,
  minAlt: 50_000,
  maxAlt: 500_000,
  bestAlt: 100_000,
  requireLight: false,
};

const blank = (): PlaneAnswer => ({
  bits: btoa(String.fromCharCode(...new Uint8Array(8_100))),
});

/** The provider's answer for the circular orbits these tests fly: the craft turning in the plane of its place and velocity, a point every ten seconds. */
const circleCoast: NonNullable<WaitEndContext["coast"]> = async (from, until) => {
  const r = Math.hypot(...from.position);
  const v = Math.hypot(...from.velocity);
  const count = Math.max(2, Math.ceil((until - from.t) / 10) + 1);
  const points = Array.from({ length: count }, (_, i) => {
    const t = from.t + ((until - from.t) * i) / (count - 1);
    const turn = (v / r) * (t - from.t);
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const mix = (i: 0 | 1 | 2) => c * from.position[i] + (s * r * from.velocity[i]) / v;
    const rate = (i: 0 | 1 | 2) => (-s * v * from.position[i]) / r + c * from.velocity[i];
    return {
      t,
      position: [mix(0), mix(1), mix(2)] as [number, number, number],
      velocity: [rate(0), rate(1), rate(2)] as [number, number, number],
    };
  });
  return { kind: "path", points };
};

const context = (sun?: [number, number, number]): WaitEndContext => ({
  mu: MU,
  radius: RADIUS,
  soiRadius: 84_159_286,
  rotationPeriod: SPIN,
  sunDirection: () => sun,
  horizon: 72 * 3_600,
  coast: circleCoast,
});

/** A craft on a polar circular orbit through the poles, which crosses the equator at x > 0 going north at t = 0. */
function stateAt(t: number, effects: string[] = []): PilotState {
  const turn = (2 * Math.PI * t) / PERIOD;
  const position: [number, number, number] = [
    ORBIT * Math.cos(turn),
    0,
    ORBIT * Math.sin(turn),
  ];
  const velocity: [number, number, number] = [
    -SPEED * Math.sin(turn),
    0,
    SPEED * Math.cos(turn),
  ];
  return {
    t,
    body: "Kerbin",
    position,
    velocity,
    apoapsis: 100_000,
    periapsis: 100_000,
    latitude: Math.asin(position[2] / ORBIT) * DEG,
    longitude: Math.atan2(position[1], position[0]) * DEG - (360 * t) / SPIN,
    effects,
  } as unknown as PilotState;
}

/** A grid of the same height everywhere, in the mod's Topic shape. */
const level = (metres: number): HeightAnswer => {
  const cells = new Int16Array(720 * 360).fill(metres);
  const bytes = new Uint8Array(cells.buffer);
  let text = "";
  for (let i = 0; i < bytes.length; i += 4096) text += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return { width: 720, height: 360, heights: btoa(text) };
};

const link = (answer: PlaneAnswer | Error = blank(), terrain: HeightAnswer | Error = level(0)) => ({
  send: vi.fn(async (message: unknown) => {
    const heights = typeof message === "object" && message !== null && "height" in message;
    const given = heights ? terrain : answer;
    if (given instanceof Error) throw given;
    return given;
  }),
});

const begin = (
  scanners: ScannerRow[],
  inputs: Record<string, number | string> = { body: "Kerbin", coverage: 20 },
  options: {
    sun?: [number, number, number];
    link?: ReturnType<typeof link>;
    daylightCheck?: boolean;
    homeRadius?: number;
  } = {},
) =>
  scanWaitEnd.begin(
    { id: "scan", kind: "scansat.scan.altimetry-low", inputs },
    context(options.sun),
    {
      scanners,
      daylightCheck: options.daylightCheck ?? true,
      homeRadius: options.homeRadius ?? 600_000,
    },
    options.link ?? link(),
  );

/** Asks the rule as the run would, until it says done or `limit` seconds pass, and answers when and the marks it made. */
async function drive(
  run: ReturnType<typeof begin>,
  limit = 20 * PERIOD,
  effectsAt: (t: number) => string[] = () => [],
) {
  const notes: { text: string; quantity?: { magnitude: number; unit: string } }[] = [];
  let t = 0;
  while (t < limit) {
    const answer = await run.step(stateAt(t, effectsAt(t)));
    for (const n of answer.notes ?? []) notes.push(n);
    if (answer.cannotEnd) return { cannotEnd: answer.cannotEnd, notes };
    if (answer.done) return { done: t, notes };
    t += answer.holdFor ?? 1;
  }
  return { notes };
}

describe("the scan step's end rule", () => {
  it("ends in the provider's own words when it refuses the coast", async () => {
    const run = scanWaitEnd.begin(
      { id: "scan", kind: "scansat.scan.altimetry-low", inputs: { body: "Kerbin", coverage: 20 } },
      {
        ...context(),
        coast: async () => ({ kind: "refused", refusal: "Principia's build is not available" }),
      },
      { scanners: [SEASAT], daylightCheck: true, homeRadius: 600_000 },
      link(),
    );
    await run.step(stateAt(0));
    const answer = await run.step(stateAt(60));
    expect(answer.cannotEnd).toBe("Principia's build is not available");
  });

  it("cannot end with no provider to ask", async () => {
    const { coast: _none, ...without } = context();
    const run = scanWaitEnd.begin(
      { id: "scan", kind: "scansat.scan.altimetry-low", inputs: { body: "Kerbin", coverage: 20 } },
      without,
      { scanners: [SEASAT], daylightCheck: true, homeRadius: 600_000 },
      link(),
    );
    await run.step(stateAt(0));
    const answer = await run.step(stateAt(60));
    expect(answer.cannotEnd).toBe("No propagation provider can say where the craft goes");
  });

  it("ends when a polar orbit has swept enough of the body", async () => {
    const result = await drive(begin([SEASAT]));
    expect(result.done).toBeDefined();
    /* One orbit sweeps a band 7 degrees wide round a great circle, about 6 % of the globe. */
    expect(result.done as number).toBeGreaterThan(1.5 * PERIOD);
    expect(result.done as number).toBeLessThan(5 * PERIOD);
  });

  it("notes each quarter of the way it passes, by the time it is passed", async () => {
    const result = await drive(begin([SEASAT], { body: "Kerbin", coverage: 40 }));
    expect(result.notes).toEqual([
      { t: expect.any(Number), text: "Scan reaches", quantity: { magnitude: 25, unit: "%" } },
    ]);
  });

  it("starts from the coverage the save already holds", async () => {
    const half = new Uint8Array(8_100);
    half.fill(0xff, 0, 4_050);
    const saved = { bits: btoa(String.fromCharCode(...half)) };
    const fromBlank = await drive(begin([SEASAT]));
    const fromHalf = await drive(begin([SEASAT], undefined, { link: link(saved) }));
    expect(fromHalf.done).toBe(0);
    expect(fromBlank.done as number).toBeGreaterThan(0);
  });

  it("reads the save's coverage and the body's terrain once each however many runs ask", async () => {
    const shared = link();
    await drive(begin([SEASAT], undefined, { link: shared }));
    await drive(begin([SEASAT], undefined, { link: shared }));
    expect(shared.send).toHaveBeenCalledTimes(2);
    expect(shared.send).toHaveBeenCalledWith({ plane: { body: "Kerbin", type: 1 } });
    expect(shared.send).toHaveBeenCalledWith({ height: { body: "Kerbin" } });
  });

  it("gains nothing while the craft cannot power its scanners", async () => {
    const result = await drive(begin([SEASAT]), 6 * PERIOD, () => ["no-scan"]);
    expect(result.done).toBeUndefined();
  });

  it("notes the moment the scanners stop for want of charge and the moment they restart", async () => {
    const off = (t: number) => (t >= 600 && t < 1_800 ? ["no-scan"] : []);
    const result = await drive(begin([SEASAT], { body: "Kerbin", coverage: 20 }), 3 * PERIOD, off);
    const texts = result.notes.map((n) => n.text);
    expect(texts).toContain("Scanners stop, no charge");
    expect(texts).toContain("Scanners restart");
    expect(texts.indexOf("Scanners stop, no charge")).toBeLessThan(texts.indexOf("Scanners restart"));
  });

  it("gains again when the power comes back", async () => {
    const off = (t: number) => (t < 2 * PERIOD ? ["no-scan"] : []);
    const delayed = await drive(begin([SEASAT]), 20 * PERIOD, off);
    const prompt = await drive(begin([SEASAT]));
    expect(delayed.done as number).toBeGreaterThan((prompt.done as number) + 1.5 * PERIOD);
  });

  it("takes data from a scanner that needs light only on the day side", async () => {
    const needsLight: ScannerRow = { ...SEASAT, requireLight: true };
    const lit = await drive(begin([needsLight], undefined, { sun: [1, 0, 0] }));
    const always = await drive(begin([SEASAT]));
    expect(lit.done as number).toBeGreaterThan(always.done as number);
  });

  it("takes data from a scanner that needs light at night when SCANsat's daylight check is off", async () => {
    const needsLight: ScannerRow = { ...SEASAT, requireLight: true };
    /* With the sun always behind the craft's side of the orbit the lit rule would starve it; the setting off lets it run as if it needed no light. */
    const checked = await drive(begin([needsLight], undefined, { sun: [-1, 0, 0] }), 8 * PERIOD);
    const unchecked = await drive(begin([needsLight], undefined, { sun: [-1, 0, 0], daylightCheck: false }), 8 * PERIOD);
    const always = await drive(begin([SEASAT]));
    expect(unchecked.done).toBe(always.done);
    expect((checked.done as number | undefined) ?? Infinity).toBeGreaterThan(unchecked.done as number);
  });

  it("needs no position of the star when the daylight check is off", async () => {
    const needsLight: ScannerRow = { ...SEASAT, requireLight: true };
    const result = await drive(begin([needsLight], undefined, { daylightCheck: false }));
    expect(result.done).toBeDefined();
  });

  it("widens the footprint against the game's home body radius, not a fixed 600 km", async () => {
    /* A home body half Kerbin's radius leaves a Kerbin-sized body unscaled; one as large as a body half as big again scales it by the square root of the ratio. */
    const small = await drive(begin([SEASAT], undefined, { homeRadius: 600_000 }));
    const large = await drive(begin([SEASAT], undefined, { homeRadius: 2_400_000 }));
    expect(large.done as number).toBeLessThan(small.done as number);
  });

  it("says why it cannot end when the home body's radius is not known", async () => {
    const result = await drive(begin([SEASAT], undefined, { homeRadius: 0 }));
    expect(result.cannotEnd).toBe("The home body's radius is not known");
  });

  it("takes nothing from a scanner whose heights the orbit is outside", async () => {
    const low: ScannerRow = { ...SEASAT, minAlt: 200_000, maxAlt: 300_000 };
    const result = await drive(begin([low]), 3 * PERIOD);
    expect(result.done).toBeUndefined();
  });

  it("only counts scanners that take the step's type", async () => {
    const other: ScannerRow = { ...SEASAT, types: 8 };
    const result = await drive(begin([other]));
    expect(result.cannotEnd).toBe("No low-resolution altimetry scanner on this craft");
  });

  it("counts a scanner that takes several types for each of them", async () => {
    const both: ScannerRow = { ...SEASAT, types: 1 | 8 };
    const result = await drive(begin([both]));
    expect(result.done).toBeDefined();
  });

  it("says why it cannot end when the craft is about another body", async () => {
    const result = await drive(begin([SEASAT], { body: "Mun", coverage: 20 }));
    expect(result.cannotEnd).toBe("The craft is about Kerbin, not Mun");
  });

  it("says why it cannot end when the save's coverage cannot be read", async () => {
    const result = await drive(
      begin([SEASAT], undefined, { link: link(new Error("SCANsat has published no coverage of Kerbin")) }),
    );
    expect(result.cannotEnd).toBe("SCANsat has published no coverage of Kerbin");
  });

  it("ends at the first cell the save does not hold when no coverage is asked for", async () => {
    const result = await drive(begin([SEASAT], { body: "Kerbin", coverage: 0 }));
    /* The scanner is inside its heights from the first sample, so the first new cell comes within one ask. */
    expect(result.done).toBeDefined();
    expect(result.done as number).toBeLessThanOrEqual(30);
  });

  it("does not end with no coverage asked for while the scanners take nothing", async () => {
    const off = () => ["no-scan"];
    const result = await drive(begin([SEASAT], { body: "Kerbin", coverage: 0 }), 3 * PERIOD, off);
    expect(result.done).toBeUndefined();
  });

  it("does not end with no coverage asked for when the save already holds every cell", async () => {
    const all = { bits: btoa(String.fromCharCode(...new Uint8Array(8_100).fill(0xff))) };
    const result = await drive(begin([SEASAT], { body: "Kerbin", coverage: 0 }, { link: link(all) }), 3 * PERIOD);
    expect(result.done).toBeUndefined();
  });

  it("says so at once when the orbit stays outside the heights of every scanner", async () => {
    const high: ScannerRow = { ...SEASAT, minAlt: 400_000, maxAlt: 900_000 };
    const result = await drive(begin([high], undefined));
    expect(result.cannotEnd).toBe(
      "The orbit of Kerbin stays outside the heights of every low-resolution altimetry scanner",
    );
  });

  it("refuses a target the game's readout never shows", async () => {
    const result = await drive(begin([SEASAT], { body: "Kerbin", coverage: 100 }));
    expect(result.cannotEnd).toBe("The target is above what SCANsat shows until every cell is covered");
  });

  it("asks again sooner as the target comes near", async () => {
    const run = begin([SEASAT], { body: "Kerbin", coverage: 20 });
    const first = await run.step(stateAt(0));
    expect(first.holdFor).toBe(60);
  });
});

describe("the scan step over rising ground", () => {
  const MUN_MU = 65_138_398_000;
  const MUN_RADIUS = 200_000;
  const MUN_SPIN = 138_984.38;
  const ORBIT_R = MUN_RADIUS + 2_500;
  const SPEED_M = Math.sqrt(MUN_MU / ORBIT_R);
  const PERIOD_M = 2 * Math.PI * Math.sqrt(ORBIT_R ** 3 / MUN_MU);

  /* The BTDT class of scanner: 1° from the ground up to 2 km. */
  const LOW: ScannerRow = { types: 1, fov: 1, minAlt: 0, maxAlt: 2_000, bestAlt: 0, requireLight: false };

  const mun = (t: number): PilotState => {
    const turn = (2 * Math.PI * t) / PERIOD_M;
    const position: [number, number, number] = [ORBIT_R * Math.cos(turn), 0, ORBIT_R * Math.sin(turn)];
    return {
      t,
      body: "Mun",
      position,
      velocity: [-SPEED_M * Math.sin(turn), 0, SPEED_M * Math.cos(turn)],
      apoapsis: 2_500,
      periapsis: 2_500,
      latitude: (Math.asin(position[2] / ORBIT_R) * 180) / Math.PI,
      longitude: Math.atan2(position[1], position[0]) * DEG - (360 * t) / MUN_SPIN,
      effects: [],
    } as unknown as PilotState;
  };

  const run = (terrain: HeightAnswer | Error, scanner: ScannerRow = LOW) =>
    scanWaitEnd.begin(
      { id: "scan", kind: "scansat.scan.altimetry-low", inputs: { body: "Mun", coverage: 5 } },
      { mu: MUN_MU, radius: MUN_RADIUS, soiRadius: 2_429_559, rotationPeriod: MUN_SPIN, sunDirection: () => undefined, horizon: 72 * 3_600, coast: circleCoast },
      { scanners: [scanner], daylightCheck: true, homeRadius: 600_000 },
      link(blank(), terrain),
    );

  async function finishes(
    terrain: HeightAnswer | Error,
    scanner: ScannerRow = LOW,
  ): Promise<{ done?: number; notes: string[]; cannotEnd?: string }> {
    const r = run(terrain, scanner);
    const notes: string[] = [];
    for (let t = 0; t < 10 * PERIOD_M; ) {
      const answer = await r.step(mun(t));
      for (const n of answer.notes ?? []) notes.push(n.text);
      if (answer.done) return { done: t, notes };
      if (answer.cannotEnd) return { cannotEnd: answer.cannotEnd, notes };
      t += answer.holdFor ?? 1;
    }
    return { notes };
  }

  it("takes nothing at 2.5 km over flat ground when the scanner stops at 2 km, and says the orbit is outside its heights", async () => {
    const result = await finishes(level(0));
    expect(result.done).toBeUndefined();
    expect(result.cannotEnd).toBe(
      "The orbit of Mun stays outside the heights of every low-resolution altimetry scanner",
    );
  });

  it("takes data over ground that rises to put the craft inside the scanner's heights", async () => {
    /* 2 500 m over the datum less 1 000 m of ground is 1 500 m above the ground. */
    expect((await finishes(level(1_000))).done).toBeDefined();
  });

  it("measures from the sea surface over an ocean floor, which is no nearer", async () => {
    expect((await finishes(level(-500))).done).toBeUndefined();
  });

  it("falls back to the datum and says so when the terrain cannot be read", async () => {
    const result = await finishes(new Error("SCANsat has published no terrain of Mun"), { ...LOW, maxAlt: 3_000 });
    expect(result.done).toBeDefined();
    expect(result.notes).toContain("Terrain not known, scanner heights are taken from the datum");
  });
});
