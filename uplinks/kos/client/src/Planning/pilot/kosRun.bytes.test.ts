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
