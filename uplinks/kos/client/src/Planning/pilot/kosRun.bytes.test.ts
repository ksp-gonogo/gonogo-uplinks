import type { PilotLink, PilotState } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import { BOOT_FILE_STEP, KosRun } from "./kosRun.js";

/* A craft held on Kerbin's pad, turning with the planet, as the prediction flies it a tick at a time. */
const KERBIN_DAY = 21549.425183089825;
const R = 600_072;
const padState = (t: number): PilotState => {
  const a = -1.2985 + (2 * Math.PI * t) / KERBIN_DAY;
  const v = (2 * Math.PI * R) / KERBIN_DAY;
  return {
    t,
    body: "Kerbin",
    bodyMu: 3531599999999.9995,
    bodyRadius: 600_000,
    rotationPeriod: KERBIN_DAY,
    altitude: 72.14430487446953,
    apoapsis: 72.14430487446953,
    periapsis: -598435.3023633684,
    timeToApoapsis: 0,
    timeToPeriapsis: 275.8168279460381,
    verticalSpeed: 0,
    surfaceSpeed: 0,
    orbitalSpeed: 174.96332370508077,
    latitude: -0.09720777153124645,
    longitude: -74.55768051024455,
    mass: 8.640842970368908,
    availableThrust: 0,
    pressure: 100.23223410887186,
    dynamicPressure: 0,
    heading: 90,
    pitch: 90,
    stage: 3,
    stageResources: {},
    status: "prelaunch",
    position: [R * Math.cos(a), R * Math.sin(a), -1018.0793143503837],
    velocity: [-v * Math.sin(a), v * Math.cos(a), 0],
    surfaceVelocity: [0, 0, 0],
  } as unknown as PilotState;
};

/** A stand-in for the game's kOS whose script waits the whole flight holding nothing, counting the bytes each request puts on the wire. */
function game() {
  let bytes = 0;
  let reviews = 0;
  const link: PilotLink = {
    async send(message) {
      /* The relay sends the message as a JSON string inside the command's own JSON. */
      bytes += JSON.stringify(JSON.stringify(message)).length;
      const m = message as { op: string; states?: unknown[]; ticks?: [number, number, number][] };
      if (m.op === "open") return { session: 1, packs: true };
      reviews++;
      const held = m.ticks ? m.ticks.reduce((n, [, , count]) => n + count, 0) : (m.states?.length ?? 0);
      return { held, command: null, events: [], running: ["flight"] };
    },
  };
  return { link, sent: () => ({ bytes, reviews }) };
}

/** A stand-in whose scripts stop every review a tick short of its end, keeping each review it is sent. */
function stopsShort(wholes: boolean) {
  const reviews: { whole?: boolean; states: Record<string, unknown>[] }[] = [];
  const link: PilotLink = {
    async send(message) {
      const m = message as { op: string; whole?: boolean; states: Record<string, unknown>[]; ticks: [number, number, number][] };
      if (m.op === "open") return { session: 1, packs: true, wholes };
      reviews.push(m);
      const held = m.ticks.reduce((n, [, , count]) => n + count, 0) - 1;
      return { held, command: { throttle: 0 }, events: [], running: ["flight"] };
    },
  };
  return { link, reviews };
}

/* Flies one run as the prediction does: a step every 0.02 s, and a review once the look-ahead the last answer gave has been flown. */
async function fly(link: PilotLink, seconds: number) {
  const run = new KosRun([{ id: "boot", kind: BOOT_FILE_STEP, inputs: { boots: JSON.stringify([["", "boot/baseline.ks"]]) } }], link);
  let windowFrom: number | undefined;
  let ahead = 0;
  for (let i = 0; i * 0.02 <= seconds; i++) {
    const t = i * 0.02;
    if (windowFrom !== undefined && t - windowFrom >= ahead) {
      await run.review();
      windowFrom = undefined;
    }
    const command = await run.step(padState(t));
    if (windowFrom === undefined && command.ahead) {
      windowFrom = t;
      ahead = command.ahead;
    }
  }
  await run.review();
}

describe("the first key state of a review after one the scripts stopped short", () => {
  it("is sent whole, and said to be, to a simulation that takes it so", async () => {
    const { link, reviews } = stopsShort(true);

    await fly(link, 20);

    expect(reviews.length).toBeGreaterThan(3);
    /* The run's first tick is asked about alone and its key is read, so the review after it builds on that key. */
    expect(reviews[1]).not.toHaveProperty("whole");
    for (const review of reviews.slice(2)) {
      expect(review.whole).toBe(true);
      expect(review.states[0]).toMatchObject({ body: "Kerbin", stage: 3, status: "PRELAUNCH" });
    }
  });

  it("builds on the last key sent for a simulation that does not", async () => {
    const { link, reviews } = stopsShort(false);

    await fly(link, 20);

    expect(reviews.length).toBeGreaterThan(2);
    expect(reviews[0].states[0]).toMatchObject({ body: "Kerbin" });
    for (const review of reviews) expect(review).not.toHaveProperty("whole");
    for (const review of reviews.slice(1)) expect(review.states[0]).not.toHaveProperty("body");
  });
});

describe("the bytes a predicted run sends the kOS simulation", () => {
  it("stays small for an hour held on the pad, where whole states sent about 138 MB", async () => {
    const { link, sent } = game();

    await fly(link, 3600);

    const { bytes, reviews } = sent();
    expect(reviews).toBeGreaterThan(50);
    /* A prediction flies 97 runs, so this keeps one under 10 MB. */
    expect(bytes).toBeLessThan(100_000);
  });
});

describe("the numbers of a review sent to the kOS simulation", () => {
  /* Opens a run with what a simulation says of itself, and gives the review of a climb no straight line fits. */
  async function climbSent(says: Record<string, unknown>) {
    let review: Record<string, unknown> = {};
    const run = new KosRun([{ id: "boot", kind: BOOT_FILE_STEP, inputs: { boots: JSON.stringify([["", "boot/a.ks"]]) } }], {
      async send(message) {
        const m = message as Record<string, unknown>;
        if (m.op === "open") return { session: 1, packs: true, ...says };
        review = m;
        return { held: 0, command: { throttle: 0 }, events: [], running: ["flight"] };
      },
    });
    for (let i = 0; i < 50; i++) await run.step({ ...padState(i * 0.02), altitude: 72 + i * i });
    await run.review();
    return review;
  }

  it("go as columns to a simulation that says it takes them", async () => {
    const review = await climbSent({ columns: true });
    expect((review.columns as { field: string }[]).map((c) => c.field)).toContain("altitude");
  });

  /* The coordinates of each key state that has them, which the pad's turn keeps off the 2^-20 grid until they are rounded. */
  const times = (review: Record<string, unknown>) =>
    (review.states as Record<string, unknown>[]).flatMap((s) => (Array.isArray(s.position) ? (s.position as number[]) : []));
  const onGrid = (t: number) => t * 2 ** 20 === Math.round(t * 2 ** 20);

  it("are rounded to the power of two a simulation says it takes", async () => {
    const found = times(await climbSent({ columns: false, rounding: 20 }));
    expect(found.length).toBeGreaterThan(1);
    expect(found.every(onGrid)).toBe(true);
  });

  it("go as they flew to a simulation that does not say it takes them rounded", async () => {
    const found = times(await climbSent({ columns: false }));
    expect(found.length).toBeGreaterThan(1);
    expect(found.some((t) => !onGrid(t))).toBe(true);
  });

  it("go as they flew when the rounding said is not a whole number", async () => {
    const found = times(await climbSent({ columns: false, rounding: "20" }));
    expect(found.some((t) => !onGrid(t))).toBe(true);
  });

  it("stay in the key states for one that does not", async () => {
    const review = await climbSent({});
    expect(review).not.toHaveProperty("columns");
    expect((review.states as Record<string, unknown>[])[9]).toHaveProperty("altitude");
  });
});
