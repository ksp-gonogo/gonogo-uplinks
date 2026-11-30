import type { CommandResult, PilotPlanStep, PilotState } from "@ksp-gonogo/sitrep-sdk";
import {
  createTestTelemetryClient,
  setActiveTelemetryClientForTests,
  StubTransport,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it } from "vitest";
import "../uplink.js";
import { BOOT_FILE_STEP, KosRun } from "./pilot/kosRun.js";
import { relay } from "./relay.js";

const boot: PilotPlanStep = { id: "boot", kind: BOOT_FILE_STEP, inputs: { boots: JSON.stringify([["flight", "boot/launch.ks"]]) } };
const state = { t: 0, body: "Kerbin", status: "prelaunch", stage: 0, stageResources: {} } as unknown as PilotState;

/** A game whose stream refuses every `kos.sim` with this result. */
function refusingGame(result: CommandResult) {
  const transport = new StubTransport();
  transport.setCommandHandler((command) => (command === "kos.sim" ? result : { success: true }));
  setActiveTelemetryClientForTests(createTestTelemetryClient(transport));
}

afterEach(() => setActiveTelemetryClientForTests(undefined));

describe("a predicted run whose kOS simulation the game refuses", () => {
  it("goes on with the kOS steps not known, saying kOS is not researched", async () => {
    refusingGame({ success: false, errorCode: "notUnlocked" });
    const run = new KosRun([boot], { send: relay });

    const command = await run.step(state);

    expect(command).toMatchObject({ throttle: 0 });
    expect(run.cannotFollow).toBe("kOS is not researched in this save, so its steps are not predicted");
  });

  it("says why in the game's own words, never the refusal's bare code", async () => {
    refusingGame({ success: false, errorCode: "wrongState", reason: "kos.notInEditor", detail: "the game is not in the VAB or SPH" });
    const run = new KosRun([boot], { send: relay });

    await run.step(state);

    expect(run.cannotFollow).toBe("kOS refused the simulation: the game is not in the VAB or SPH");
  });

  it("says why in the refusal's sentence when the game gave no words of its own", async () => {
    refusingGame({ success: false, errorCode: "wrongState", reason: "kos.notInEditor" });
    const run = new KosRun([boot], { send: relay });

    await run.step(state);

    expect(run.cannotFollow).toBe("kOS refused the simulation: files are chosen for a CPU only in the VAB or SPH");
  });
});
