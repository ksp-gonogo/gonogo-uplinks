import type { PilotLink, PilotPlanStep, PilotState } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import { cpuStates } from "../cpuStates.js";
import { bootStep } from "../pinned.js";
import {
  ACTION_GROUP_STEP,
  BOOT_FILE_STEP,
  BOOT_FILES_STEP,
  KosRun,
  kosPilot,
  markOf,
  NOT_IN_FLIGHT,
  noCpuText,
  type ReviewAnswer,
  SCRIPT_STEP,
  STAGING_STEPS,
  WAIT_SCRIPT_STEP,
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
const NONE_HELD: WireCommand = { throttle: 0, holdsThrottle: false, holdsSteering: false, steering: null };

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

const boot: PilotPlanStep = { id: "boot", kind: BOOT_FILE_STEP, inputs: { boots: JSON.stringify([["flight", "boot/launch.ks"]]) } };

describe("a predicted run flown by the craft's kOS", () => {
  it("claims no state for a script step's CPU where the game refuses the simulation outside the VAB and SPH", async () => {
    const refused = "kOS refused the simulation: the game is not in the VAB or SPH";
    const run = new KosRun(
      [{ id: "s", kind: SCRIPT_STEP, inputs: { cpu: "flight", file: "node.ks" } }],
      { send: () => Promise.reject(new Error(refused)) },
    );

    for (const t of [0, 1, 2]) await run.step(state(t, "s"));

    expect(run.cannotFollow).toBe(refused);
    expect(run.reached.has("s")).toBe(false);
    expect(cpuStates(run.events.map((e) => ({ ...e, ut: e.t })), 100).get("flight")).toBeUndefined();
  });

  it("opens a simulation and flies the boot file's first command", async () => {
    const { link: l, sent } = link(() => ({
      held: 0,
      command: FULL,
      events: [{ t: 0, kind: "lock", text: "throttle", cpu: "flight", file: "1:/boot/launch.ks", line: 2 }],
    }));
    const run = new KosRun([boot], l);

    const command = await run.step(state(0));

    expect(sent.map((m) => m.op)).toEqual(["open", "review"]);
    expect(command).toMatchObject({ throttle: 1, leaves: ["attitude"], ahead: 1 });
    expect(run.reached.get("boot")).toBe(0);
  });

  it("sends the whole craft's resources, its thrust, dry mass and height over the ground where the prediction gives them", async () => {
    const given = {
      ...state(0),
      craftResources: { LiquidFuel: 180, SolidFuel: 37.5 },
      thrust: 167.5,
      dryMass: 1.25,
      heightAboveGround: 12.5,
    } as PilotState;
    for (const [s, sends] of [
      [given, true],
      [state(0), false],
    ] as const) {
      const { link: l, sent } = link(() => ({ held: 0, command: FULL }));
      await new KosRun([boot], l).step(s);
      const [first] = (sent.find((m) => m.op === "review")?.states ?? []) as Record<string, unknown>[];
      if (sends) expect(first).toMatchObject({ craftResources: { LiquidFuel: 180, SolidFuel: 37.5 }, thrust: 167.5, dryMass: 1.25, radar: 12.5 });
      else for (const field of ["craftResources", "thrust", "dryMass", "radar"]) expect(first).not.toHaveProperty(field);
    }
  });

  it("sends the craft's orbit, wet mass, the Δv of each stage and every part where the prediction gives them", async () => {
    const orbit = { sma: 700_000, ecc: 0.01, inc: 0, lan: 0, argPe: 0, trueAnomaly: 10, meanAnomaly: 9, period: 1958 };
    const stageDeltaV = [{ stage: 2, vacuum: 900, current: 850, seaLevel: 800, duration: 30 }];
    const parts = [
      {
        id: "1",
        name: "liquidEngine2",
        title: "LV-T45",
        stage: 2,
        decoupledIn: -1,
        mass: 1.5,
        dryMass: 1.5,
        wetMass: 1.5,
        resources: {},
        engine: { state: "active", thrust: 100, availableThrust: 100, maxThrust: 100, massFlow: 0.04, isp: 300, ispVacuum: 320, ispSeaLevel: 280 },
      },
    ];
    const given = { ...state(0), wetMass: 4.5, orbit, stageDeltaV, parts } as PilotState;
    for (const [s, sends] of [
      [given, true],
      [state(0), false],
    ] as const) {
      const { link: l, sent } = link(() => ({ held: 0, command: FULL }));
      await new KosRun([boot], l).step(s);
      const [first] = (sent.find((m) => m.op === "review")?.states ?? []) as Record<string, unknown>[];
      expect(first).toHaveProperty("atmosphereDepth");
      if (sends)
        expect(first).toMatchObject({
          wetMass: 4.5,
          orbit,
          stageDeltaV: [2, 900, 850, 800, 30],
          parts: [
            {
              id: "1",
              name: "liquidEngine2",
              title: "LV-T45",
              stage: 2,
              decoupledIn: -1,
              dryMass: 1.5,
              wetMass: 1.5,
              capacity: {},
              engine: "active",
              ispVacuum: 320,
              ispSeaLevel: 280,
            },
          ],
          partFigures: [1.5, 100, 100, 100, 0.04, 300],
        });
      else for (const field of ["wetMass", "orbit", "stageDeltaV", "parts", "partFigures"]) expect(first).not.toHaveProperty(field);
    }
  });

  it("says on its command that a script is going to stage", async () => {
    for (const willStage of [true, false]) {
      const { link: l } = link(() => ({ held: 0, command: { ...FULL, willStage } }));
      const run = new KosRun([boot], l);
      const command = await run.step(state(0));
      expect((command as { willStage?: boolean }).willStage).toBe(willStage ? true : undefined);
    }
  });

  it("says on every command how many times the scripts have locked the steering they hold", async () => {
    const steering = { kind: "heading", frame: "surface", heading: 90, pitch: 80 } as const;
    const { link: l } = link((_, call) => (call === 0 ? { held: 0, command: { ...FULL, holdsSteering: true, steering, steeringLocks: 2 } } : {}));
    const run = new KosRun([boot], l);
    const first = await run.step(state(0));
    const second = await run.step(state(0.02));
    expect([first, second].map((c) => (c as { steeringSet?: number }).steeringSet)).toEqual([2, 2]);

    const { link: loose } = link(() => ({ held: 0, command: { ...FULL, steeringLocks: 2 } }));
    expect(await new KosRun([boot], loose).step(state(0))).not.toHaveProperty("steeringSet");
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

  it("takes a parked script as one that has stopped running and holds nothing, so the run is done", async () => {
    const { link: l } = link(() => ({ held: 0, command: FULL, events: [{ t: 3, kind: "parked", text: "", cpu: "flight", file: "1:/boot/launch.ks", line: 1 }], running: [] }));
    const run = new KosRun([boot], l);
    await run.step(state(0));
    expect(run.reached.get("boot")).toBe(3);
    expect(run.finished).toBe(true);
    expect(run.events.at(-1)).toMatchObject({ t: 3, kind: "note", source: "boot/launch.ks", holds: [], ends: true });
  });

  it("has stalled at a script step whose CPU never ends what it runs, though its own file has not started", async () => {
    const step: PilotPlanStep = { id: "s", kind: "kos.script", inputs: { cpu: "flight", file: "0:/later.ks" } };
    for (const [kind, cpu, stalled] of [
      ["parked", "flight", true],
      ["waiting", "flight", true],
      ["keeps", "flight", true],
      ["parked", "other", false],
    ] as const) {
      const ev = { t: 1, kind, text: "AG1", cpu, file: "1:/boot/launch.ks", line: 1 };
      const { link: l } = link(() => ({ held: 0, command: FULL, events: [ev], running: [] }));
      const run = new KosRun([boot, step], l);
      await run.step({ ...state(0), step: "s" } as unknown as PilotState);
      expect(run.stalled).toBe(stalled);
    }
  });

  it("says when a script goes on from what it waited for, as its source's event and no mark of its own", () => {
    for (const text of ["AG1", "node", "target"]) {
      const said = markOf({ t: 9, kind: "resumes", text, cpu: "flight", file: "1:/boot/launch.ks", line: 3 });
      expect(said).toMatchObject({ t: 9, kind: "note", source: "boot/launch.ks" });
      expect(said?.waits).toBeUndefined();
      expect(said?.holds).toBeUndefined();
    }
  });

  it("marks when a script starts to wait for a target or a manoeuvre node", () => {
    const ev = (text: string) => ({ t: 4, kind: "waits", text, cpu: "flight", file: "1:/rendezvous-craft.ks", line: 3 });
    for (const [text, on] of [
      ["target", "target"],
      ["node", "maneuver node"],
    ])
      expect(markOf(ev(text))).toEqual({
        t: 4,
        kind: "action",
        text: `rendezvous-craft.ks waits for a ${on}`,
        waits: on,
        source: "rendezvous-craft.ks",
      });
  });

  it("is reached as the boot file starts, and for several as the last of them does", async () => {
    const both: PilotPlanStep = { id: "boot", kind: BOOT_FILES_STEP, inputs: { boots: JSON.stringify([["flight", "boot/launch.ks"], ["", "boot/log.ks"]]) } };
    const first = { t: 0.04, kind: "lock", text: "throttle", cpu: "flight", file: "1:/boot/launch.ks", line: 2 };
    const second = { t: 0.06, kind: "idle", text: "holds nothing", cpu: "", file: "1:/boot/log.ks", line: 0 };
    for (const [events, at] of [
      [[first], undefined],
      [[first, second], 0.06],
    ] as const) {
      const { link: l } = link(() => ({ held: 0, command: FULL, events: [...events], running: ["flight"] }));
      const run = new KosRun([both], l);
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
    expect(run.notPredicted).toBeUndefined();
    expect(run.step(state(0.04))).toMatchObject({ throttle: 1 });
    expect(run.cannotFollow).toBeUndefined();
    expect(run.step(state(0.06))).toMatchObject({ throttle: 0.5 });
    expect(run.cannotFollow).toBe("boot/launch.ks, line 4: SHIP:PARTSNAMED is not in the prediction");
    expect(run.notPredicted).toBe(run.cannotFollow);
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

  it("reaches a kOS script step as its own file starts on its CPU, and holds nothing after that", async () => {
    const script: PilotPlanStep = { id: "k", kind: SCRIPT_STEP, inputs: { cpu: "flight", file: "0:/circ.ks" } };
    const start = (t: number, cpu: string, file: string) => ({ t, kind: "start", text: file, cpu, file, line: 0 });
    const { link: l } = link((states, call) =>
      call === 1
        ? { held: states.length, events: [start(5, "lander", "0:/circ.ks"), start(5, "flight", "0:/other.ks"), start(6, "flight", "0:/circ.ks")] }
        : {},
    );
    const run = new KosRun([script], l);
    await run.step(state(0));

    run.step(state(5, "k"));
    run.step(state(6, "k"));
    await run.review();

    expect(run.reached.get("k")).toBe(6);
  });
});

describe("a fault in the player's script", () => {
  it("stops that script as the game would, and the flight goes on where it held nothing", async () => {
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
    expect(run.events.at(-1)).toMatchObject({ kind: "error", text: "boot/launch.ks, line 5: No target set", ends: true, line: 5 });
  });
});

describe("a script stopped by an error", () => {
  const e = (t: number, kind: string, text: string, cpu = "flight") => ({ t, kind, text, cpu, file: "1:/boot/launch.ks", line: 5 });

  /** The command and the run as the review that finds the error leaves them. */
  async function failedWith(events: ReturnType<typeof e>[], command: WireCommand) {
    const { link: l } = link(() => ({ held: 0, command, events, running: [] }));
    const run = new KosRun([boot], l);
    const first = await run.step(state(0));
    return { run, first, next: run.step(state(0.02)) };
  }

  it.each(["throttle", "steering"])("leaves nobody to fly where it held the %s", async (control) => {
    const { run, first, next } = await failedWith(
      [e(0, "lock", control), e(5, "error", "No target set"), e(5, "unlock", control)],
      NONE_HELD,
    );
    for (const command of [first, next]) expect(command).toMatchObject({ throttle: 0, leaves: [], abandoned: true });
    expect(next).not.toHaveProperty("attitude");
    expect(run.finished).toBe(false);
    /* Nothing flies the plan's steps from here, so the run is not followed for days. */
    expect(run.stalled).toBe(true);
  });

  it("leaves what a script on another CPU still holds as it is", async () => {
    const other: WireCommand = { throttle: 0.5, holdsThrottle: true, holdsSteering: false, steering: null };
    const { first } = await failedWith([e(0, "lock", "steering"), e(5, "error", "No target set")], other);
    expect(first).toMatchObject({ throttle: 0.5, leaves: [], abandoned: true });
  });

  it("leaves the flight alone where it held nothing", async () => {
    const { first } = await failedWith([e(0, "idle", "holds nothing"), e(5, "error", "No target set")], NONE_HELD);
    expect(first).toMatchObject({ leaves: ["throttle", "attitude"] });
    expect(first).not.toHaveProperty("abandoned");
  });

  it("is stopped for good, whatever kOS says of its locks afterwards", async () => {
    const at = (t: number, kind: string, text: string) => ({ t, kind, text, cpu: "flight", file: "1:/boot/launch.ks", line: 5 });
    const { link: l } = link(() => ({
      held: 0,
      command: NONE_HELD,
      events: [at(0, "lock", "throttle"), at(5, "error", "Tried to push Infinity into the stack."), at(5, "unlock", "throttle"), at(5, "unlock", "steering")],
    }));
    const run = new KosRun([boot], l);

    await run.step(state(0));

    expect(run.events.map((e) => e.kind)).toEqual(["throttle", "error"]);
    expect(run.events.at(-1)).toMatchObject({ ends: true, holds: [] });
  });

  it("is heard again once the CPU is given another program", async () => {
    const at = (t: number, kind: string, text: string, file = "1:/boot/launch.ks") => ({ t, kind, text, cpu: "flight", file, line: 5 });
    const { link: l } = link(() => ({
      held: 0,
      command: NONE_HELD,
      events: [at(1, "error", "No target set"), at(2, "start", "0:/next.ks", "0:/next.ks"), at(3, "lock", "throttle", "0:/next.ks")],
    }));
    const run = new KosRun([boot], l);

    await run.step(state(0));

    expect(run.events.at(-1)).toMatchObject({ kind: "throttle", source: "next.ks" });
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
    const cpu = (tag: string | null, bootFile: string | null) => ({ partId: tag ?? "x", part: "CX-4181", tag, bootFile, capacity: 10_000, files: [], inFlight: false });

    expect(bootStep([cpu("flight", null)])).toEqual([]);
    expect(bootStep([cpu("flight", "boot/launch.ks"), cpu("probe", null)])).toEqual([
      expect.objectContaining({ kind: "kos.boot-file", inputs: expect.objectContaining({ files: "flight · boot/launch.ks" }), reason: "Remove the boot file in kOS CPUs to remove this step" }),
    ]);
    expect(bootStep([cpu("flight", "boot/launch.ks"), cpu(null, "land.ks")])[0]).toMatchObject({
      kind: "kos.boot-files",
      inputs: expect.objectContaining({ files: "flight · boot/launch.ks, No name tag · land.ks" }),
      reason: "Remove the boot files in kOS CPUs to remove this step",
    });
  });

  it("gives the run each CPU and its file whole, whatever punctuation the names hold", async () => {
    const cpus = [
      ["flight, left", "boot/launch.ks"],
      ["probe · 2", "boot/climb, then hold.ks"],
      ["No name tag", "boot/log · 2.ks"],
    ] as const;
    const [pinned] = bootStep(cpus.map(([tag, bootFile]) => ({ partId: tag, part: "CX-4181", tag, bootFile, capacity: 10_000, files: [], inFlight: false })));
    const { link: l } = link(() => ({
      held: 0,
      command: FULL,
      events: cpus.map(([tag, file], t) => ({ t, kind: "print", text: "up", cpu: tag, file: `1:/${file}`, line: 1 })),
    }));
    const run = new KosRun([{ id: "boot", kind: pinned!.kind, inputs: pinned!.inputs }], l);

    await run.step(state(0));

    expect(run.reached.get("boot")).toBe(cpus.length - 1);
  });

  it("stays pinned in flight, where the craft still boots the file", () => {
    const flying = { partId: "1", part: "CX-4181", tag: "flight", bootFile: "boot/launch.ks", capacity: 10_000, files: [], inFlight: true };

    expect(bootStep([flying])).toEqual([expect.objectContaining({ kind: "kos.boot-file", inputs: expect.objectContaining({ files: "flight · boot/launch.ks" }) })]);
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

describe("a kOS script step on a craft without the CPU it names", () => {
  const script: PilotPlanStep = { id: "s1", kind: SCRIPT_STEP, inputs: { cpu: "flight", file: "launch.ks" } };

  it("opens no simulation when the craft's CPUs are known and none has the name, and leaves the step unreached with why", async () => {
    const { link: l, sent } = link(() => ({ held: 0, command: FULL }));
    const run = kosPilot.begin([script], undefined, false, { tags: [] }, l);

    const command = await run.step(state(0, "s1"));

    expect(sent).toEqual([]);
    expect(command).toMatchObject({ throttle: 0, leaves: ["throttle", "attitude"] });
    expect(run.covers.has("s1")).toBe(true);
    expect(run.reached.has("s1")).toBe(false);
    expect(run.finished).toBe(true);
    expect(run.events).toEqual([{ t: 0, kind: "error", text: noCpuText("flight"), step: "s1" }]);
    expect(noCpuText("flight")).toBe("No CPU with the name tag flight on this craft");
  });

  it("opens the simulation as before while the craft's CPUs are not known, or when a CPU has the name", async () => {
    for (const settings of [undefined, { tags: null }, { tags: ["lander", "flight"] }]) {
      const { link: l, sent } = link(() => ({ held: 0, command: FULL }));
      const run = kosPilot.begin([script], undefined, false, settings, l);
      await run.step(state(0, "s1"));
      expect(sent.map((m) => m.op)).toEqual(["open", "review"]);
      expect(run.events.filter((e) => e.kind === "error")).toEqual([]);
    }
  });

  it("still opens the simulation for a boot file, which the simulation itself stops the misnamed step for", async () => {
    const { link: l, sent } = link(() => ({ held: 0, command: FULL }));
    const run = kosPilot.begin([boot, script], undefined, false, { tags: ["lander"] }, l);
    await run.step(state(0));
    expect(sent.map((m) => m.op)).toEqual(["open", "review"]);
  });
});

describe("a kOS script step whose CPU is not chosen yet", () => {
  const unnamed: PilotPlanStep = { id: "s1", kind: SCRIPT_STEP, inputs: { cpu: "", file: "" } };

  it("says nothing of a CPU with no name, and starts no script, whether or not the craft's CPUs are known", async () => {
    for (const settings of [{ tags: ["flight"] }, { tags: null }]) {
      const { link: l, sent } = link(() => ({ held: 0, command: FULL }));
      const run = kosPilot.begin([boot, unnamed], undefined, false, settings, l);
      await run.step(state(0, "s1"));
      expect(run.events.filter((e) => e.kind === "error")).toEqual([]);
      expect(sent.some((m) => (m.states as { start?: unknown }[] | undefined)?.some((st) => st.start))).toBe(false);
      expect(run.reached.has("s1")).toBe(false);
    }
    const { link: l } = link(() => ({ held: 0, command: FULL }));
    const alone = kosPilot.begin([unnamed], undefined, false, { tags: ["flight"] }, l);
    await alone.step(state(0, "s1"));
    expect(alone.events).toEqual([]);
  });
});

describe("a script waiting for an action group", () => {
  const ag = (group: number): PilotPlanStep => ({ id: `ag${group}`, kind: ACTION_GROUP_STEP, inputs: { group, label: "Action group", armed: "no", when: "none" } });
  const at = (t: number, kind: string, text: string) => ({ t, kind, text, cpu: "flight", file: "1:/boot/launch.ks", line: 2 });

  it("sends the simulation the groups the plan's steps fire and the groups on at each step", async () => {
    const { link: l, sent } = link(() => ({ held: 0, command: FULL }));
    const run = new KosRun([boot, ag(1), ag(4)], l);

    await run.step({ ...state(0), actionGroups: [1] } as PilotState);

    const review = sent.find((m) => m.op === "review") as { states: Record<string, unknown>[] };
    expect(review.states[0]).toMatchObject({ planGroups: [1, 4], actionGroups: [1] });
  });

  it("sends neither when the plan fires no group and the prediction does not track them", async () => {
    const { link: l, sent } = link(() => ({ held: 0, command: FULL }));
    const run = new KosRun([boot], l);

    await run.step(state(0));

    const review = sent.find((m) => m.op === "review") as { states: Record<string, unknown>[] };
    expect(review.states[0]).not.toHaveProperty("planGroups");
    expect(review.states[0]).not.toHaveProperty("actionGroups");
  });

  it("names the action group step that gives what is waited for, the script holding what it held", async () => {
    const { link: l } = link(() => ({ held: 0, command: FULL, events: [at(0, "lock", "throttle"), at(0.5, "waits", "AG1")], running: ["flight"] }));
    const run = new KosRun([boot, ag(1)], l);

    const command = await run.step(state(0));

    expect(command).toMatchObject({ throttle: 1, leaves: ["attitude"] });
    expect(run.finished).toBe(false);
    expect(run.events.at(-1)).toMatchObject({ kind: "action", text: "boot/launch.ks waits for action group 1", waits: "action group 1", givenBy: "ag1", runner: "flight" });
  });

  it("ends the script at the wait when no step fires the group, naming its file and line, and the run is done", async () => {
    const { link: l } = link(() => ({ held: 0, command: NONE_HELD, events: [at(0, "lock", "throttle"), at(0.5, "waiting", "AG3")], running: [] }));
    const run = new KosRun([boot, ag(1)], l);

    await run.step(state(0));

    expect(run.finished).toBe(true);
    expect(run.error).toBeUndefined();
    expect(run.cannotFollow).toBeUndefined();
    expect(run.events.at(-1)).toEqual({
      t: 0.5,
      kind: "note",
      text: "boot/launch.ks, line 2: waiting for action group 3",
      waits: "action group 3",
      source: "boot/launch.ks",
      runner: "flight",
      startedBy: "boot",
      holds: [],
      ends: true,
    });
  });
});

describe("a Wait for script step", () => {
  const FILE = "boot/launch.ks";
  const waitFor: PilotPlanStep = { id: "w", kind: WAIT_SCRIPT_STEP, inputs: { cpu: "flight", file: `0:/${FILE}` } };
  const node: PilotPlanStep = { id: "node:a", kind: "burn", inputs: { at: 600, prograde: 10, normal: 0, radial: 0 } };
  const group: PilotPlanStep = { id: "ag1", kind: ACTION_GROUP_STEP, inputs: { group: 1 } };
  const ev = (t: number, kind: string, text = "") => ({ t, kind, text, cpu: "flight", file: `1:/${FILE}`, line: 2 });

  /** A run of `plan` over a kOS whose script does `events`, flown to the Wait at `at` and on through `times`. */
  async function waiting(plan: PilotPlanStep[], events: ReturnType<typeof ev>[], times: number[], at = 1) {
    const { link: l } = link((states) => ({
      held: states.length,
      events: events.filter((e) => states.some((s) => s.t === e.t)),
      running: ["flight"],
    }));
    const run = new KosRun(plan, l);
    for (const t of [...new Set([0, ...events.map((e) => e.t).filter((t) => t < at)])]) {
      await run.step(state(t));
      await run.review();
    }
    for (const t of times) {
      await run.step(state(t, "w"));
      await run.review();
    }
    return run;
  }
  const stallOf = (run: KosRun) => run.events.find((e) => e.stalls);

  it("holds the plan while its script runs, and is reached when the script ends", async () => {
    const run = await waiting([boot, waitFor], [ev(0, "idle"), ev(5, "end")], [1, 2]);
    expect(run.reached.has("w")).toBe(false);
    expect(run.finished).toBe(false);
    expect(run.stalled).toBe(false);

    await run.step(state(5, "w"));
    await run.review();

    expect(run.reached.get("w")).toBe(5);
  });

  it("is reached as the plan comes to it where the script has already ended", async () => {
    const run = await waiting([boot, waitFor], [ev(0, "end")], [3]);
    expect(run.reached.get("w")).toBe(3);
  });

  it("is not reached when its script stops on an error, and the plan stalls on it", async () => {
    const run = await waiting([boot, waitFor], [ev(0, "idle"), ev(4, "error", "No target set")], [1, 4, 6]);
    expect(run.reached.has("w")).toBe(false);
    expect(run.stalled).toBe(true);
    expect(run.finished).toBe(false);
    expect(run.events.filter((e) => e.stalls)).toEqual([expect.objectContaining({ t: 4, step: "w", source: FILE })]);
  });

  it.each([
    ["a script step", "0:/syntax.ks", "[Terminal]", 1, "s"],
    ["a script step the CPU refuses", "0:/syntax.ks", "0:/syntax.ks", 0, "s"],
    ["the boot step", `1:/${FILE}`, "", 0, "boot"],
  ])("names %s on the error of the file it starts that never runs", async (_what, started, file, line, id) => {
    const script: PilotPlanStep = { id: "s", kind: SCRIPT_STEP, inputs: { cpu: "flight", file: "0:/syntax.ks" } };
    const error = { t: 0.02, kind: "error", text: "Syntax", cpu: "flight", file, line };
    const events =
      id === "boot" ? [error] : line === 0 ? [error] : [{ t: 0, kind: "start", text: "", cpu: "flight", file: started, line: 0 }, error];
    const { link: l } = link(() => ({ held: 0, command: NONE_HELD, events, running: [] }));
    const run = new KosRun(id === "boot" ? [boot] : [script], l);

    await run.step({ ...state(0), step: id } as unknown as PilotState);

    expect(run.events.find((e) => e.kind === "error")?.step).toBe(id);
  });

  it.each([
    ["a script step", "s"],
    ["the boot step", "boot"],
  ])("names %s on the error of its file that will not compile, headed by that file and line", async (_what, id) => {
    const script: PilotPlanStep = { id: "s", kind: SCRIPT_STEP, inputs: { cpu: "flight", file: "0:/syntax.ks" } };
    const path = id === "boot" ? `1:/${FILE}` : "0:/syntax.ks";
    const error = { t: 0.02, kind: "error", text: "Syntax: Unexpected token at line 2", cpu: "flight", file: path, line: 2, unrun: true };
    const events = id === "boot" ? [error] : [{ t: 0, kind: "start", text: "", cpu: "flight", file: path, line: 0 }, error];
    const { link: l } = link(() => ({ held: 0, command: NONE_HELD, events, running: [] }));
    const run = new KosRun(id === "boot" ? [boot] : [script], l);

    await run.step({ ...state(0), step: id } as unknown as PilotState);

    const named = id === "boot" ? FILE : "syntax.ks";
    expect(run.events.find((e) => e.kind === "error")).toMatchObject({ step: id, line: 2, text: `${named}, line 2: Syntax: Unexpected token at line 2` });
  });

  it("names no step on an error of a file that was running", async () => {
    const { link: l } = link(() => ({ held: 0, command: NONE_HELD, events: [ev(0, "idle"), ev(4, "error", "No target set")], running: [] }));
    const run = new KosRun([boot], l);

    await run.step(state(0));

    expect(run.events.find((e) => e.kind === "error")).not.toHaveProperty("step");
  });

  it("is marked as the script stops, before the plan has come to it", async () => {
    const { link: l } = link(() => ({ held: 0, command: NONE_HELD, events: [ev(0, "idle"), ev(4, "error", "No target set")], running: [] }));
    const run = new KosRun([boot, node, waitFor], l);
    await run.step(state(0));
    expect(stallOf(run)).toMatchObject({ step: "w", source: FILE });
    expect(run.finished).toBe(false);
  });

  it("stalls once its script waits for what no step before it gives, naming it", async () => {
    for (const plan of [[boot, waitFor], [boot, waitFor, group]]) {
      const run = await waiting(plan, [ev(0, "idle"), ev(0.5, "waits", "AG1")], [1, 2, 3]);
      expect(run.stalled).toBe(true);
      expect(run.reached.has("w")).toBe(false);
      expect(run.finished).toBe(false);
      expect(run.events.filter((e) => e.stalls)).toEqual([
        expect.objectContaining({ kind: "note", step: "w", source: FILE, waits: "action group 1" }),
      ]);
      expect(run.events.find((e) => e.kind === "action")?.givenBy).toBeUndefined();
    }
  });

  it("stalls on a node only a later Maneuver step gives, and gives no step the wait", async () => {
    const run = await waiting([boot, waitFor, node], [ev(0, "idle"), ev(0.5, "waits", "node")], [1, 3]);
    expect(stallOf(run)).toMatchObject({ step: "w", waits: "maneuver node" });
    expect(run.events.find((e) => e.kind === "action")?.givenBy).toBeUndefined();
  });

  it("does not stall where a step before it gives what is waited for, which the script is a look in getting", async () => {
    const run = await waiting([boot, group, waitFor], [ev(0, "idle"), ev(0.5, "waits", "AG1"), ev(1.4, "resumes", "AG1")], [1, 1.4, 3]);
    expect(run.events.find((e) => e.kind === "action")?.givenBy).toBe("ag1");
    expect(run.stalled).toBe(false);
    expect(stallOf(run)).toBeUndefined();
  });

  it.each([
    ["parks for good", "parked", "", undefined],
    ["holds a control for good", "keeps", "steering", undefined],
    ["stops at a wait nothing gives", "waiting", "AG3", "action group 3"],
  ])("stalls on a script that %s", async (_what, kind, text, waits) => {
    const run = await waiting([boot, waitFor], [ev(0, "idle"), ev(0.5, kind, text)], [1]);
    expect(run.stalled).toBe(true);
    expect(stallOf(run)).toMatchObject({ step: "w", source: FILE });
    expect(stallOf(run)?.waits).toBe(waits);
  });

  it.each([
    ["neither", "", ""],
    ["no File", "flight", ""],
    ["no CPU", "", FILE],
  ])("says nothing of a Wait with %s chosen, and goes past it", async (_what, cpu, file) => {
    const unset: PilotPlanStep = { id: "w", kind: WAIT_SCRIPT_STEP, inputs: { cpu, file } };

    const run = await waiting([boot, unset], [ev(0, "idle")], [1, 3]);

    expect(stallOf(run)).toBeUndefined();
    expect(run.stalled).toBe(false);
    expect(run.reached.get("w")).toBe(1);
  });

  it("stalls on a script nothing before it starts", async () => {
    const other: PilotPlanStep = { id: "w", kind: WAIT_SCRIPT_STEP, inputs: { cpu: "flight", file: "never.ks" } };
    const run = await waiting([boot, other], [ev(0, "idle")], [1, 3]);
    expect(run.stalled).toBe(true);
    expect(stallOf(run)).toMatchObject({ step: "w", source: "never.ks" });
  });

  it("lets the run be bounded while a script holds a control for good through a step the plan flies, and not through a wait for another script", async () => {
    const lander = { ...ev(0, "idle"), cpu: "lander", file: "1:/boot/hold.ks" };
    const both: PilotPlanStep = { id: "boot", kind: BOOT_FILES_STEP, inputs: { boots: JSON.stringify([["flight", FILE], ["lander", "boot/hold.ks"]]) } };
    const events = [ev(0, "idle"), lander, { ...lander, t: 0.5, kind: "keeps", text: "steering" }];
    const run = await waiting([both, waitFor], events, [1, 3]);
    expect(run.stalled).toBe(false);

    await run.step(state(4));
    await run.review();

    expect(run.stalled).toBe(true);
  });
});

describe("the simulation a predicted run holds in the game", () => {
  it("is closed once when the run is closed, by the key its open carried and the session the game gave", async () => {
    const { link: l, sent } = link(() => ({}));
    const run = new KosRun([boot], l);
    await run.step(state(0));

    run.close();
    run.close();

    const opened = sent.find((m) => m.op === "open");
    expect(typeof opened?.key).toBe("string");
    expect(sent.filter((m) => m.op === "close")).toEqual([{ op: "close", key: opened?.key, session: 7 }]);
  });

  it("is closed by the key alone when the run is closed before the game has answered its open", async () => {
    const sent: Record<string, unknown>[] = [];
    const run = new KosRun([boot], {
      send: (message) => {
        sent.push(message as Record<string, unknown>);
        return new Promise(() => {});
      },
    });
    void run.step(state(0));
    await Promise.resolve();

    run.close();

    expect(sent.map((m) => m.op)).toEqual(["open", "close"]);
    expect(sent[1]).toEqual({ op: "close", key: sent[0].key });
  });

  it("asks nothing of the game for a run that never opened one", () => {
    const { link: l, sent } = link(() => ({}));

    new KosRun([boot], l).close();

    expect(sent).toEqual([]);
  });

  it("gives each run a key of its own", async () => {
    const { link: l, sent } = link(() => ({}));
    await new KosRun([boot], l).step(state(0));
    await new KosRun([boot], l).step(state(0));

    const keys = sent.filter((m) => m.op === "open").map((m) => m.key);
    expect(new Set(keys).size).toBe(2);
  });
});

describe("a plan with kOS steps predicted from a craft in flight", () => {
  const boot: PilotPlanStep = { id: "b", kind: BOOT_FILE_STEP, inputs: {} };
  const wait: PilotPlanStep = { id: "w", kind: WAIT_SCRIPT_STEP, inputs: { cpu: "flight", file: "launch.ks" } };
  const other: PilotPlanStep = { id: "o", kind: "wait", inputs: {} };

  it("covers nothing and says on each kOS step why it is not known", () => {
    const { link: l, sent } = link(() => ({ held: 0, command: FULL }));
    const run = kosPilot.begin([boot, other, wait], undefined, true, { tags: ["flight"] }, l);

    expect(sent).toEqual([]);
    expect(run.covers.size).toBe(0);
    expect(run.events).toEqual([
      { t: 0, kind: "note", text: NOT_IN_FLIGHT, step: "b", tone: "caution" },
      { t: 0, kind: "note", text: NOT_IN_FLIGHT, step: "w", tone: "caution" },
    ]);
    expect(NOT_IN_FLIGHT).toBe("Not known: scripts are not predicted in flight yet");
  });

  it("says nothing for a plan with no kOS step", () => {
    const { link: l } = link(() => ({ held: 0, command: FULL }));
    expect(kosPilot.begin([other], undefined, true, { tags: ["flight"] }, l).events).toEqual([]);
  });
});

describe("a script on the pad that waits for the craft to stage or leave", () => {
  const event = (kind: string, text: string, t: number, cpu = "flight", file = "launch.ks") => ({ t, kind, text, cpu, file: `1:/${file}`, line: 10 });
  const pad = (t: number, step?: string, craft: Partial<PilotState> = {}): PilotState =>
    ({ ...state(t, step), status: "prelaunch", altitude: 70, availableThrust: 0, ...craft }) as PilotState;
  const boots = (...files: [string, string][]): PilotPlanStep => ({ id: "boot", kind: BOOT_FILES_STEP, inputs: { boots: JSON.stringify(files) } });
  const one = boots(["flight", "launch.ks"]);

  async function onPad(plan: PilotPlanStep[], events: ReturnType<typeof event>[], running = ["flight"]) {
    const { link: l } = link((states, call) => ({
      events: call === 0 ? events : [],
      command: call === 0 ? NONE_HELD : null,
      held: call === 0 ? 0 : states.length,
      running,
    }));
    const run = new KosRun(plan, l);
    await run.step(pad(0));
    return run;
  }

  it("stalls the plan, and says on its boot step that it waits for staging", async () => {
    const run = await onPad([one, { id: "land", kind: "land", inputs: {} }], [event("lock", "steering", 0), event("stands", "stage", 0)]);

    expect(run.reached.has("boot")).toBe(true);
    expect(run.stalled).toBe(true);
    expect(run.events.filter((e) => e.waits !== undefined)).toMatchObject([
      { text: "launch.ks waits for staging", waits: "staging", source: "launch.ks", runner: "flight", startedBy: "boot" },
    ]);
    expect(cpuStates(run.events.map((e) => ({ ...e, ut: e.t })), 1).get("flight")).toMatchObject({ state: "Waiting", detail: "staging" });
  });

  it("names the plan step that started the script on each of its events, its end among them", async () => {
    const run = await onPad([one], [event("lock", "steering", 0), event("end", "", 0)], []);

    expect(run.events.map((e) => [e.startedBy, e.ends === true])).toEqual([
      ["boot", false],
      ["boot", true],
    ]);
  });

  it("goes on once the craft has staged, has an engine lit or is off the pad", async () => {
    for (const craft of [{ stage: 1 }, { availableThrust: 50 }, { status: "flying" as const }]) {
      const run = await onPad([one], [event("idle", "holds nothing", 0), event("stands", "launch", 0)]);
      await run.step(pad(0.02));
      expect(run.stalled).toBe(true);
      await run.step(pad(0.04, undefined, craft));
      expect(run.stalled).toBe(false);
    }
  });

  it("does not stall the plan while a script on another CPU may still act", async () => {
    const plan = [boots(["flight", "launch.ks"], ["other", "other.ks"])];
    const stands = [event("idle", "holds nothing", 0), event("idle", "holds nothing", 0, "other", "other.ks"), event("stands", "stage", 0)];
    const acts = await onPad(plan, stands, ["flight", "other"]);
    expect(acts.stalled).toBe(false);
    expect(acts.events.some((e) => e.waits !== undefined)).toBe(false);

    const silent = await onPad([one], [event("idle", "holds nothing", 0), event("stands", "stage", 0)], ["flight", "other"]);
    expect(silent.stalled).toBe(false);

    const both = await onPad(plan, [...stands, event("stands", "launch", 0, "other", "other.ks")], ["flight", "other"]);
    expect(both.stalled).toBe(true);
  });

  it.each([...STAGING_STEPS])("says nothing of the wait where the plan goes on to a %s step", async (kind) => {
    const run = await onPad([one, { id: "own", kind, inputs: {} }], [event("lock", "steering", 0), event("stands", "stage", 0)]);

    expect(run.events.some((e) => e.waits !== undefined)).toBe(false);
  });

  it("stalls a Wait for that script, which nothing before it can end", async () => {
    const run = await onPad([one, { id: "w", kind: WAIT_SCRIPT_STEP, inputs: { cpu: "flight", file: "launch.ks" } }], [event("idle", "holds nothing", 0), event("stands", "stage", 0)]);
    await run.step(pad(0.02, "w"));
    await run.review();

    expect(run.stalled).toBe(true);
    expect(run.events.filter((e) => e.stalls)).toMatchObject([{ step: "w", waits: "staging" }]);
  });
});
