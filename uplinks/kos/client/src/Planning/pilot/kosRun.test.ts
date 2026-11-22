import type { PilotLink, PilotPlanStep, PilotState } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import { bootStep } from "../pinned.js";
import {
  BOOT_FILE_STEP,
  KosRun,
  markOf,
  type ReviewAnswer,
  SCRIPT_STEP,
  type WireCommand,
} from "./kosRun.js";

const state = (t: number, step?: string): PilotState =>
  ({
    t,
    body: "Kerbin",
    bodyMu: 3.5316e12,
    bodyRadius: 600_000,
    status: "flying",
    stage: 2,
    stageResources: {},
    altitude: 100 + t * 50,
    ...(step ? { step } : {}),
  }) as unknown as PilotState;

const FULL: WireCommand = { throttle: 1, holdsThrottle: true, holdsSteering: false, steering: null };
const HALF: WireCommand = { ...FULL, throttle: 0.5 };

/** A stand-in for the game's kOS: answers each review from `decide`, which says where the scripts change their command. */
function link(decide: (states: { t: number; start?: unknown }[], call: number) => Partial<ReviewAnswer>) {
  const sent: Record<string, unknown>[] = [];
  let calls = 0;
  const l: PilotLink = {
    async send(message) {
      const m = message as Record<string, unknown>;
      sent.push(m);
      if (m.op === "open") return { session: 7 };
      if (m.op !== "review") return {};
      const states = m.states as { t: number }[];
      return { held: states.length, command: null, events: [], running: [], ...decide(states, calls++) };
    },
  };
  return { link: l, sent };
}

const boot: PilotPlanStep = { id: "boot", kind: BOOT_FILE_STEP, inputs: { files: "flight · boot/launch.ks" } };

describe("a predicted run flown by the craft's kOS", () => {
  it("opens a simulation and flies the boot file's first command, holding the plan while the script holds a control", async () => {
    const { link: l, sent } = link(() => ({
      held: 0,
      command: FULL,
      events: [{ t: 0, kind: "lock", text: "throttle", cpu: "flight", file: "1:/boot/launch.ks", line: 2 }],
    }));
    const run = new KosRun([boot], l);

    const command = await run.step(state(0));

    expect(sent.map((m) => m.op)).toEqual(["open", "review"]);
    expect(command).toMatchObject({ throttle: 1, leaves: ["attitude"], ahead: 1 });
    expect(run.reached.has("boot")).toBe(false);
  });

  it("sends the picked target to the simulation with whether it is a craft and its own orbit", async () => {
    const { link: l, sent } = link(() => ({ held: 0, command: FULL }));
    const run = new KosRun([boot], l);
    const orbit = { body: "Kerbin", sma: 700_000, ecc: 0, inc: 0, lan: 0, argPe: 0, apoapsis: 100_000, periapsis: 100_000, period: 1958 };
    const target = { name: "Station", kind: "vessel", position: [1, 2, 3], velocity: [0, 0, 0], distance: 3.7, orbit };

    await run.step({ ...state(0), target } as unknown as PilotState);

    const review = sent.find((m) => m.op === "review") as { states: { target?: unknown }[] };
    expect(review.states[0].target).toEqual({ name: "Station", kind: "vessel", position: [1, 2, 3], velocity: [0, 0, 0], orbit });
  });

  it("sends the plan's manoeuvre nodes to the simulation as they are at each step", async () => {
    const { link: l, sent } = link(() => ({ held: 0, command: FULL }));
    const run = new KosRun([boot], l);
    const node = { id: "node:a", at: 600, burnVector: [100, 0, 0], prograde: 100, normal: 0, radial: 0 };

    await run.step({ ...state(0), nodes: [node] } as unknown as PilotState);

    const review = sent.find((m) => m.op === "review") as { states: { nodes?: unknown }[] };
    expect(review.states[0].nodes).toEqual([node]);
  });

  it("moves the plan on when a script waits for a node a later burn of the plan makes", async () => {
    const ev = { t: 0.5, kind: "waits", text: "node", cpu: "flight", file: "1:/boot/launch.ks", line: 1 };
    const later: PilotPlanStep = { id: "node:a", kind: "burn", inputs: { at: 600, prograde: 10, normal: 0, radial: 0 } };
    for (const [plan, at] of [
      [[boot, later], 0.5],
      [[boot], undefined],
    ] as const) {
      const { link: l } = link(() => ({ held: 0, command: FULL, events: [ev] }));
      const run = new KosRun([...plan], l);
      await run.step(state(0));
      expect(run.reached.get("boot")).toBe(at);
    }
  });

  it("marks when a script starts to wait for a target or a manoeuvre node", () => {
    const ev = (text: string) => ({ t: 4, kind: "waits", text, cpu: "flight", file: "1:/rendezvous-craft.ks", line: 3 });
    expect(markOf(ev("target"))).toEqual({ t: 4, kind: "action", text: "rendezvous-craft.ks waits for a target" });
    expect(markOf(ev("node"))).toEqual({ t: 4, kind: "action", text: "rendezvous-craft.ks waits for a maneuver node" });
  });

  it("moves the plan on when the boot file lets go of every control, runs holding nothing or ends", async () => {
    const ev = (t: number, kind: string, text: string) => ({ t, kind, text, cpu: "flight", file: "1:/boot/launch.ks", line: 2 });
    for (const [events, at] of [
      [[ev(0, "lock", "throttle"), ev(7, "unlock", "throttle")], 7],
      [[ev(0.06, "idle", "holds nothing")], 0.06],
      [[ev(0, "lock", "throttle"), ev(9, "end", "program ended")], 9],
    ] as const) {
      const { link: l } = link(() => ({ held: 0, command: FULL, events: [...events] }));
      const run = new KosRun([boot], l);
      await run.step(state(0));
      expect(run.reached.get("boot")).toBe(at);
    }
  });

  it("answers a window at once, then flies the held steps again and the new command where the script changed it", async () => {
    let window: { t: number }[] = [];
    const { link: l } = link((states, call) => {
      if (call === 0) return { held: 0, command: FULL };
      window = states;
      return {
        held: 2,
        command: HALF,
        events: [{ t: states[2].t, kind: "error", text: "SHIP:PARTSNAMED is not in the prediction", cpu: "flight", file: "1:/boot/launch.ks", line: 4, gap: true }],
      };
    });
    const run = new KosRun([boot], l);
    await run.step(state(0));

    const provisional = [1, 2, 3, 4].map((i) => run.step(state(i * 0.02)));
    expect(provisional.every((c) => (c as { throttle: number }).throttle === 1)).toBe(true);
    expect(await run.review()).toEqual({ held: 2 });
    expect(window).toHaveLength(4);

    expect(run.step(state(0.02))).toMatchObject({ throttle: 1 });
    expect(run.cannotFollow).toBeUndefined();
    expect(run.step(state(0.04))).toMatchObject({ throttle: 1 });
    expect(run.cannotFollow).toBeUndefined();
    expect(run.step(state(0.06))).toMatchObject({ throttle: 0.5 });
    expect(run.cannotFollow).toBe("boot/launch.ks, line 4: SHIP:PARTSNAMED is not in the prediction");
    expect(run.error).toBeUndefined();
    expect(run.events.at(-1)).toMatchObject({ kind: "error", t: 0.06 });
  });

  it("starts a kOS script step's file at the first step the plan is in it, and again if the run goes back before it", async () => {
    const script: PilotPlanStep = { id: "k", kind: SCRIPT_STEP, inputs: { cpu: "flight", file: "rendezvous.ks", args: "Station, 2" } };
    const starts: unknown[] = [];
    const { link: l } = link((states, call) => {
      for (const s of states) if (s.start) starts.push(s.start);
      return call === 1 ? { held: 0, command: FULL } : {};
    });
    const run = new KosRun([boot, script], l);
    await run.step(state(0));

    run.step(state(1));
    run.step(state(2, "k"));
    await run.review();
    run.step(state(1));
    run.step(state(2, "k"));
    await run.review();

    expect(starts).toEqual([
      { cpu: "flight", file: "rendezvous.ks", args: ["Station", 2] },
      { cpu: "flight", file: "rendezvous.ks", args: ["Station", 2] },
    ]);
  });

  it("reaches a kOS script step when its own file ends on its CPU, not when the boot file does", async () => {
    const script: PilotPlanStep = { id: "k", kind: SCRIPT_STEP, inputs: { cpu: "flight", file: "circ.ks" } };
    const { link: l } = link((states, call) =>
      call === 1
        ? {
            held: 0,
            command: FULL,
            events: [
              { t: 4, kind: "end", text: "program ended", cpu: "flight", file: "/boot/launch.ks", line: 0 },
              { t: states[0].t, kind: "end", text: "program ended", cpu: "flight", file: "circ.ks", line: 0 },
            ],
          }
        : {},
    );
    const run = new KosRun([boot, script], l);
    await run.step(state(0));

    run.step(state(5, "k"));
    await run.review();
    run.step(state(5, "k"));

    expect(run.reached.get("k")).toBe(5);
    expect(run.finished).toBe(true);
  });
});

describe("a fault in the player's script", () => {
  it("stops that script as the game would, and the run flies on", async () => {
    const { link: l } = link(() => ({
      held: 0,
      command: FULL,
      events: [{ t: 3, kind: "error", text: "No target set", cpu: "flight", file: "1:/boot/launch.ks", line: 5 }],
    }));
    const run = new KosRun([boot], l);
    await run.step(state(0));
    expect(run.error).toBeUndefined();
    expect(run.cannotFollow).toBeUndefined();
    expect(run.reached.get("boot")).toBe(3);
    expect(run.events.at(-1)).toMatchObject({ kind: "error", text: "boot/launch.ks, line 5: No target set", ends: true });
  });
});

describe("what a script holds, for the Flight Plan's conflicts", () => {
  it("says on each take, release, end and stop what the script holds from then, by its file", async () => {
    const at = (t: number, kind: string, text: string) => ({ t, kind, text, cpu: "flight", file: "1:/boot/launch.ks", line: 2 });
    const { link: l } = link(() => ({
      held: 0,
      command: FULL,
      events: [at(0, "lock", "throttle"), at(0, "lock", "steering"), at(5, "unlock", "throttle"), at(9, "end", "program ended")],
    }));
    const run = new KosRun([boot], l);

    await run.step(state(0));

    expect(run.events.map((e) => [e.t, e.holds, e.source])).toEqual([
      [0, ["throttle"], "boot/launch.ks"],
      [0, ["throttle", "attitude"], "boot/launch.ks"],
      [5, ["attitude"], "boot/launch.ks"],
      [9, [], "boot/launch.ks"],
    ]);
    expect(run.events.at(-1)?.ends).toBe(true);
  });
});

describe("the boot files step", () => {
  it("names each CPU's boot file, as one step for one CPU or several", () => {
    const cpu = (tag: string | null, bootFile: string | null) => ({ partId: tag ?? "x", part: "CX-4181", tag, bootFile, capacity: 10_000, files: [] });

    expect(bootStep([cpu("flight", null)])).toEqual([]);
    expect(bootStep([cpu("flight", "boot/launch.ks"), cpu("probe", null)])).toEqual([
      expect.objectContaining({ kind: "kos.boot-file", inputs: { files: "flight · boot/launch.ks" }, reason: "Remove the boot file in kOS CPUs to remove this step" }),
    ]);
    expect(bootStep([cpu("flight", "boot/launch.ks"), cpu(null, "land.ks")])[0]).toMatchObject({
      kind: "kos.boot-files",
      inputs: { files: "flight · boot/launch.ks, No name tag · land.ks" },
      reason: "Remove the boot files in kOS CPUs to remove this step",
    });
  });
});

describe("the Timeline's marks of a script", () => {
  it("says what a script took, let go of and fired, by file, and leaves its prints out", () => {
    const e = (kind: string, text: string) => ({ t: 1, kind, text, cpu: "flight", file: "1:/boot/launch.ks", line: 3 });

    expect(markOf(e("lock", "throttle"))?.text).toBe("boot/launch.ks holds the throttle");
    expect(markOf(e("unlock", "steering"))).toMatchObject({ kind: "steer", text: "boot/launch.ks lets go of the steering" });
    expect(markOf(e("stage", "stage 1"))?.text).toBe("boot/launch.ks: stage");
    expect(markOf({ ...e("conflict", "throttle"), cpu: "flight,lander" })?.text).toBe("flight and lander both hold the throttle");
    expect(markOf(e("print", "hello"))).toBeUndefined();
  });
});
