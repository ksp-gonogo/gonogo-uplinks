import { Session } from "node:inspector/promises";
import type { PilotLink, PilotPlanStep, PilotState } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import { BOOT_FILE_STEP, KosRun } from "./kosRun.js";

/** The bytes `fn` allocates for each call, from the heap profiler's sampling, collected or not. Warmed first. */
async function bytesPerCall(fn: () => unknown, calls: number): Promise<number> {
  for (let i = 0; i < calls; i++) fn();
  const session = new Session();
  session.connect();
  await session.post("HeapProfiler.startSampling", {
    samplingInterval: 64,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  });
  for (let i = 0; i < calls; i++) fn();
  const { profile } = await session.post("HeapProfiler.stopSampling");
  session.disconnect();
  type Node = { selfSize: number; children: Node[] };
  const sum = (n: Node): number => n.selfSize + n.children.reduce((s, c) => s + sum(c), 0);
  return sum(profile.head as Node) / calls;
}

const link: PilotLink = {
  async send(message) {
    const m = message as Record<string, unknown>;
    if (m.op === "open") return { session: 7 };
    return { held: 1, command: null, events: [], running: [] };
  },
};

const boot: PilotPlanStep = { id: "boot", kind: BOOT_FILE_STEP, inputs: { boots: JSON.stringify([["flight", "boot/launch.ks"]]) } };

const state = (t: number): PilotState =>
  ({
    t,
    body: "Kerbin",
    bodyMu: 3.5316e12,
    bodyRadius: 600_000,
    status: "flying",
    stage: 2,
    stageResources: {},
    altitude: 100 + t * 50,
    apoapsis: 80_000,
    periapsis: 70_000,
    verticalSpeed: 10,
    surfaceSpeed: 200,
    orbitalSpeed: 2_200,
    latitude: 0,
    longitude: 0,
    mass: 10,
    availableThrust: 200,
    pressure: 0,
    dynamicPressure: 0,
    heading: 90,
    pitch: 45,
    position: [700_000, 0, 0],
    velocity: [0, 2_200, 0],
    surfaceVelocity: [0, 200, 0],
  }) as unknown as PilotState;

describe("what the kOS pilot keeps of each look", () => {
  it("builds each look's state as one object, with no copy of it", async () => {
    const run = new KosRun([boot], link);
    await run.step(state(0));
    const looks = Array.from({ length: 64 }, (_, i) => state(i * 0.02));
    let i = 0;
    const perLook = await bytesPerCall(() => {
      run.step(looks[i++ % looks.length]);
      if (i % 256 === 0) void run.review();
    }, 50_000);
    expect(perLook).toBeLessThan(1_200);
  });
});
