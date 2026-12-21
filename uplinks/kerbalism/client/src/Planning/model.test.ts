import type { PredictionModel, TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import { value } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import {
  buildSuppliesModel,
  SENDING_DEVICE_OFF,
  SPIN_NOT_COUNTED,
  STRESS_HIGH,
  STRESS_LIMIT,
  STRESS_RISING,
} from "./model.js";

const units = (n: number) => value("units", n);
const perSecond = (n: number) => value("units/s", n);

const profile = {
  rules: [
    {
      name: "eating",
      input: "Food",
      ratePerSecond: perSecond(0.001),
      interval: value("s", 10_800),
      degeneration: perSecond(1 / 30),
      fatalThreshold: units(1),
    },
    {
      name: "drinking",
      input: "Water",
      ratePerSecond: perSecond(0.0005),
      degeneration: perSecond(0.01),
      fatalThreshold: units(1),
    },
    {
      name: "breathing",
      input: "Oxygen",
      output: "WasteAtmosphere",
      ratio: 1.2,
      ratePerSecond: perSecond(0.002),
    },
    { name: "stress", input: "", ratePerSecond: null },
  ],
  processes: [
    {
      name: "scrubber",
      modifiers: ["_Scrubber"],
      inputs: {
        ElectricCharge: perSecond(0.01),
        WasteAtmosphere: perSecond(0.1),
      },
      outputs: { CarbonDioxide: perSecond(0.05) },
      dumpAlways: true,
    },
    {
      name: "water recycler",
      modifiers: ["_WaterRecycler"],
      inputs: { WasteWater: perSecond(0.1) },
      outputs: { Water: perSecond(0.09), Ammonia: perSecond(0.01) },
      dumpValves: ["", "Water", "Ammonia", "Water&Ammonia"],
    },
  ],
} as unknown as TopicPayload<"kerbalism.profile">;

const part = (
  id: string,
  modules: string[],
  held: Record<string, [number, number]>,
) => ({
  id,
  modules,
  resources: Object.fromEntries(
    Object.entries(held).map(([k, [amount, max]]) => [
      k,
      { amount: units(amount), maxAmount: units(max) },
    ]),
  ),
});

const craft = {
  parts: [
    part("tank", [], { Food: [10, 10], Oxygen: [100, 100] }),
    part("pod", ["ModuleCommand"], {}),
    part("hab", [], { _Scrubber: [1, 4] }),
  ],
} as unknown as TopicPayload<"editor.parts">;

const plan = (
  crew: number,
  processes: {
    partId: string;
    resource: string;
    running: boolean;
    valveIndex?: number;
  }[] = [
    { partId: "hab", resource: "_Scrubber", running: true },
  ],
) =>
  ({
    crewCount: value("count", crew),
    crewCapacity: value("count", 3),
    processes,
    antennaSendingDraw: perSecond(0),
    antennaInternalDraw: perSecond(0),
    antennasNotRead: null,
  }) as unknown as TopicPayload<"kerbalism.editorPlan">;

const build = (crew: number, processes?: Parameters<typeof plan>[1]) =>
  buildSuppliesModel({
    "kerbalism.profile": profile,
    "editor.parts": craft,
    "kerbalism.editorPlan": plan(crew, processes),
  });

describe("Kerbalism's model of a craft in the editor", () => {
  it("draws a crew rule's input for the crew assigned, from the command part, and runs one with an output as a recipe whose output is dumped", () => {
    const model = build(2);
    expect(model?.resources).toEqual([
      { partId: "pod", resource: "Water", perSecond: -0.001 },
    ]);
    expect(model?.processes?.[1]).toEqual({
      partId: "pod",
      inputs: { Oxygen: 0.004 },
      outputs: { WasteAtmosphere: 0.004 * 1.2 },
      dumps: ["WasteAtmosphere"],
    });
  });

  describe("a rule the crew takes once every so often, such as a meal", () => {
    const meals = (model: ReturnType<typeof build>) =>
      (model?.processes ?? []).filter((p) => "Food" in p.inputs);
    const flying = (
      kerbals: { drawFactor?: number | null; lastTakenUt?: number | null }[],
    ) =>
      buildSuppliesModel({
        "kerbalism.profile": profile,
        "editor.parts": craft,
        "vessel.parts": craft as never,
        "kerbalism.editorPlan": { ...plan(kerbals.length), scene: "flight" } as never,
        "kerbalism.crew": kerbals.map((k, i) => ({
          name: `Kerbal${i}`,
          rules: [
            { name: "eating", problem: 0, gainFactor: 1, drawFactor: 1, ...k },
            { name: "drinking", problem: 0, gainFactor: 1, drawFactor: 1 },
          ],
        })) as never,
      });

    it("is one recipe for the crew in the editor that runs each interval, counted from the start of the flight", () => {
      const model = build(2);
      expect(meals(model)).toEqual([
        {
          partId: "pod",
          inputs: { Food: 0.002 },
          outputs: {},
          every: { seconds: 10_800 },
        },
      ]);
      expect(model?.resources?.some((r) => r.resource === "Food")).toBe(false);
    });

    it("is one recipe for each kerbal in flight, at their own draw and counted from their own last time", () => {
      const model = flying([
        { drawFactor: 1.1, lastTakenUt: 3 * 10_800 + 7_200.004 },
        { drawFactor: 1, lastTakenUt: 3 * 10_800 + 30 },
      ]);
      expect(meals(model)).toEqual([
        {
          partId: "pod",
          inputs: { Food: expect.closeTo(0.0011, 12) },
          outputs: {},
          every: { seconds: 10_800, lastUt: 7_200 },
        },
        {
          partId: "pod",
          inputs: { Food: 0.001 },
          outputs: {},
          every: { seconds: 10_800, lastUt: 30 },
        },
      ]);
    });

    it("builds the same model before and after a kerbal's meal, so the meal itself starts no new prediction", () => {
      const before = flying([{ lastTakenUt: 50_000.26 }]);
      const after = flying([{ lastTakenUt: 50_000.26 + 10_800 }]);
      expect(meals(after)).toEqual(meals(before));
    });

    it("leaves the rule out and says so where a kerbal's last time was not read, rather than drawing it all the time", () => {
      const model = flying([{ lastTakenUt: 40_000 }, { lastTakenUt: null }]);
      expect(meals(model)).toEqual([]);
      expect(model?.resources?.some((r) => r.resource === "Food")).toBe(false);
      expect(model?.conditions?.some((c) => c.id.startsWith("out.Food"))).toBe(false);
      expect(model?.gaps?.map((g) => g.label)).toContain(
        "Food use is not known, as when each kerbal last ate was not read",
      );
    });

    it("names the gap by the rule itself, whatever title the save shows for it", () => {
      const gapsOf = (name: string, title?: string) =>
        buildSuppliesModel({
          "kerbalism.profile": {
            ...profile,
            rules: [
              { ...profile.rules?.[0], name, ...(title ? { title } : {}) },
            ],
          } as never,
          "editor.parts": craft,
          "vessel.parts": craft as never,
          "kerbalism.editorPlan": { ...plan(1), scene: "flight" } as never,
          "kerbalism.crew": [
            { name: "Kerbal0", rules: [{ name, problem: 0, gainFactor: 1, drawFactor: 1 }] },
          ] as never,
        })?.gaps?.map((g) => g.label);
      expect(gapsOf("eating", "Snacking")).toContain(
        "Food use is not known, as when each kerbal last ate was not read",
      );
      expect(gapsOf("drinking", "Eating")).toContain(
        "Water use is not known, as when each kerbal last drank was not read",
      );
      expect(gapsOf("praying", "Quiet time")).toContain(
        "Quiet time is not known, as when each kerbal last did it was not read",
      );
    });
  });

  it("names a rule with an output as not known when what it makes was not read, rather than making nothing", () => {
    const model = buildSuppliesModel({
      "kerbalism.profile": {
        ...profile,
        rules: (profile.rules ?? []).map((r) => (r.name === "breathing" ? { ...r, ratio: null } : r)),
      } as never,
      "editor.parts": craft,
      "kerbalism.editorPlan": plan(2),
    });
    expect(model?.processes?.some((p) => "Oxygen" in p.inputs)).toBe(false);
    expect(model?.gaps?.map((g) => g.id)).toContain("ratio-not-read.breathing");
  });

  it("runs a process at its part's pseudo-resource capacity, dumping all its outputs when the profile says so, gated by its controller", () => {
    expect(build(0)?.processes).toEqual([
      {
        partId: "hab",
        inputs: { ElectricCharge: 0.04, WasteAtmosphere: 0.4 },
        outputs: { CarbonDioxide: 0.2 },
        dumps: ["CarbonDioxide"],
        switch: "device:hab:ProcessController:0",
      },
    ]);
  });

  it("marks a supply running out and never a store the profile declares as no supply, which starts empty and fills", () => {
    const declared = (waste: { isSupply: boolean }) =>
      buildSuppliesModel({
        "kerbalism.profile": {
          ...profile,
          resources: { Food: { isSupply: true }, WasteAtmosphere: waste },
        } as never,
        "editor.parts": {
          parts: [
            part("tank", [], { Food: [10, 10], WasteAtmosphere: [0, 100] }),
            part("pod", ["ModuleCommand"], {}),
            part("hab", [], { _Scrubber: [1, 4] }),
          ],
        } as never,
        "kerbalism.editorPlan": plan(0),
      });
    const waste = declared({ isSupply: false })?.conditions?.filter(
      (c) => c.resource === "WasteAtmosphere",
    );
    expect(waste?.some((c) => c.mark !== undefined)).toBe(false);
    expect(
      declared({ isSupply: true })?.conditions?.find(
        (c) => c.id === "out.WasteAtmosphere",
      )?.mark,
    ).toBe("WasteAtmosphere out");
  });

  describe("a hidden capacity a process uses up", () => {
    const generating = (
      process: { title?: string; name?: string },
      held: [number, number] = [0.75, 0.75],
    ) =>
      buildSuppliesModel({
        "kerbalism.profile": {
          ...profile,
          rules: [],
          processes: [
            {
              ...process,
              modifiers: ["_RTG"],
              inputs: { _RTG: perSecond(0.000000001888) },
              outputs: { ElectricCharge: perSecond(1) },
            },
          ],
        } as never,
        "editor.parts": {
          parts: [part("pod", ["ModuleCommand"], {}), part("rtg", [], { _RTG: held })],
        } as never,
        "kerbalism.editorPlan": plan(0, [{ partId: "rtg", resource: "_RTG", running: true }]),
      });
    const markOf = (model: ReturnType<typeof buildSuppliesModel>) =>
      model?.conditions?.find((c) => c.id === "out._RTG")?.mark;

    it("is marked as running out under the process's own title", () => {
      expect(markOf(generating({ name: "radioisotope generator", title: "radioisotope generator" }))).toBe(
        "Radioisotope generator out",
      );
      expect(markOf(generating({ name: "rtg process", title: "générateur" }))).toBe("Générateur out");
    });

    it("goes by the process's name where it has no title, and has no mark where it has neither", () => {
      expect(markOf(generating({ name: "radioisotope generator", title: "" }))).toBe("Radioisotope generator out");
      expect(markOf(generating({}))).toBeUndefined();
    });

    it("is not marked where the craft held none to run out of", () => {
      expect(markOf(generating({ title: "radioisotope generator" }, [0, 0.75]))).toBeUndefined();
    });
  });

  describe("a plan made in flight", () => {
    const flying = (scene: string | undefined) =>
      buildSuppliesModel({
        "kerbalism.profile": profile,
        "editor.parts": { parts: [part("editorOnly", ["ModuleCommand"], {})] } as never,
        "vessel.parts": craft as never,
        "kerbalism.editorPlan": {
          ...(scene ? { scene } : {}),
          crewCount: value("count", 2),
          processes: [{ partId: "hab", resource: "_Scrubber", running: true }],
        } as never,
      });

    it("reads the active vessel's parts, under the ids the plan names", () => {
      const model = flying("flight");
      expect(model?.resources?.[0]?.partId).toBe("pod");
      expect(model?.processes?.some((p) => p.partId === "hab")).toBe(true);
    });

    it("reads the editor's parts for a plan made in the editor", () => {
      expect(flying("editor")?.resources?.[0]?.partId).toBe("editorOnly");
      expect(flying(undefined)?.resources?.[0]?.partId).toBe("editorOnly");
    });
  });

  describe("Kerbalism's charge-drawing devices", () => {
    const withDevices = (devices: unknown[]) =>
      buildSuppliesModel({
        "kerbalism.profile": profile,
        "editor.parts": craft,
        "kerbalism.editorPlan": {
          crewCount: value("count", 0),
          processes: [],
          devices,
          antennaSendingDraw: perSecond(0),
          antennaInternalDraw: perSecond(0),
          antennasNotRead: null,
        } as never,
      });

    it("draws each device's charge while it is on, as a device the plan and action groups switch", () => {
      const model = withDevices([
        {
          partId: "hab",
          module: "Emitter",
          title: "Active Shield",
          ecRate: perSecond(0.5),
          running: false,
          actionLabel: "Toggle Shield",
          device: "Emitter",
          ordinal: 0,
        },
      ]);
      expect(model?.switches).toEqual([
        {
          id: "device:hab:Emitter:0",
          partId: "hab",
          label: "Active Shield",
          initially: false,
          actions: [{ label: "Toggle Shield", sets: "toggle" }],
        },
      ]);
      expect(model?.resources).toEqual([
        {
          partId: "hab",
          resource: "ElectricCharge",
          perSecond: -0.5,
          switch: "device:hab:Emitter:0",
        },
      ]);
    });

    it("draws a scanner's charge on the scanner's own device, which stops itself when the charge runs out and starts again at a quarter", () => {
      const model = withDevices([
        {
          partId: "hab",
          module: "KerbalismScansat",
          device: "SCANsat",
          ordinal: 0,
          title: "KH-11",
          ecRate: perSecond(2),
          running: null,
        },
      ]);
      expect(model?.switches).toEqual([
        {
          id: "device:hab:SCANsat:0",
          partId: "hab",
          label: "KH-11",
          stopsWhenShort: {
            resource: "ElectricCharge",
            stopsAtOrBelow: 0.9 * 2 * 0.02,
            restartsAtShare: 0.25,
          },
          stopsBecause: { short: "not enough charge" },
        },
      ]);
      expect(model?.resources?.[0]).toEqual({
        partId: "hab",
        resource: "ElectricCharge",
        perSecond: -2,
        switch: "device:hab:SCANsat:0",
      });
    });

    it("names a scanner whose own module could not be found, rather than drawing on a device nobody else can name", () => {
      const model = withDevices([
        { partId: "hab", module: "KerbalismScansat", device: null, ordinal: null, title: "KH-11", ecRate: perSecond(2), running: null },
      ]);
      expect(model?.resources).toEqual([]);
      expect(model?.gaps).toContainEqual({ id: "not-predicted.KH-11", label: "KH-11 is not predicted" });
    });

    it("leaves a device not known where its state could not be read, and names one whose rate could not be read", () => {
      const model = withDevices([
        { partId: "hab", module: "GravityRing", device: "GravityRing", ordinal: 0, title: "Ring", ecRate: perSecond(1), running: null },
        { partId: "hab", module: "ECDrainViaPM", device: "ECDrainViaPM", ordinal: 0, title: "Drain", ecRate: null, running: true },
      ]);
      expect(model?.switches?.[0]).not.toHaveProperty("initially");
      expect(model?.gaps).toContainEqual({
        id: "not-predicted.Drain",
        label: "Drain is not predicted",
      });
    });
  });

  describe("devices whose draw depends on what the editor cannot see", () => {
    const withDevices = (devices: unknown[], physics?: unknown) =>
      buildSuppliesModel({
        "kerbalism.profile": profile,
        "editor.parts": craft,
        "kerbalism.editorPlan": {
          crewCount: value("count", 0),
          processes: [],
          devices,
          antennaSendingDraw: perSecond(0),
          antennaInternalDraw: perSecond(0),
          antennasNotRead: null,
        } as never,
        ...(physics ? { "editor.physics": physics as never } : {}),
      });

    it("gates a ground drill on landing, needs it deployed as well as running, and leaves its draw not known where it runs", () => {
      const model = withDevices([
        {
          partId: "hab",
          module: "Harvester",
          device: "Harvester",
          ordinal: 0,
          title: "Drill-O-Matic",
          ecRate: perSecond(1.5),
          running: true,
          actionLabel: "Start/Stop Drill",
          harvestType: 0,
          deployed: false,
          deployDevice: "ModuleAnimationGroup",
          deployOrdinal: 0,
          deployActions: [
            { label: "Deploy Drill", sets: "on" },
            { label: "Retract Drill", sets: "off" },
          ],
        },
      ]);
      expect(model?.switches?.map((s) => [s.id, s.initially])).toEqual([
        ["device:hab:Harvester:0", true],
        ["device:hab:ModuleAnimationGroup:0", false],
      ]);
      expect(model?.switches?.[1].actions).toEqual([
        { label: "Deploy Drill", sets: "on" },
        { label: "Retract Drill", sets: "off" },
      ]);
      expect(model?.gates).toEqual([
        { id: "drill.device:hab:Harvester:0", label: "Drill-O-Matic", anyOf: [{ landed: true }] },
      ]);
      expect(model?.processes?.[0]).toEqual({
        partId: "hab",
        inputs: { ElectricCharge: 1.5 },
        outputs: {},
        switch: "device:hab:Harvester:0",
        alsoSwitches: ["device:hab:ModuleAnimationGroup:0"],
        gate: "drill.device:hab:Harvester:0",
        notKnownWhile: [],
      });
    });

    it("gates an ocean drill on the bodies with an ocean only, and names it where the flags are not known", () => {
      const ocean = (bodies: unknown) =>
        buildSuppliesModel({
          "kerbalism.profile": { ...profile, environment: { bodies } } as never,
          "editor.parts": craft,
          "kerbalism.editorPlan": {
            crewCount: value("count", 0),
            processes: [],
            devices: [
              { partId: "hab", module: "Harvester", device: "Harvester", ordinal: 0, title: "Pump", ecRate: perSecond(1), running: true, harvestType: 1 },
            ],
          } as never,
        });
      expect(
        ocean({ Kerbin: { ocean: true }, Mun: { ocean: false }, Laythe: { ocean: true } })?.gates?.[0].anyOf,
      ).toEqual([{ bodyIn: ["Kerbin", "Laythe"], altitudeMax: 0 }]);
      expect(ocean({ Kerbin: {} })?.gaps).toContainEqual({ id: "not-predicted.Pump", label: "Pump is not predicted" });
    });

    it("gates an air drill on the air above its least pressure", () => {
      const model = withDevices([
        { partId: "hab", module: "Harvester", device: "Harvester", ordinal: 0, title: "Scoop", ecRate: perSecond(1), running: true, harvestType: 2, minPressure: value("kPa", 20) },
      ]);
      expect(model?.gates?.[0].anyOf).toEqual([{ inAtmosphere: true, staticPressureMin: 20 }]);
      expect(model?.processes?.[0]).not.toHaveProperty("alsoSwitches");
    });

    it("leaves a greenhouse's lamps not known while it is on, and names its crop", () => {
      const model = withDevices([
        { partId: "hab", module: "Greenhouse", device: "Greenhouse", ordinal: 0, title: "Greenhouse", ecRate: perSecond(2.5), running: true },
      ]);
      expect(model?.processes?.[0]).toMatchObject({ switch: "device:hab:Greenhouse:0", notKnownWhile: [] });
      expect(model?.gaps).toContainEqual({ id: "kerbalism.greenhouse", label: "Greenhouse crops are not predicted" });
    });

    it("draws nothing for a lab with no researcher in it, and leaves one with a researcher not known", () => {
      const lab = (researcherAboard: boolean | null) =>
        withDevices([
          { partId: "hab", module: "Laboratory", device: "Laboratory", ordinal: 0, title: "Lab", ecRate: perSecond(1), running: true, researcherAboard },
        ]);
      expect(lab(false)?.processes ?? []).toEqual([]);
      expect(lab(false)?.switches?.[0].id).toBe("device:hab:Laboratory:0");
      expect(lab(true)?.processes?.[0].notKnownWhile).toEqual([]);
      expect(lab(null)?.processes?.[0].notKnownWhile).toEqual([]);
    });

    it("draws landing gear's charge for the seconds the wheel takes to move, and names gear whose time is not known", () => {
      const gear = { partId: "hab", module: "Deploy", device: "ModuleWheelDeployment", ordinal: 0, title: "LY-10", ecRate: perSecond(0.04), running: true };
      const physics = (deploySeconds: number | null, retractSeconds: number | null) => ({
        parts: [{ id: "hab", wheel: { deploySeconds, retractSeconds } }],
      });
      expect(withDevices([gear], physics(2.5, 2.5))?.switches).toEqual([
        {
          id: "device:hab:ModuleWheelDeployment:0",
          partId: "hab",
          label: "LY-10",
          initially: true,
          whileChanging: { resource: "ElectricCharge", perSecond: -0.04, seconds: 2.5 },
        },
      ]);
      for (const p of [physics(null, null), physics(2, 3)])
        expect(withDevices([gear], p)?.gaps).toContainEqual({ id: "not-predicted.LY-10", label: "LY-10 is not predicted" });
    });
  });

  describe("process controllers as devices", () => {
    const controllers = (
      running: boolean | null,
      actionLabel?: string,
    ) =>
      buildSuppliesModel({
        "kerbalism.profile": profile,
        "editor.parts": craft,
        "kerbalism.editorPlan": {
          crewCount: value("count", 0),
          processes: [
            {
              partId: "hab",
              resource: "_Scrubber",
              running,
              ...(actionLabel ? { actionLabel } : {}),
            },
          ],
        } as never,
      });

    it("starts each controller on or off as the craft has it, and keeps its process in the model either way", () => {
      for (const running of [true, false]) {
        const model = controllers(running);
        expect(model?.switches).toEqual([
          {
            id: "device:hab:ProcessController:0",
            partId: "hab",
            label: "Scrubber",
            initially: running,
          },
        ]);
        expect(model?.processes?.[0].switch).toBe(
          "device:hab:ProcessController:0",
        );
      }
    });

    it("leaves a controller whose state could not be read not known, never on", () => {
      expect(controllers(null)?.switches?.[0]).not.toHaveProperty("initially");
    });

    it("toggles a controller through the start and stop action the part's menu names", () => {
      expect(controllers(true, "Start/Stop Scrubber")?.switches?.[0].actions).toEqual([
        { label: "Start/Stop Scrubber", sets: "toggle" },
      ]);
      expect(controllers(true)?.switches?.[0]).not.toHaveProperty("actions");
    });
  });

  it("dumps what the part's valve selects, and nothing on the valve that dumps nothing", () => {
    const craftWithRecycler = {
      parts: [part("hab", [], { _WaterRecycler: [1, 2] })],
    } as unknown as TopicPayload<"editor.parts">;
    const model = (valveIndex: number) =>
      buildSuppliesModel({
        "kerbalism.profile": profile,
        "editor.parts": craftWithRecycler,
        "kerbalism.editorPlan": {
          crewCount: value("count", 0),
          processes: [
            { partId: "hab", resource: "_WaterRecycler", running: true, valveIndex },
          ],
        } as never,
      })?.processes?.[0]?.dumps;
    expect(model(0)).toEqual([]);
    expect(model(1)).toEqual(["Water"]);
    expect(model(3)).toEqual(["Water", "Ammonia"]);
  });

  it("marks a supply the crew consumes running out, and the crew lost after it where the rule kills", () => {
    const conditions = build(2)?.conditions;
    expect(conditions?.map((c) => c.mark)).toEqual([
      "Food out",
      "Water out",
      "Oxygen out",
    ]);
    /* Food degenerates once per 10,800 s meal, so 30 meals; Water degenerates each second. */
    /* Rule.cs: a rule that is not building falls to 1 / (1 + max(interval, 1) * steps * 0.002) of itself, which is a factor of 0.002 times the seconds of the step, and never from a step shorter than the rule's interval. */
    expect(conditions?.[0].followedBy).toEqual({
      afterSeconds: 30 * 10_800,
      recoversPerStep: 0.002,
      recoveryStepAtLeast: 10_800,
      mark: "Crew lost, no Food for eating",
    });
    expect(conditions?.[1].followedBy).toEqual({
      afterSeconds: 100,
      recoversPerStep: 0.002,
      mark: "Crew lost, no Water for drinking",
    });
    expect(conditions?.[2].followedBy).toBeUndefined();
  });

  it("gives every crew rule's consequence Kerbalism's own recovery, so none is left to the continuous form", () => {
    const withConsequence = (build(2)?.conditions ?? []).filter((c) => c.followedBy);
    expect(withConsequence.length).toBeGreaterThan(0);
    for (const c of withConsequence) {
      expect(c.followedBy?.recoversPerStep, c.id).toBe(0.002);
      expect(c.followedBy?.recoversPerSecond, c.id).toBeUndefined();
    }
  });

  describe("each kerbal aboard in flight", () => {
    const spreading = (individuality: number | null) =>
      ({
        ...profile,
        rules: (profile.rules ?? []).map((r) =>
          r.name === "drinking" ? { ...r, individuality } : r,
        ),
      }) as unknown as TopicPayload<"kerbalism.profile">;
    const aboard = (
      rules: Record<string, unknown>[],
      withProfile: TopicPayload<"kerbalism.profile"> = profile,
    ) =>
      buildSuppliesModel({
        "kerbalism.profile": withProfile,
        "editor.parts": craft,
        "vessel.parts": craft as never,
        "kerbalism.editorPlan": { ...plan(rules.length), scene: "flight" } as never,
        "kerbalism.crew": rules.map((r, i) => ({
          name: `Kerbal${i}`,
          rules: [{ name: "drinking", ...r }],
        })) as never,
      });
    const consequence = (m: ReturnType<typeof aboard>, id: string) =>
      m?.conditions?.find((c) => c.id === id)?.followedBy;

    it("names a store for every level a kerbal starts the flight at, in the model and in both ends of its range", () => {
      const m = aboard(
        [
          { problem: 0.2, gainFactor: 1, drawFactor: 1 },
          { problem: 0, gainFactor: 1 },
        ],
        spreading(0.1),
      );
      expect(m?.bounds).toBeDefined();
      for (const built of [m, m?.bounds?.least, m?.bounds?.most]) {
        const levels = (built?.conditions ?? []).filter(
          (c) => c.followedBy?.startsAt !== undefined,
        );
        expect(levels.length).toBeGreaterThan(0);
        const named = levels.map((c) => c.followedBy?.store);
        expect(new Set(named).size).toBe(named.length);
        for (const store of named)
          expect(built?.stores).toContainEqual({ resource: store, capacity: 1 });
      }
      expect(consequence(m, "out.Water.Kerbal0")?.store).toBe("kerbalism.level.drinking.Kerbal0");
    });

    it("names the kerbal first in the warning and the danger as well, and leaves the editor's average crew unnamed", () => {
      const warned = {
        ...profile,
        rules: (profile.rules ?? []).map((r) =>
          r.name === "drinking"
            ? { ...r, warningThreshold: 0.33, dangerThreshold: 0.66 }
            : r,
        ),
      } as unknown as TopicPayload<"kerbalism.profile">;
      const m = aboard([{ problem: 0, gainFactor: 1, drawFactor: 1 }], warned);
      expect(
        consequence(m, "out.Water.Kerbal0")?.marks?.map((x) => x.mark),
      ).toEqual([
        "Kerbal0: crew warning, no Water for drinking",
        "Kerbal0: crew in danger, no Water for drinking",
      ]);
      const average = buildSuppliesModel({
        "kerbalism.profile": warned,
        "editor.parts": craft,
        "kerbalism.editorPlan": plan(1) as never,
      });
      expect(
        average?.conditions
          ?.find((c) => c.id === "out.Water")
          ?.followedBy?.marks?.map((x) => x.mark),
      ).toEqual([
        "Crew warning, no Water for drinking",
        "Crew in danger, no Water for drinking",
      ]);
    });

    it("gets a consequence of their own, named, scaled by their own gain", () => {
      const m = aboard([
        { problem: 0, gainFactor: 1, drawFactor: 1 },
        { problem: 0, gainFactor: 1.25, drawFactor: 1 },
      ]);
      expect(consequence(m, "out.Water.Kerbal0")?.afterSeconds).toBe(100);
      expect(consequence(m, "out.Water.Kerbal1")?.afterSeconds).toBe(80);
      expect(consequence(m, "out.Water.Kerbal1")?.mark).toBe(
        "Kerbal1: crew lost, no Water for drinking",
      );
      /* The resource's own mark stays one, without a consequence of its own. */
      expect(m?.conditions?.find((c) => c.id === "out.Water")?.followedBy).toBeUndefined();
    });

    it("draws what each kerbal's own multiplier says, summed", () => {
      const m = aboard([
        { problem: 0, gainFactor: 1, drawFactor: 1.01 },
        { problem: 0, gainFactor: 1, drawFactor: 0.99 },
      ]);
      expect(m?.resources?.find((r) => r.resource === "Water")?.perSecond).toBeCloseTo(
        -0.0005 * 2,
        12,
      );
      const skewed = aboard([
        { problem: 0, gainFactor: 1, drawFactor: 1.1 },
        { problem: 0, gainFactor: 1, drawFactor: 1 },
      ]);
      expect(
        skewed?.resources?.find((r) => r.resource === "Water")?.perSecond,
      ).toBeCloseTo(-0.0005 * 2.1, 12);
    });

    it("is a named gap, and no consequence, where a kerbal's gain was not read", () => {
      const m = aboard([
        { problem: 0, gainFactor: 1, drawFactor: 1 },
        { problem: 0, gainFactor: null, drawFactor: 1 },
      ]);
      expect(consequence(m, "out.Water.Kerbal0")).toBeDefined();
      expect(consequence(m, "out.Water.Kerbal1")).toBeUndefined();
      expect(m?.gaps?.map((g) => g.label)).toContain(
        "Drinking for Kerbal1 is not predicted",
      );
    });

    it("leaves the rule out and says so where a kerbal's draw and the rule's spread were both not read, rather than taking it as 1", () => {
      const m = aboard([
        { problem: 0, gainFactor: 1, drawFactor: 1 },
        { problem: 0, gainFactor: 1, drawFactor: null },
      ]);
      expect(m?.resources?.some((r) => r.resource === "Water")).toBe(false);
      expect(
        m?.conditions?.some((c) => c.id.startsWith("out.Water")),
      ).toBe(false);
      expect(m?.gaps?.map((g) => g.label)).toContain(
        "Drinking is not known, as a kerbal's own draw and the rule's spread were not read",
      );
      expect(m?.bounds).toBeUndefined();
    });

    it("builds the model at the middle with the two ends as its bounds where only the kerbal's draw was not read and the rule's spread was", () => {
      const m = aboard(
        [
          { problem: 0, gainFactor: 1, drawFactor: 1 },
          { problem: 0, gainFactor: 1, drawFactor: null },
        ],
        spreading(0.01),
      );
      const water = (model: ReturnType<typeof aboard> | undefined) =>
        model?.resources?.find((r) => r.resource === "Water")?.perSecond;
      expect(water(m)).toBeCloseTo(-0.0005 * 2, 12);
      expect(water(m?.bounds?.least)).toBeCloseTo(-0.0005 * 1.99, 12);
      expect(water(m?.bounds?.most)).toBeCloseTo(-0.0005 * 2.01, 12);
      expect(m?.bounds?.least.bounds).toBeUndefined();
    });

    it("has no bounds where every kerbal's draw was read", () => {
      expect(
        aboard(
          [
            { problem: 0, gainFactor: 1, drawFactor: 1 },
            { problem: 0, gainFactor: 1, drawFactor: 1.005 },
          ],
          spreading(0.01),
        )?.bounds,
      ).toBeUndefined();
    });
  });

  it("names a rule whose input was not read as not known, and draws and predicts nothing for it", () => {
    const unread = {
      ...profile,
      rules: (profile.rules ?? []).map((r) =>
        r.name === "eating" ? { ...r, input: null } : r,
      ),
    } as unknown as TopicPayload<"kerbalism.profile">;
    const model = buildSuppliesModel({
      "kerbalism.profile": unread,
      "editor.parts": craft,
      "kerbalism.editorPlan": plan(2),
    });
    expect(model?.gaps?.map((g) => g.label)).toContain(
      "Eating is not known, as its input was not read",
    );
    expect(model?.resources?.some((r) => r.resource === "Food")).toBe(false);
    expect(model?.conditions?.some((c) => c.id === "out.Food")).toBe(false);
  });

  describe("sending data home, in flight", () => {
    const flying = (
      transmission: Record<string, unknown> | null,
      plan: Record<string, unknown> = {},
    ) =>
      buildSuppliesModel({
        "kerbalism.profile": profile,
        "editor.parts": craft,
        "vessel.parts": craft as never,
        "kerbalism.editorPlan": {
          ...plan_(plan),
        } as never,
        ...(transmission ? { "kerbalism.transmission": transmission as never } : {}),
      });
    const plan_ = (over: Record<string, unknown>) => ({
      ...plan(2),
      scene: "flight",
      devices: [],
      experiments: [],
      ...over,
    });
    const figures = {
      ecActive: perSecond(2.357),
      ecIdle: perSecond(0.084),
      linked: true,
      deviceTransmit: true,
      flaggedData: value("MB", 3.5),
      dataRate: value("bit/s", 15_750),
    };
    const charge = (m: ReturnType<typeof flying> | undefined) =>
      m?.resources?.filter((r) => r.resource === "ElectricCharge") ?? [];
    const sending = (m: ReturnType<typeof flying> | undefined) =>
      m?.processes?.find((p) => p.inputs.ElectricCharge === 2.357 - 0.084 || Math.abs((p.inputs.ElectricCharge ?? 0) - (2.357 - 0.084)) < 1e-9);
    const labels = (m: ReturnType<typeof flying> | undefined) =>
      m?.gaps?.map((g) => g.label) ?? [];

    it("always draws the idle draw, and pays for sending only at the most end of a range, draining the data on the drives", () => {
      const m = flying(figures);
      expect(charge(m).some((r) => r.perSecond === -0.084)).toBe(true);
      /* The range is shown by the figures themselves, with no notice naming a cause. */
      expect(labels(m).filter((l) => /range|link/i.test(l))).toEqual([]);
      /* The least end sends nothing; the model itself and the most end send at the whole difference, 2.273 EC/s, while the data lasts. */
      expect(sending(m?.bounds?.least)).toBeUndefined();
      for (const end of [m, m?.bounds?.most]) {
        const process = sending(end);
        expect(process?.inputs.ElectricCharge).toBeCloseTo(2.273, 9);
        /* The link's 15,750 bits a second is 0.00196875 megabytes a second, and the store holds the 3.5 flagged. */
        expect(process?.inputs["kerbalism.drive.flagged"]).toBeCloseTo(15_750 / 8e6, 12);
        expect(end?.stores?.find((s) => s.resource === "kerbalism.drive.flagged")).toMatchObject({
          amount: 3.5,
        });
      }
      expect(charge(m?.bounds?.least).some((r) => r.perSecond === -0.084)).toBe(true);
    });

    it("gives the data that waits as the store's amount alone, so the model is the same as the data drains", () => {
      /* The live prediction leaves a store's amount out when it asks whether the model changed, and nothing else. */
      const withoutAmounts = (m: ReturnType<typeof flying>) =>
        JSON.stringify(m, (key, v) => (key === "amount" ? undefined : v));
      const drives = { driveFileCapacity: value("MB", 100), driveFileUnlimited: false };
      const full = flying(figures, drives);
      const less = flying({ ...figures, flaggedData: value("MB", 1.25) }, drives);
      expect(withoutAmounts(less)).toBe(withoutAmounts(full));
      expect(less?.stores?.find((s) => s.resource === "kerbalism.drive.flagged")).toEqual({
        resource: "kerbalism.drive.flagged",
        capacity: 100,
        amount: 1.25,
        label: "Data waiting to be sent",
      });
      /* The store only drains, so drives of no stated size need no size of their own. */
      for (const over of [{ driveFileUnlimited: true, driveFileCapacity: null }, {}])
        expect(
          flying(figures, over)?.stores?.find((s) => s.resource === "kerbalism.drive.flagged")?.capacity,
        ).toBe(Number.MAX_SAFE_INTEGER);
    });

    it("draws the whole difference with no end to it where something on the craft records more, the data on the drives unread, or the rate not known", () => {
      const scanning = flying(figures, {
        devices: [{ partId: "pod", module: "KerbalismScansat", device: "d", ordinal: 0, ecRate: perSecond(1), running: true }],
      });
      const process = sending(scanning);
      expect(process?.inputs["kerbalism.drive.flagged"]).toBeUndefined();
      expect(scanning?.stores?.some((s) => s.resource === "kerbalism.drive.flagged")).toBeFalsy();
      const unread = flying({ ...figures, flaggedData: null });
      expect(sending(unread)?.inputs["kerbalism.drive.flagged"]).toBeUndefined();
      expect(unread?.bounds).toBeDefined();
    });

    it("sends at the most end from the moment a recorder is first switched on, and nothing before, where the craft holds no data", () => {
      const scanner = (partId: string, running: boolean) => ({
        partId,
        module: "KerbalismScansat",
        device: "KerbalismScansat",
        ordinal: 0,
        ecRate: perSecond(1),
        running,
      });
      for (const devices of [[scanner("pod", false)], [scanner("pod", false), scanner("tank", true)]]) {
        const most = flying({ ...figures, flaggedData: value("MB", 0) }, { devices })?.bounds?.most;
        const process = sending(most);
        /* No switch of its own: the data a stopped scanner left on the drives is still sent. */
        expect(process?.switch).toBeUndefined();
        expect(process?.scaledBy).toBe("kerbalism.sending.begun");
        expect(most?.stores?.find((s) => s.resource === "kerbalism.sending.begun")).toEqual({
          resource: "kerbalism.sending.begun",
          capacity: 1,
          label: "Whether sending home has started",
        });
        const begins = most?.processes?.filter((p) => "kerbalism.sending.begun" in p.outputs) ?? [];
        expect(begins.map((p) => p.switch)).toEqual(devices.map((d) => `device:${d.partId}:KerbalismScansat:0`));
        /* A switch that is not known leaves the charge not known through the store the sending names. */
        expect(process?.inputs["kerbalism.sending.begun"]).toBe(0);
      }
    });

    it("sends at the most end from the start where data already waits, is unread, or a recorder has no switch", () => {
      const scanner = { partId: "pod", module: "KerbalismScansat", device: "KerbalismScansat", ordinal: 0, ecRate: perSecond(1), running: false };
      for (const m of [
        flying(figures, { devices: [scanner] }),
        flying({ ...figures, flaggedData: null }, { devices: [scanner] }),
        flying({ ...figures, flaggedData: value("MB", 0) }, { devices: [{ ...scanner, ordinal: null }] }),
      ]) {
        const process = sending(m?.bounds?.most);
        expect(process).toBeDefined();
        expect(process?.switch).toBeUndefined();
        expect(process?.scaledBy).toBeUndefined();
        expect(m?.bounds?.most?.stores?.some((s) => s.resource === "kerbalism.sending.begun")).toBeFalsy();
      }
    });

    it("pays for nothing where no data waits and nothing records more, whatever the link does", () => {
      const m = flying({ ...figures, flaggedData: value("MB", 0) });
      expect(sending(m)).toBeUndefined();
      expect(m?.bounds).toBeUndefined();
      expect(charge(m).some((r) => r.perSecond === -0.084)).toBe(true);
    });

    it("says nothing is sent while the transmit device is off, and draws the idle draw only", () => {
      const m = flying({ ...figures, deviceTransmit: false });
      expect(sending(m)).toBeUndefined();
      expect(labels(m)).toContain(SENDING_DEVICE_OFF);
      expect(charge(m).some((r) => r.perSecond === -0.084)).toBe(true);
    });

    it("leaves the charge not known, with the reason, where a figure was not read, never 0", () => {
      for (const [over, reason] of [
        [{ ecIdle: null }, "the antennas' idle draw"],
        [{ ecActive: null }, "the antennas' sending draw"],
        [{ deviceTransmit: null }, "whether the transmit device is on"],
      ] as const) {
        const m = flying({ ...figures, ...over });
        expect(labels(m)).toContain(`Data sent home is not known, as ${reason} was not read`);
        expect(
          m?.processes?.some((p) => p.notKnownWhile !== undefined && "ElectricCharge" in p.inputs && p.inputs.ElectricCharge === 0),
        ).toBe(true);
      }
      const none = flying(null);
      expect(labels(none)).toContain("Data sent home is not known, as the craft's transmission figures were not read");
    });

    it("says it is not known where the sending draw is below the idle draw, which the game would bill as a gain", () => {
      const m = flying({ ...figures, ecActive: perSecond(0.05) });
      expect(labels(m)).toContain(
        "Data sent home is not known, as the antennas' sending draw is below their idle draw",
      );
    });

    it("sums the antennas from the parts in the editor, the settings applied, and pays for sending only where the craft records data", () => {
      const editor = (over: Record<string, unknown>, devices: unknown[] = []) =>
        buildSuppliesModel({
          "kerbalism.profile": {
            ...profile,
            environment: {
              ...profile.environment,
              transmitterActiveEcFactor: 1,
              transmitterPassiveEcFactor: 0.1,
            },
          } as never,
          "editor.parts": craft,
          "kerbalism.editorPlan": {
            ...plan(2),
            devices,
            antennaSendingDraw: perSecond(2.4),
            antennaInternalDraw: perSecond(0.05),
            antennasNotRead: null,
            ...over,
          } as never,
        });
      const quiet = editor({});
      /* (0.05 + 2.4) x 0.1 */
      expect(charge(quiet).some((r) => Math.abs(r.perSecond + 0.245) < 1e-9)).toBe(true);
      expect(quiet?.bounds).toBeUndefined();
      const scanning = editor({}, [
        { partId: "pod", module: "KerbalismScansat", device: "d", ordinal: 0, ecRate: perSecond(1), running: true },
      ]);
      expect(scanning?.bounds).toBeDefined();
      expect(sending(scanning?.bounds?.least)).toBeUndefined();
      expect(
        scanning?.bounds?.most?.processes?.some(
          (p) => Math.abs((p.inputs.ElectricCharge ?? 0) - (2.4 - 0.245)) < 1e-9,
        ),
      ).toBe(true);
    });

    it("leaves the editor's charge not known, naming the member, where a RealAntennas antenna could not be read", () => {
      const m = buildSuppliesModel({
        "kerbalism.profile": profile,
        "editor.parts": craft,
        "kerbalism.editorPlan": {
          ...plan(2),
          antennaSendingDraw: perSecond(0),
          antennaInternalDraw: perSecond(0),
          realAntennasIdleDraw: perSecond(0.02),
          antennasNotRead: "a RealAntennas antenna's RAAntenna.IdlePowerDraw could not be read",
        } as never,
      });
      expect(labels(m)).toContain(
        "Data sent home is not known, as a RealAntennas antenna's RAAntenna.IdlePowerDraw could not be read",
      );
    });

    it("settles stock's line that the antennas draw nothing wherever it deals with them, and leaves it for a craft with none", () => {
      const editor = (over: Record<string, unknown>) =>
        buildSuppliesModel({
          "kerbalism.profile": {
            ...profile,
            environment: { ...profile.environment, transmitterActiveEcFactor: 1, transmitterPassiveEcFactor: 0.1 },
          } as never,
          "editor.parts": craft,
          "kerbalism.editorPlan": {
            ...plan(2),
            antennaSendingDraw: perSecond(0),
            antennaInternalDraw: perSecond(0),
            antennasNotRead: null,
            ...over,
          } as never,
        }) as { settles?: readonly string[] } | null;
      expect(editor({ antennaSendingDraw: perSecond(2.4) })?.settles).toEqual(["transmission-draw"]);
      expect(
        editor({
          realAntennasIdleDraw: perSecond(0.03),
          realAntennasSendingDrawLeast: perSecond(0.05),
          realAntennasSendingDrawMost: perSecond(2),
        })?.settles,
      ).toEqual(["transmission-draw"]);
      /* An antenna not read says itself why the charge is not known, so stock's line would contradict that too. */
      expect(editor({ antennasNotRead: "a RealAntennas antenna's RAAntenna could not be read" })?.settles).toEqual([
        "transmission-draw",
      ]);
      expect(editor({})?.settles).toBeUndefined();
      expect(
        editor({ realAntennasIdleDraw: perSecond(0), realAntennasSendingDrawLeast: null, realAntennasSendingDrawMost: null })
          ?.settles,
      ).toBeUndefined();
      expect((flying(figures) as { settles?: readonly string[] } | null)?.settles).toEqual(["transmission-draw"]);
    });

    it("stands in for the RealAntennas Uplink's idle draw wherever it bills the antennas, since with Kerbalism the game bills it once, through Kerbalism", () => {
      const editor = (over: Record<string, unknown>) =>
        buildSuppliesModel({
          "kerbalism.profile": profile,
          "editor.parts": craft,
          "kerbalism.editorPlan": {
            ...plan(2),
            antennaSendingDraw: perSecond(0),
            antennaInternalDraw: perSecond(0),
            antennasNotRead: null,
            ...over,
          } as never,
        });
      const ra = editor({
        realAntennasIdleDraw: perSecond(0.0234),
        realAntennasSendingDrawLeast: perSecond(2.274278),
        realAntennasSendingDrawMost: perSecond(22.74278),
      });
      expect(ra?.replaces).toEqual(["realantennas.idle"]);
      expect(charge(ra).filter((r) => Math.abs(r.perSecond + 0.0234) < 1e-9)).toHaveLength(1);
      /* No RealAntennas antenna enabled: the game's handler bills none, disabled ones included, and stock's line that nothing is drawn holds. */
      const none = editor({
        realAntennasIdleDraw: perSecond(0),
        realAntennasSendingDrawLeast: null,
        realAntennasSendingDrawMost: null,
      }) as { replaces?: readonly string[]; settles?: readonly string[] } | null;
      expect(none?.replaces).toEqual(["realantennas.idle"]);
      expect(none?.settles).toBeUndefined();
      expect(editor({})?.replaces).toBeUndefined();
      expect(flying(figures)?.replaces).toEqual(["realantennas.idle"]);
    });

    it("draws the idle draw alone at its least and in the model itself where what is sent is not predicted", () => {
      for (const over of [
        { antennaSendingDraw: perSecond(2.4), antennaInternalDraw: perSecond(0.05) },
        {
          realAntennasIdleDraw: perSecond(0.0234),
          realAntennasSendingDrawLeast: perSecond(2.274278),
          realAntennasSendingDrawMost: perSecond(22.74278),
        },
      ]) {
        const m = buildSuppliesModel({
          "kerbalism.profile": {
            ...profile,
            environment: { ...profile.environment, transmitterActiveEcFactor: 1, transmitterPassiveEcFactor: 0.1 },
          } as never,
          "editor.parts": craft,
          "kerbalism.editorPlan": {
            ...plan(2),
            devices: [{ partId: "pod", module: "KerbalismScansat", device: "d", ordinal: 0, ecRate: perSecond(1), running: true }],
            antennaSendingDraw: perSecond(0),
            antennaInternalDraw: perSecond(0),
            antennasNotRead: null,
            ...over,
          } as never,
        });
        const ra = "realAntennasIdleDraw" in over;
        const idle = ra ? 0.0234 : (2.4 + 0.05) * 0.1;
        const cost = ra ? 22.74278 : 2.4 - idle;
        const pays = (end: typeof m | undefined) =>
          end?.processes?.some((p) => Math.abs((p.inputs.ElectricCharge ?? 0) - cost) < 1e-9) ?? false;
        for (const end of [m, m?.bounds?.least]) {
          expect(charge(end).some((r) => Math.abs(r.perSecond + idle) < 1e-9)).toBe(true);
          expect(pays(end)).toBe(false);
        }
        expect(pays(m?.bounds?.most)).toBe(true);
      }
    });

    it("bills RealAntennas antennas as given in the editor, the most end sending on the costliest antenna", () => {
      const editor = (over: Record<string, unknown>, devices: unknown[] = []) =>
        buildSuppliesModel({
          /* Factors that would show if they were wrongly applied. */
          "kerbalism.profile": {
            ...profile,
            environment: {
              ...profile.environment,
              transmitterActiveEcFactor: 3,
              transmitterPassiveEcFactor: 0.1,
            },
          } as never,
          "editor.parts": craft,
          "kerbalism.editorPlan": {
            ...plan(2),
            devices,
            antennaSendingDraw: perSecond(0),
            antennaInternalDraw: perSecond(0),
            realAntennasIdleDraw: perSecond(0.03),
            realAntennasSendingDrawLeast: perSecond(0.05),
            realAntennasSendingDrawMost: perSecond(2),
            antennasNotRead: null,
            ...over,
          } as never,
        });
      const quiet = editor({});
      expect(labels(quiet).some((l) => l.startsWith("Data sent home is not known"))).toBe(false);
      expect(charge(quiet).some((r) => Math.abs(r.perSecond + 0.03) < 1e-9)).toBe(true);
      const scanning = editor({}, [
        { partId: "pod", module: "KerbalismScansat", device: "d", ordinal: 0, ecRate: perSecond(1), running: true },
      ]);
      const costs = (m: typeof scanning | undefined) =>
        m?.processes?.map((p) => p.inputs.ElectricCharge ?? 0) ?? [];
      const has = (m: typeof scanning | undefined, x: number) => costs(m).some((c) => Math.abs(c - x) < 1e-9);
      /* What is sent is not predicted with a scanner recording, so only the most end pays, on the costliest antenna. */
      expect(has(scanning?.bounds?.least, 2)).toBe(false);
      expect(has(scanning, 2)).toBe(false);
      expect(has(scanning?.bounds?.most, 2)).toBe(true);
      const none = editor({
        realAntennasIdleDraw: perSecond(0),
        realAntennasSendingDrawLeast: null,
        realAntennasSendingDrawMost: null,
      });
      expect(labels(none).some((l) => l.startsWith("Data sent home is not known"))).toBe(false);
      expect(charge(none).some((r) => Math.abs(r.perSecond + 0.03) < 1e-9)).toBe(false);
    });
  });

  describe("stress, a rule that ends in a breakdown, as a level the plan tags", () => {
    const environment = {
      stressBreakdowns: true,
      comfortLivingSpace: 20,
      comfortFirmGround: 0.1,
      comfortNotAlone: 0.3,
      comfortCallHome: 0.2,
      comfortExercise: 0.2,
      comfortPanorama: 0.1,
      comfortPlants: 0.1,
      pressureFactor: 10,
      stressExperienceBonus: 0.1,
    };
    const stressRule = {
      name: "stress",
      title: "stress",
      input: "",
      breakdown: true,
      degeneration: perSecond(4.63e-9),
      fatalThreshold: units(1),
      warningThreshold: units(0.33),
      dangerThreshold: units(0.66),
      modifiers: ["living_space", "comfort", "pressure"],
    };
    const stressed = (
      over: {
        environment?: object;
        extraProcesses?: object[];
        plan?: object;
        crew?: object[];
        rule?: object;
      } = {},
    ) =>
      buildSuppliesModel({
        "kerbalism.profile": {
          ...profile,
          rules: [
            ...(profile.rules ?? []).filter((r) => r.name !== "stress"),
            { ...stressRule, ...over.rule },
          ],
          processes: [...(profile.processes ?? []), ...(over.extraProcesses ?? [])],
          environment: { ...environment, ...over.environment },
        } as unknown as TopicPayload<"kerbalism.profile">,
        "editor.parts": {
          parts: [
            part("pod", ["ModuleCommand"], { Atmosphere: [20_000, 20_000], Food: [1, 1], Water: [1, 1], Oxygen: [1, 1] }),
          ],
        } as never,
        "vessel.parts": {
          parts: [
            part("pod", ["ModuleCommand"], { Atmosphere: [20_000, 20_000], Food: [1, 1], Water: [1, 1], Oxygen: [1, 1] }),
          ],
        } as never,
        "kerbalism.editorPlan": {
          ...plan(2, []),
          comfortBonuses: [],
          hasComms: false,
          gravityRingDeployed: false,
          ...over.plan,
        } as never,
        ...(over.crew ? { "kerbalism.crew": over.crew as never } : {}),
      });
    const stressOf = (m: ReturnType<typeof stressed>, id = "stress") =>
      m?.conditions?.find((c) => c.id === id);
    const labels = (m: ReturnType<typeof stressed>) =>
      m?.gaps?.map((g) => g.label) ?? [];

    it("climbs once an interval for a rule with one, as a rule that ends in a crew loss does", () => {
      const each = stressOf(stressed())?.followedBy?.afterSeconds ?? 0;
      const hourly = stressOf(stressed({ rule: { interval: value("s", 3_600) } }))?.followedBy?.afterSeconds ?? 0;
      expect(hourly / each).toBeCloseTo(3_600, 6);
    });

    it("climbs at the rule's rate times its keywords, with the comfort and the pressure taken at each step", () => {
      const m = stressed();
      /* 20 m3 for two kerbals is 10 each of the ideal 20, so the living space is 0.5 and doubles the rate. */
      /* The crew is not assigned, so the experience is taken at the middle, level 2.5: resistance 1.25. */
      expect(stressOf(m)?.followedBy?.afterSeconds).toBeCloseTo((1.25 * 1) / (4.63e-9 * 2), 0);
      expect(stressOf(m)?.followedBy?.scaledBy).toEqual([
        /* Comfort is 0.1 plus 0.3 for company, 0.4 flying, and 0.5 with firm ground under it. */
        { kind: "landed", valueWhere: 1 / 0.5, valueElsewhere: 1 / 0.4 },
        /* No pressure control runs, so the profile's factor holds wherever the air is not breathable. */
        { kind: "breathable", valueWhere: 1, valueElsewhere: 10 },
      ]);
      expect(stressOf(m)?.followedBy).toMatchObject({
        marks: [
          { at: 0.33, mark: STRESS_RISING },
          { at: 0.66, mark: STRESS_HIGH },
        ],
        mark: STRESS_LIMIT,
        tone: "caution",
      });
      expect(stressOf(m)?.followedBy?.startsAt).toBeUndefined();
    });

    describe("where the flight knows the route home along its path", () => {
      const comfortOf = (m: ReturnType<typeof stressed> | PredictionModel | undefined) =>
        (stressOf(m as ReturnType<typeof stressed>)?.followedBy?.scaledBy ?? []).filter(
          (f) => f.kind === "landed",
        );

      it("takes the call home from the flight's own contact, with the reading's flag only where the route is not known", () => {
        const m = stressed();
        /* The model for a flight with no route swept is as before, by the reading's flag. */
        expect(comfortOf(m)).toEqual([{ kind: "landed", valueWhere: 1 / 0.5, valueElsewhere: 1 / 0.4 }]);
        /* Comfort is 0.4 flying and 0.5 landed, and 0.2 more of each with a call home. */
        expect(comfortOf(m?.linked)).toEqual([
          { kind: "landed", valueWhere: 1 / (0.4 + 0.2 + 0.1), valueElsewhere: 1 / (0.4 + 0.2), inContact: true, whileContactNotKnown: "no-contact" },
          { kind: "landed", valueWhere: 1 / 0.5, valueElsewhere: 1 / 0.4, inContact: false, whileContactNotKnown: "no-contact" },
        ]);
        const linked = stressed({ plan: { hasComms: true } })?.linked;
        expect(comfortOf(linked).map((f) => (f as { whileContactNotKnown?: string }).whileContactNotKnown)).toEqual([
          "in-contact",
          "in-contact",
        ]);
        expect(stressOf(linked as never)?.followedBy?.afterSeconds).toBe(
          stressOf(m?.linked as never)?.followedBy?.afterSeconds,
        );
      });

      it("gives the stretch where the route is not known as a range, from no call home to one throughout", () => {
        const linked = stressed()?.linked;
        const taken = (end: PredictionModel | undefined) =>
          comfortOf(end).map((f) => (f as { whileContactNotKnown?: string }).whileContactNotKnown);
        expect(taken(linked?.bounds?.least)).toEqual(["no-contact", "no-contact"]);
        expect(taken(linked?.bounds?.most)).toEqual(["in-contact", "in-contact"]);
      });

      it("keeps a firm floor that is always there in both cases of the route", () => {
        const linked = stressed({ plan: { gravityRingDeployed: true } })?.linked;
        expect(comfortOf(linked)).toEqual([
          { kind: "landed", valueWhere: 1 / (0.4 + 0.2 + 0.1), valueElsewhere: 1 / (0.4 + 0.2 + 0.1), inContact: true, whileContactNotKnown: "no-contact" },
          { kind: "landed", valueWhere: 1 / 0.5, valueElsewhere: 1 / 0.5, inContact: false, whileContactNotKnown: "no-contact" },
        ]);
      });

      it("has no such variant where the craft's own module gives the call home, or the save gives it no weight", () => {
        expect(stressed({ plan: { comfortBonuses: ["call-home"] } })?.linked).toBeUndefined();
        expect(stressed({ environment: { comfortCallHome: 0 } })?.linked).toBeUndefined();
      });
    });

    it("takes a firm floor under a deployed gravity ring as always there, and no pressure factor where a running process makes air", () => {
      const m = stressed({
        plan: { gravityRingDeployed: true },
        extraProcesses: [
          { name: "pressure control", modifiers: [], inputs: {}, outputs: { Atmosphere: 0.1 } },
        ],
      });
      /* Comfort is 0.5 whatever the place, which folds into the rate with the living space: 2 x 2. */
      expect(stressOf(m)?.followedBy?.afterSeconds).toBeCloseTo(1.25 / (4.63e-9 * 4), 0);
      expect(stressOf(m)?.followedBy?.scaledBy).toBeUndefined();
    });

    it("says nothing where the save has breakdowns off", () => {
      const m = stressed({ environment: { stressBreakdowns: false } });
      expect(stressOf(m)).toBeUndefined();
      expect(labels(m).join("|")).not.toMatch(/Stress/);
    });

    it("is not known, with its reason, where a setting or a figure of the craft was not read, never low", () => {
      const unread = (m: ReturnType<typeof stressed>, label: string) => {
        expect(stressOf(m)).toBeUndefined();
        expect(labels(m)).toContain(label);
      };
      unread(
        stressed({ environment: { stressBreakdowns: null } }),
        "Stress is not known, as the save's breakdown setting was not read",
      );
      unread(
        stressed({ environment: { comfortNotAlone: null } }),
        "Stress is not known, as the save's comfort settings were not read",
      );
      unread(
        stressed({ environment: { comfortLivingSpace: null } }),
        "Stress is not known, as the save's ideal living space was not read",
      );
      unread(
        stressed({ environment: { pressureFactor: null } }),
        "Stress is not known, as the profile's pressure factor was not read",
      );
      unread(
        stressed({ plan: { comfortBonuses: null } }),
        "Stress is not known, as the craft's comfort modules were not read",
      );
    });

    it("carries the experience of a crew not yet assigned as a range, level 0 to level 5, in the model's bounds", () => {
      const m = stressed();
      const after = (model: typeof m | undefined) =>
        stressOf(model ?? null)?.followedBy?.afterSeconds ?? 0;
      /* Resistance is one plus the level times the bonus: 1 at level 0, 1.5 at level 5. */
      expect(after(m?.bounds?.least)).toBeCloseTo(1 / (4.63e-9 * 2), 0);
      expect(after(m?.bounds?.most)).toBeCloseTo(1.5 / (4.63e-9 * 2), 0);
      expect(m?.bounds?.least.bounds).toBeUndefined();
    });

    it("has no experience range where the save's bonus is 0, and is not known where it was not read", () => {
      expect(stressed({ environment: { stressExperienceBonus: 0 } })?.bounds).toBeUndefined();
      const unread = stressed({ environment: { stressExperienceBonus: null } });
      expect(stressOf(unread)).toBeUndefined();
      expect(labels(unread)).toContain(
        "Stress is not known, as the save's stress experience bonus was not read",
      );
    });

    it("says in flight that a spinning habitat's firm floor is not counted, and not in the editor", () => {
      const flight = stressed({
        plan: { scene: "flight" },
        crew: [{ name: "Jeb", rules: [{ name: "stress", problem: 0, gainFactor: 1 }] }],
      });
      expect(labels(flight)).toContain(SPIN_NOT_COUNTED);
      expect(labels(stressed())).not.toContain(SPIN_NOT_COUNTED);
      /* In flight the game's own gain per kerbal has the experience in, so there is no range. */
      expect(flight?.bounds).toBeUndefined();
    });

    it("gives each kerbal in flight a level of their own, from their own gain and where they stand", () => {
      const m = stressed({
        plan: { scene: "flight" },
        crew: [
          { name: "Jeb", rules: [{ name: "stress", problem: 0.4, gainFactor: 1.2 }] },
          { name: "Val", rules: [{ name: "stress", problem: 0.1, gainFactor: 0.8 }] },
        ],
      });
      const jeb = stressOf(m, "stress.Jeb")?.followedBy;
      const val = stressOf(m, "stress.Val")?.followedBy;
      expect(jeb?.startsAt).toBe(0.4);
      expect(val?.startsAt).toBe(0.1);
      expect((val?.afterSeconds ?? 0) / (jeb?.afterSeconds ?? 1)).toBeCloseTo(1.2 / 0.8, 9);
      expect(jeb?.mark).toBe("Jeb: stress at its limit, a breakdown follows");
      expect(jeb?.marks?.[1].mark).toBe("Jeb: high stress, breakdowns likely");
    });

    it("holds each kerbal's level in a store of its own, which the level's condition names", () => {
      const m = stressed({
        plan: { scene: "flight" },
        crew: [
          { name: "Jeb", rules: [{ name: "stress", problem: 0.4, gainFactor: 1.2 }] },
          { name: "Val", rules: [{ name: "stress", problem: 0.1, gainFactor: 0.8 }] },
        ],
      });
      expect(stressOf(m, "stress.Jeb")?.followedBy?.store).toBe("kerbalism.level.stress.Jeb");
      expect(stressOf(m, "stress.Val")?.followedBy?.store).toBe("kerbalism.level.stress.Val");
      expect(m?.stores).toContainEqual({ resource: "kerbalism.level.stress.Jeb", capacity: 1 });
      expect(m?.stores).toContainEqual({ resource: "kerbalism.level.stress.Val", capacity: 1 });
      /* In the editor nobody is aboard, so there is no level to hold. */
      expect(stressOf(stressed())?.followedBy?.store).toBeUndefined();
      expect((stressed()?.stores ?? []).filter((s) => s.resource.startsWith("kerbalism.level."))).toEqual([]);
    });
  });

  describe("a rule's levels on the way to fatal", () => {
    const leveled = {
      ...profile,
      rules: (profile.rules ?? []).map((r) =>
        r.name === "drinking"
          ? { ...r, warningThreshold: units(0.33), dangerThreshold: units(0.66) }
          : r,
      ),
    } as unknown as TopicPayload<"kerbalism.profile">;
    const model = (extra: object = {}, scene?: string) =>
      buildSuppliesModel({
        "kerbalism.profile": leveled,
        "editor.parts": craft,
        "vessel.parts": craft as never,
        "kerbalism.editorPlan": { ...plan(2), ...(scene ? { scene } : {}) } as never,
        ...extra,
      });
    const water = (m: ReturnType<typeof model>) =>
      m?.conditions?.find((c) => c.id === "out.Water")?.followedBy;

    it("marks the warning and danger levels as shares of the fatal threshold", () => {
      expect(water(model())?.marks).toEqual([
        { at: 0.33, mark: "Crew warning, no Water for drinking" },
        { at: 0.66, mark: "Crew in danger, no Water for drinking" },
      ]);
    });

    it("marks nothing for a level the profile did not give, which is not 0", () => {
      expect(
        model()?.conditions?.find((c) => c.id === "out.Food")?.followedBy?.marks,
      ).toBeUndefined();
    });

    it("starts from the worst kerbal's level in flight, and from nothing in the editor", () => {
      const crew = {
        "kerbalism.crew": [
          {
            name: "Jeb",
            rules: [{ name: "drinking", problem: 0.2, gainFactor: 1, drawFactor: 1 }],
          },
          {
            name: "Val",
            rules: [{ name: "drinking", problem: 0.5, gainFactor: 1, drawFactor: 1 }],
          },
        ],
      } as never;
      const kerbal = (name: string) =>
        model(crew, "flight")?.conditions?.find(
          (c) => c.id === `out.Water.${name}`,
        )?.followedBy;
      expect(kerbal("Jeb")?.startsAt).toBe(0.2);
      expect(kerbal("Val")?.startsAt).toBe(0.5);
      expect(water(model(crew))?.startsAt).toBeUndefined();
    });
  });

  it("leaves out the crew's draw and its consequence when nobody is assigned", () => {
    const model = build(0);
    expect(model?.resources).toEqual([]);
    expect(model?.processes?.some((p) => p.partId === "pod")).toBe(false);
    expect(model?.conditions?.every((c) => c.followedBy === undefined)).toBe(true);
  });

  it("builds nothing before the profile, the craft or the crew is known, or when nothing draws", () => {
    expect(buildSuppliesModel({ "editor.parts": craft })).toBeNull();
    expect(buildSuppliesModel({ "kerbalism.profile": profile })).toBeNull();
    expect(
      buildSuppliesModel({
        "kerbalism.profile": profile,
        "editor.parts": craft,
      }),
    ).toBeNull();
    expect(
      buildSuppliesModel({
        "kerbalism.profile": profile,
        "editor.parts": { parts: [part("hab", [], {})] } as never,
        "kerbalism.editorPlan": plan(0, []),
      }),
    ).toBeNull();
  });

  describe("modifier keywords", () => {
    const withProfile = (
      rules: unknown[],
      processes: unknown[],
      held: Record<string, [number, number]> = {},
      crew = 2,
    ) =>
      buildSuppliesModel({
        "kerbalism.profile": { rules, processes } as never,
        "editor.parts": {
          parts: [part("pod", ["ModuleCommand"], held)],
        } as never,
        "kerbalism.editorPlan": plan(crew, []),
      });

    it("runs a rule under non_breathable only where the air is not breathable", () => {
      const model = withProfile(
        [
          {
            name: "breathing",
            input: "Oxygen",
            ratePerSecond: perSecond(0.002),
            modifiers: ["non_breathable"],
          },
        ],
        [],
      );
      expect(model?.processes).toEqual([
        {
          partId: "pod",
          inputs: { Oxygen: 0.004 },
          outputs: {},
          factors: [{ kind: "breathable", invert: true }],
        },
      ]);
    });

    it("divides by the crew for per_capita, and multiplies by the habitat's volume and surface", () => {
      const model = withProfile(
        [],
        [
          {
            name: "atmo leaks",
            modifiers: ["surface", "non_breathable"],
            inputs: { Atmosphere: perSecond(0.001) },
            outputs: {},
          },
          {
            name: "per head",
            modifiers: ["per_capita", "volume"],
            inputs: { Water: perSecond(1) },
            outputs: {},
          },
        ],
        { Atmosphere: [4000, 4000], Shielding: [30, 30] },
        2,
      );
      expect(model?.processes).toEqual([
        {
          partId: "pod",
          inputs: { Atmosphere: 0.03 },
          outputs: {},
          dumps: [],
          factors: [{ kind: "breathable", invert: true }],
        },
        { partId: "pod", inputs: { Water: 2 }, outputs: {}, dumps: [] },
      ]);
    });

    it("leaves out a recipe whose keyword depends on the craft in flight, and names it", () => {
      const model = withProfile(
        [
          {
            name: "climatization",
            input: "ElectricCharge",
            ratePerSecond: perSecond(0.01),
            modifiers: ["temperature", "volume", "per_capita"],
          },
          { name: "eating", input: "Food", ratePerSecond: perSecond(0.001) },
        ],
        [],
        { Atmosphere: [4000, 4000] },
      );
      expect(model?.resources).toEqual([
        { partId: "pod", resource: "Food", perSecond: -0.002 },
      ]);
      expect(model?.gaps).toEqual([
        {
          id: "not-predicted.climatization",
          label: "Climatization is not predicted",
        },
      ]);
    });

    it("names no gap for a rule scaled by volume on a craft with no habitat, as it draws nothing there", () => {
      const model = withProfile(
        [
          {
            name: "climatization",
            input: "ElectricCharge",
            ratePerSecond: perSecond(0.01),
            modifiers: ["temperature", "volume", "per_capita"],
          },
          { name: "eating", input: "Food", ratePerSecond: perSecond(0.001) },
        ],
        [],
      );
      expect(model?.gaps).toEqual([]);
      expect(model?.resources).toEqual([
        { partId: "pod", resource: "Food", perSecond: -0.002 },
      ]);
    });

    it("has no gap when every recipe could be predicted", () => {
      expect(withProfile([{ name: "eating", input: "Food", ratePerSecond: perSecond(0.001) }], [])?.gaps).toEqual([]);
    });
  });

  describe("pressure control", () => {
    const pressureProfile = {
      rules: [],
      processes: [
        {
          name: "pressure control",
          modifiers: ["_PressureControl", "non_breathable"],
          inputs: {
            ElectricCharge: perSecond(0.00858),
            Nitrogen: perSecond(0.35),
          },
          outputs: { Atmosphere: perSecond(0.35) },
        },
      ],
    } as unknown as TopicPayload<"kerbalism.profile">;
    const pressure = (
      capacity: number,
      running: boolean,
      held: Record<string, [number, number]> = {},
    ) =>
      buildSuppliesModel({
        "kerbalism.profile": pressureProfile,
        "editor.parts": {
          parts: [
            part("pod", ["ModuleCommand"], {
              _PressureControl: [capacity, capacity],
              Nitrogen: [10, 10],
              ...held,
            }),
          ],
        } as never,
        "kerbalism.editorPlan": plan(1, [
          { partId: "pod", resource: "_PressureControl", running },
        ]),
      });

    it("draws its charge, sized by the setup's capacity, where the air is not breathable", () => {
      const process = pressure(2, true)?.processes?.[0];
      expect(process?.inputs.ElectricCharge).toBeCloseTo(0.01716);
      expect(process?.inputs.Nitrogen).toBeCloseTo(0.7);
      expect(process?.factors).toEqual([{ kind: "breathable", invert: true }]);
    });

    it("draws nothing, and names no gap, when its setup is not selected", () => {
      expect(pressure(0, true)).toBeNull();
    });

    it("keeps a switched off setup as a device that starts off", () => {
      const model = pressure(2, false);
      expect(model?.gaps).toEqual([]);
      expect(model?.switches?.[0].initially).toBe(false);
      expect(model?.processes?.[0].switch).toBe(model?.switches?.[0].id);
    });
  });

  describe("climatization", () => {
    const climate = {
      name: "climatization",
      input: "ElectricCharge",
      ratePerSecond: perSecond(0.0001),
      modifiers: ["temperature", "volume", "per_capita"],
    };
    const environment = {
      survivalTemperature: 295,
      survivalRange: 5,
      homeBody: "Kerbin",
      starFlux: 1360,
      starFluxDistance: 1.36e10,
      backgroundFlux: 3.14e-6,
      stefanBoltzmann: 5.670373e-8,
      bodies: {
        Kerbin: {
          albedo: 0.4,
          atmosphereDepth: 70_000,
          bodyFlux: 30,
          airAltitudes: [0, 70_000],
          airTemperatures: [288.15, 190],
        },
        Mun: { albedo: 0.1, atmosphereDepth: 0, bodyFlux: 2, airAltitudes: [], airTemperatures: [] },
      },
    };
    const build = (env: unknown, held: Record<string, [number, number]>) =>
      buildSuppliesModel({
        "kerbalism.profile": {
          rules: [
            climate,
            { name: "eating", input: "Food", ratePerSecond: perSecond(0.001) },
          ],
          processes: [],
          environment: env,
        } as never,
        "editor.parts": {
          parts: [part("pod", ["ModuleCommand"], held)],
        } as never,
        "kerbalism.editorPlan": plan(2, []),
      });

    it("becomes a process under the temperature factor, sized by the volume, the rate and the crew, when the surroundings are known", () => {
      const model = build(environment, { Atmosphere: [4000, 4000] });
      expect(model?.gaps).toEqual([]);
      expect(model?.environment?.homeBody).toBe("Kerbin");
      expect(model?.environment?.bodies.Kerbin).toMatchObject({
        airAltitude: [0, 70_000],
        airTemperature: [288.15, 190],
      });
      expect(model?.environment?.bodies.Mun.airTemperature).toBeUndefined();
      /* 0.0001 per kelvin and per m3, 4 m3, with the crew of 2 and per_capita dividing it by 2 */
      expect(model?.processes?.[0].inputs.ElectricCharge).toBeCloseTo(
        0.0001 * 2 * (4 / 2),
        12,
      );
      expect(model?.processes?.[0].factors).toEqual([
        { kind: "temperature-difference", survival: 295, range: 5 },
      ]);
    });

    it("is still named as not predicted where the profile has no surroundings figures", () => {
      expect(build(null, { Atmosphere: [4000, 4000] })?.gaps).toEqual([
        {
          id: "not-predicted.climatization",
          label: "Climatization is not predicted",
        },
      ]);
    });

    it("draws nothing, and names no gap, on a craft with no habitat volume", () => {
      expect(build(environment, { Food: [1, 1] })?.gaps).toEqual([]);
    });

    describe("of a craft Kerbalism has measured in flight", () => {
      const thermal = {
        solarCrossSection: value("m²", 1.274),
        bodyCrossSection: value("m²", 1.1),
        bodyCrossSectionOrbitAverage: value("m²", 0.9),
        surfaceArea: value("m²", 6.5),
        emissivity: value("ratio", 0.4),
      };
      const dense = {
        ...environment,
        bodies: {
          ...environment.bodies,
          Kerbin: { ...environment.bodies.Kerbin, airDensities: [1.225, 0] },
        },
      };
      const fly = (
        env: unknown,
        scene: string,
        measured: unknown,
        held: Record<string, [number, number]> = { Atmosphere: [4000, 4000] },
      ) =>
        buildSuppliesModel({
          "kerbalism.profile": {
            rules: [climate],
            processes: [],
            environment: env,
          } as never,
          "vessel.parts": { parts: [part("pod", ["ModuleCommand"], held)] } as never,
          "editor.parts": { parts: [part("pod", ["ModuleCommand"], held)] } as never,
          "kerbalism.editorPlan": {
            ...plan(2, []),
            scene,
            thermal: measured,
          } as never,
        });
      const environmentOf = (model: ReturnType<typeof fly>) =>
        model?.environment as
          | (NonNullable<typeof model>["environment"] & {
              craft?: unknown;
              bodies: Record<string, { airDensity?: readonly number[] }>;
            })
          | undefined;

      it("gives the prediction the craft's shape, with the area it shows the body now rather than the orbit's average", () => {
        expect(environmentOf(fly(dense, "flight", thermal))?.craft).toEqual({
          solarCrossSection: 1.274,
          bodyCrossSection: 1.1,
          surfaceArea: 6.5,
          emissivity: 0.4,
        });
      });

      describe("with the area it shows measured over every direction", () => {
        const ranged = {
          ...thermal,
          crossSectionLeast: value("m²", 0.8),
          crossSectionMost: value("m²", 2.4),
          crossSectionMean: value("m²", 1.5),
        };
        const shown = (model: unknown) => {
          const craft = environmentOf(model as ReturnType<typeof fly>)?.craft as
            | { solarCrossSection: number; bodyCrossSection: number; surfaceArea: number }
            | undefined;
          return [craft?.solarCrossSection, craft?.bodyCrossSection, craft?.surfaceArea];
        };

        it("takes the mean toward the star and the body, with the least and the most as the two ends", () => {
          const m = fly(dense, "flight", ranged);
          expect(shown(m)).toEqual([1.5, 1.5, 6.5]);
          expect(shown(m?.bounds?.least)).toEqual([0.8, 0.8, 6.5]);
          expect(shown(m?.bounds?.most)).toEqual([2.4, 2.4, 6.5]);
        });

        it("is the same model however the craft is turned", () => {
          const turned = { ...ranged, solarCrossSection: value("m²", 2.1), bodyCrossSection: value("m²", 0.85) };
          expect(fly(dense, "flight", turned)).toEqual(fly(dense, "flight", ranged));
        });

        it("gives no range where nothing follows the craft's temperature", () => {
          const m = fly(dense, "flight", ranged, { Food: [1, 1] });
          expect(shown(m)).toEqual([1.5, 1.5, 6.5]);
          expect(m?.bounds).toBeUndefined();
        });

        it("keeps the areas as the craft shows them now where a figure of the range was not read, or they are out of order", () => {
          const now = [1.274, 1.1, 6.5];
          for (const broken of [
            { ...ranged, crossSectionMean: null },
            { ...ranged, crossSectionLeast: undefined },
            { ...ranged, crossSectionMost: value("m²", 1.2) },
            { ...ranged, crossSectionLeast: value("m²", 0) },
          ]) {
            const m = fly(dense, "flight", broken);
            expect(shown(m)).toEqual(now);
            expect(m?.bounds).toBeUndefined();
          }
        });
      });

      it("gives each body's air density alongside its temperature curve", () => {
        const env = environmentOf(fly(dense, "flight", thermal));
        expect(env?.bodies.Kerbin.airDensity).toEqual([1.225, 0]);
        expect(env?.bodies.Mun.airDensity).toBeUndefined();
      });

      it("leaves the air density out where a row of it was not read", () => {
        const holed = {
          ...dense,
          bodies: {
            ...dense.bodies,
            Kerbin: { ...dense.bodies.Kerbin, airDensities: [1.225] },
          },
        };
        expect(
          environmentOf(fly(holed, "flight", thermal))?.bodies.Kerbin.airDensity,
        ).toBeUndefined();
      });

      it("keeps the planner's surroundings in the editor and before the craft is measured", () => {
        expect(environmentOf(fly(dense, "editor", thermal))?.craft).toBeUndefined();
        expect(environmentOf(fly(dense, "flight", null))?.craft).toBeUndefined();
        expect(
          environmentOf(
            fly(dense, "flight", { ...thermal, surfaceArea: null }),
          )?.craft,
        ).toBeUndefined();
      });
    });

    describe("lost charge", () => {
      const lethalClimate = {
        ...climate,
        degeneration: perSecond(0.00000007),
        fatalThreshold: units(1),
      };
      const reference = (crew: number) =>
        buildSuppliesModel({
          "kerbalism.profile": {
            rules: [lethalClimate],
            processes: [],
            environment,
          } as never,
          "editor.parts": {
            parts: [part("pod", ["ModuleCommand"], { Atmosphere: [20_000, 20_000] })],
          } as never,
          "kerbalism.editorPlan": plan(crew, []),
        });

      it("names the resource and the rule as the game shows them", () => {
        const model = buildSuppliesModel({
          "kerbalism.profile": {
            rules: [lethalClimate],
            processes: [],
            environment,
            resources: { ElectricCharge: { displayName: "Electric Charge" } },
          } as never,
          "editor.parts": {
            parts: [part("pod", ["ModuleCommand"], { Atmosphere: [20_000, 20_000] })],
          } as never,
          "kerbalism.editorPlan": plan(1, []),
        });
        expect(
          model?.conditions?.find((c) => c.resource === "ElectricCharge")
            ?.followedBy?.mark,
        ).toBe("Crew lost, no Electric Charge for climatization");
      });

      it("loses the crew once the charge has been gone as long as the profile says at the temperature difference, about 2 hours at 100 K in 20 m3", () => {
        const charge = reference(1)?.conditions?.find(
          (c) => c.resource === "ElectricCharge",
        );
        expect(charge?.mark).toBeUndefined();
        expect(charge?.followedBy?.scaledBy).toEqual([
          { kind: "temperature-difference", survival: 295, range: 5 },
        ]);
        const at100K = (charge?.followedBy?.afterSeconds ?? 0) / 100;
        expect(at100K).toBeCloseTo(1 / (0.00000007 * 100 * 20), 6);
        expect(at100K / 3600).toBeGreaterThan(1.9);
        expect(at100K / 3600).toBeLessThan(2.1);
        expect(charge?.followedBy?.mark).toBe("Crew lost, no ElectricCharge for climatization");
      });

      it("takes longer with more crew, as per_capita shares the habitat among them", () => {
        const one = reference(1)?.conditions?.find((c) => c.resource === "ElectricCharge");
        const two = reference(2)?.conditions?.find((c) => c.resource === "ElectricCharge");
        expect(two?.followedBy?.afterSeconds).toBeCloseTo(
          2 * (one?.followedBy?.afterSeconds ?? 0),
          6,
        );
      });

      it("makes every solar panel follow the star's flux from the home body's distance", () => {
        expect(reference(1)?.panelFlux).toEqual({ referenceDistance: 1.36e10 });
      });
    });

    describe("CO2 poisoning", () => {
      const co2 = {
        name: "co2 poisoning",
        input: "",
        degeneration: perSecond(0.0005555),
        fatalThreshold: units(1),
        modifiers: ["poisoning"],
      };
      const sealed = [{ partId: "pod", pressurizable: true }];
      const poisoned = (
        env: Record<string, unknown>,
        habitats: { partId: string; pressurizable: boolean | null }[] | null = sealed,
      ) =>
        buildSuppliesModel({
          "kerbalism.profile": {
            rules: [{ name: "eating", input: "Food", ratePerSecond: perSecond(0.001) }, co2],
            processes: [],
            environment: { ...environment, ...env },
          } as never,
          "editor.parts": {
            parts: [
              part("pod", ["ModuleCommand"], {
                Atmosphere: [4000, 4000],
                WasteAtmosphere: [0, 4000],
                Food: [1, 1],
              }),
            ],
          } as never,
          "kerbalism.editorPlan": { ...plan(1, []), habitats } as never,
        });

      it("names what is too high by the resource's display name as the game shows it, not by the rule's title", () => {
        const model = buildSuppliesModel({
          "kerbalism.profile": {
            rules: [{ name: "eating", input: "Food", ratePerSecond: perSecond(0.001) }, { ...co2, title: "CO2 poisoning" }],
            resources: { WasteAtmosphere: { displayName: "Waste Atmosphere" } },
            processes: [],
            environment: { ...environment, poisoningThreshold: 0.02, poisoningFactor: 0 },
          } as never,
          "editor.parts": {
            parts: [part("pod", ["ModuleCommand"], { Atmosphere: [4000, 4000], WasteAtmosphere: [0, 4000], Food: [1, 1] })],
          } as never,
          "kerbalism.editorPlan": { ...plan(1, []), habitats: sealed } as never,
        });
        expect(
          model?.conditions?.find((c) => c.resource === "WasteAtmosphere")?.followedBy?.mark,
        ).toBe("Crew lost, Waste Atmosphere is too high");
      });

      it("loses the crew once the waste air has been over the threshold share of the air for 30 minutes", () => {
        const condition = poisoned({
          poisoningThreshold: 0.02,
          poisoningFactor: 0,
        })?.conditions?.find((c) => c.resource === "WasteAtmosphere");
        expect(condition).toMatchObject({
          atOrAbove: 0.02 * 4000,
          atOrBelow: 4000,
          followedBy: { mark: "Crew lost, WasteAtmosphere is too high" },
        });
        expect(condition?.followedBy?.afterSeconds).toBeCloseTo(1 / 0.0005555, 6);
        expect(condition?.followedBy?.recoversPerStep).toBe(0.002);
      });

      it("never builds on a craft none of whose habitats can hold pressure, whose waste air Kerbalism does not count", () => {
        const model = poisoned(
          { poisoningThreshold: 0.02, poisoningFactor: 0 },
          [{ partId: "pod", pressurizable: false }],
        );
        expect(model?.conditions?.some((c) => c.resource === "WasteAtmosphere")).toBe(false);
        expect(model?.gaps ?? []).not.toContainEqual(
          expect.objectContaining({ id: "not-predicted.co2 poisoning" }),
        );
      });

      it("is named as not predicted when which habitats can hold pressure was not read, or only some can", () => {
        for (const habitats of [
          null,
          [{ partId: "pod", pressurizable: null }],
          [
            { partId: "pod", pressurizable: true },
            { partId: "cockpit", pressurizable: false },
          ],
        ]) {
          const model = poisoned({ poisoningThreshold: 0.02, poisoningFactor: 0 }, habitats);
          expect(model?.conditions?.some((c) => c.resource === "WasteAtmosphere")).toBe(false);
          expect(model?.gaps).toContainEqual({
            id: "not-predicted.co2 poisoning",
            label: "Co2 poisoning is not predicted",
          });
        }
      });

      it("is named as not predicted when the threshold is not known, or poisoning also builds below it", () => {
        for (const env of [
          { poisoningFactor: 0 },
          { poisoningThreshold: 0.02, poisoningFactor: 0.5 },
        ]) {
          const model = poisoned(env);
          expect(model?.conditions?.some((c) => c.resource === "WasteAtmosphere")).toBe(false);
          expect(model?.gaps).toContainEqual({
            id: "not-predicted.co2 poisoning",
            label: "Co2 poisoning is not predicted",
          });
        }
      });
    });
  });
});

describe("Kerbalism experiments", () => {
  const environment = {
    survivalTemperature: 295,
    survivalRange: 5,
    homeBody: "Kerbin",
    starFlux: 1360,
    starFluxDistance: 1.36e10,
    backgroundFlux: 3.14e-6,
    stefanBoltzmann: 5.670373e-8,
    bodies: {
      Kerbin: { albedo: 0.35, atmosphereDepth: 70_000, bodyFlux: 200, ocean: true, flyingAltitudeThreshold: 18_000, spaceAltitudeThreshold: 250_000 },
      Mun: { albedo: 0.1, atmosphereDepth: 0, bodyFlux: 2, ocean: false, flyingAltitudeThreshold: 0, spaceAltitudeThreshold: 60_000 },
    },
  };
  const subject = (body: string, situation: string, over: Record<string, unknown> = {}) => ({
    body,
    situation,
    biomeSplit: false,
    scienceRemaining: value("science", 3),
    scienceMax: value("science", 12),
    ...over,
  });
  const run = (
    experiment: Record<string, unknown>,
    drives: Record<string, unknown> = {},
    crewCount = 1,
    settings: Record<string, unknown> = {},
    heard: Record<string, unknown> = {},
  ) =>
    buildSuppliesModel({
      ...heard,
      "kerbalism.profile": { ...profile, environment: { ...environment, ...settings } } as never,
      "editor.parts": {
        parts: [
          { ...part("pod", ["ModuleCommand"], {}), name: "mk1pod.v2" },
          { ...part("hab", [], {}), name: "sensorThermometer" },
        ],
      } as never,
      "kerbalism.editorPlan": {
        crewCount: value("count", crewCount),
        crewCapacity: value("count", 3),
        processes: [],
        driveFileCapacity: value("MB", 100),
        driveFileUnlimited: false,
        driveSampleCapacity: value("MB", 1024),
        driveSampleUnlimited: false,
        ...drives,
        experiments: [
          {
            partId: "hab",
            ordinal: 0,
            title: "Magnetometer",
            ecRate: perSecond(0.1),
            state: "Running",
            actions: [{ label: "Start", sets: "on" }, { label: "Stop", sets: "off" }],
            situations: ["InSpaceLow"],
            bodies: ["Kerbin", "Mun"],
            requirements: [],
            dataSize: value("MB", 20),
            fullResultSeconds: value("s", 200),
            isSample: false,
            subjects: [subject("Kerbin", "InSpaceLow"), subject("Mun", "InSpaceLow")],
            ...experiment,
          },
        ],
      } as never,
    });
  const ID = "device:hab:Experiment:0";

  describe("once the data rate of the route home is known along the flight", () => {
    const DATA = "data.toSend";
    const antennas = {
      realAntennasIdleDraw: perSecond(0.01),
      realAntennasSendingDrawLeast: perSecond(0.5),
      realAntennasSendingDrawMost: perSecond(2),
      antennasNotRead: null,
    };
    const linkedOf = (
      experiment: Record<string, unknown> = {},
      plan: Record<string, unknown> = {},
      settings: Record<string, unknown> = { transmitScience: true },
    ) => run(experiment, { ...antennas, ...plan }, 1, settings)?.linked;
    const sender = (m: ReturnType<typeof linkedOf>) => m?.processes?.find((p) => p.inContact === true);

    it("records the experiment's megabytes into the data that waits to be sent, in the space of the drives", () => {
      const linked = linkedOf();
      expect(linked?.stores).toContainEqual({ resource: DATA, capacity: 100, label: "Data waiting to be sent" });
      expect(linked?.stores?.some((s) => s.resource === "kerbalism.drive.files")).toBe(false);
      expect(linked?.processes?.find((p) => p.gate === `experiment.${ID}.Kerbin.InSpaceLow`)?.outputs).toEqual({
        [`kerbalism.subject.${ID}.Kerbin.InSpaceLow`]: 0.1,
        [DATA]: 0.1,
      });
      expect(linked?.gaps?.some((g) => g.id === "kerbalism.transmit")).toBe(false);
    });

    it("sends it at the link's rate while in contact, for the whole sending draw while the link is full", () => {
      const linked = linkedOf();
      expect(sender(linked)).toMatchObject({
        partId: "pod",
        inputs: { ElectricCharge: expect.closeTo(2, 9), [DATA]: 1 },
        perLinkRate: [DATA],
        inContact: true,
        whileRateNotKnown: "stopped",
      });
      expect(sender(linked)?.switch).toBeUndefined();
    });

    it("gives a range where the rate is not known: nothing sent at the least end, the whole draw at the most", () => {
      const linked = linkedOf();
      expect(sender(linked?.bounds?.least)).toMatchObject({
        inputs: { ElectricCharge: 0.5, [DATA]: 1 },
        whileRateNotKnown: "stopped",
      });
      expect(sender(linked?.bounds?.most)).toMatchObject({
        inputs: { ElectricCharge: expect.closeTo(2, 9), [DATA]: 1 },
        whileRateNotKnown: "full",
      });
      expect(linked?.bounds?.least?.linked).toBeUndefined();
    });

    it("keeps the model that gives sending as a range for the first flight", () => {
      const model = run({}, antennas, 1, { transmitScience: true });
      expect(model?.bounds).toBeDefined();
      expect(model?.stores?.some((s) => s.resource === "kerbalism.drive.files")).toBe(true);
      expect(model?.processes?.some((p) => p.inContact === true)).toBe(false);
    });

    it("is not offered where the save does not send files by itself, or that was not read", () => {
      expect(linkedOf({}, {}, { transmitScience: false })).toBeUndefined();
      expect(linkedOf({}, {}, { transmitScience: null })).toBeUndefined();
      expect(linkedOf({}, {}, {})).toBeUndefined();
    });

    it("is not offered where an experiment's megabytes are not predicted", () => {
      expect(linkedOf({ subjects: [subject("Kerbin", "InSpaceLow", { biomeSplit: true })] })).toBeUndefined();
      expect(linkedOf({ subjects: null })).toBeUndefined();
    });

    const scanner = (over: Record<string, unknown> = {}) => ({
      partId: "pod",
      module: "KerbalismScansat",
      device: "SCANsat",
      ordinal: 0,
      ecRate: perSecond(1),
      running: false,
      scanDataSize: value("MB", 60),
      scanType: 1,
      ...over,
    });
    const withScanner = (over: Record<string, unknown> = {}, heard: Record<string, unknown> = { "scansat.available": true }) =>
      run({}, { ...antennas, devices: [scanner(over)] }, 1, { transmitScience: true }, heard)?.linked;

    it("turns the coverage a scanner gains into megabytes, a hundredth of its whole-body size for each percent, while the scanner is on", () => {
      const linked = withScanner();
      expect(linked?.processes).toContainEqual({
        partId: "pod",
        inputs: { "scansat.covered.1": 1 },
        outputs: { [DATA]: 0.6 },
        switch: "device:pod:SCANsat:0",
      });
      expect(sender(linked)).toBeDefined();
      expect(linked?.stores?.some((s) => s.resource === "kerbalism.sending.begun")).toBe(false);
    });

    describe("for a pod's Crew Report, which records over every body", () => {
      const air = { albedo: 0.3, atmosphereDepth: 200_000, ocean: false, flyingAltitudeThreshold: 120_000, spaceAltitudeThreshold: 200_000_000 };
      const bodies = (sun: Record<string, unknown> | undefined) => ({
        ...environment.bodies,
        Jool: { ...air, bodyFlux: 3 },
        /* A star's body flux is not read, as it gives none beside its own light. */
        ...(sun ? { Sun: sun } : {}),
      });
      const row = (biome: string) => ({ biome, scienceRemaining: value("science", 1), scienceMax: value("science", 1) });
      const split = (body: string, situation: string) =>
        subject(body, situation, { biomeSplit: true, biomeKind: "map", biomes: [row("Shores"), row("Grasslands")] });
      /* What the mod sends: no situation on the ground of a body that has none, and one subject with no biome where a body has no biome map. */
      const crewReport = {
        title: "Crew Report",
        situations: ["SrfLanded", "SrfSplashed", "FlyingLow", "FlyingHigh", "InSpaceLow", "InSpaceHigh"],
        bodies: ["Kerbin", "Mun", "Jool", "Sun"],
        dataSize: value("MB", 5),
        fullResultSeconds: value("s", 10),
        subjects: [
          split("Kerbin", "SrfLanded"),
          split("Kerbin", "SrfSplashed"),
          split("Kerbin", "FlyingLow"),
          subject("Kerbin", "FlyingHigh"),
          subject("Kerbin", "InSpaceLow"),
          subject("Kerbin", "InSpaceHigh"),
          split("Mun", "SrfLanded"),
          subject("Mun", "InSpaceLow"),
          subject("Mun", "InSpaceHigh"),
          ...["Jool", "Sun"].flatMap((body) =>
            ["FlyingLow", "FlyingHigh", "InSpaceLow", "InSpaceHigh"].map((situation) => subject(body, situation)),
          ),
        ],
      };
      const flown = (sun: Record<string, unknown> | undefined) =>
        run(crewReport, antennas, 1, { transmitScience: true, bodies: bodies(sun) });

      it("is offered once the star's heights are sent, with its megabytes over every body in the data that waits", () => {
        const linked = flown({ ...air, bodyFlux: null })?.linked;
        expect(linked).toBeDefined();
        expect(linked?.processes?.find((p) => p.gate === `experiment.${ID}.Sun.InSpaceLow`)?.outputs[DATA]).toBe(0.5);
        expect(linked?.processes?.find((p) => p.gate === `experiment.${ID}.Jool.FlyingLow`)?.outputs[DATA]).toBe(0.5);
      });

      it("is not offered while a body the experiment records over has no figures, which is not known and never taken as nothing", () => {
        expect(flown(undefined)?.linked).toBeUndefined();
      });
    });

    it("halts a scanner while the drives are full, as the game does, and only where the data on them is counted", () => {
      const id = "device:pod:SCANsat:0";
      /* KerbalismScansat.cs: megabytes that do not fit stay owed, and the scanner stays off until every one of them is stored. */
      const rule = withScanner()?.switches?.find((s) => s.id === id)?.stopsWhenFull;
      expect(rule?.resource).toBe(DATA);
      expect(rule?.owed).toMatch(/^scansat\.covered\.\d+$/);
      expect(withScanner()?.processes?.find((p) => p.switch === id && p.outputs[DATA])?.inputs).toHaveProperty(rule?.owed ?? "");
      expect(withScanner()?.bounds?.most?.switches?.find((s) => s.id === id)?.stopsWhenFull).toEqual(rule);
      const first = run({}, { ...antennas, devices: [scanner()] }, 1, { transmitScience: true }, { "scansat.available": true });
      expect(first?.switches?.find((s) => s.id === id)?.stopsWhenFull).toBeUndefined();
    });

    it("gives the words for why a scanner stopped, for each way it stops, so a plan can say it did not hear a group", () => {
      const id = "device:pod:SCANsat:0";
      const linked = withScanner()?.switches?.find((s) => s.id === id);
      expect(linked?.stopsBecause).toEqual({ full: "drives full", short: "not enough charge" });
      const first = run({}, { ...antennas, devices: [scanner()] }, 1, { transmitScience: true }, { "scansat.available": true });
      expect(first?.switches?.find((s) => s.id === id)?.stopsBecause).toEqual({ short: "not enough charge" });
    });

    it("is not offered while a scanner's megabytes or scan type were not read, or nothing works out its coverage", () => {
      expect(withScanner({ scanDataSize: null })).toBeUndefined();
      expect(withScanner({ scanType: null })).toBeUndefined();
      expect(withScanner({ ordinal: null })).toBeUndefined();
      expect(withScanner({}, {})).toBeUndefined();
      expect(withScanner({}, { "scansat.available": false })).toBeUndefined();
    });

    it("is not offered for a craft in flight", () => {
      expect(linkedOf({}, { scene: "flight" })).toBeUndefined();
    });
  });

  const gateOf = (m: ReturnType<typeof run>, body: string, situation: string) =>
    m?.gates?.find((g) => g.id === `experiment.${ID}.${body}.${situation}`);

  it("records into each subject over each allowed body, below that body's space threshold, and onto the drive", () => {
    const model = run({});
    expect(model?.switches?.find((s) => s.id === ID)).toMatchObject({
      initially: true,
      actions: [{ label: "Start", sets: "on" }, { label: "Stop", sets: "off" }],
    });
    expect(gateOf(model, "Kerbin", "InSpaceLow")?.anyOf).toEqual([
      { bodyIn: ["Kerbin"], landed: false, inAtmosphere: false, altitudeMax: 250_000 },
    ]);
    expect(gateOf(model, "Mun", "InSpaceLow")?.anyOf).toEqual([
      { bodyIn: ["Mun"], landed: false, inAtmosphere: false, altitudeMax: 60_000 },
    ]);
    /* A quarter of the subject's science is left, so a quarter of a 20 Mit result, at 20 Mit over 200 s. */
    expect(model?.stores).toEqual([
      { resource: "kerbalism.drive.files", capacity: 100, label: "Data on the drives" },
      { resource: `kerbalism.subject.${ID}.Kerbin.InSpaceLow`, capacity: 5, label: "Magnetometer data" },
      { resource: `kerbalism.subject.${ID}.Mun.InSpaceLow`, capacity: 5, label: "Magnetometer data" },
    ]);
    expect(model?.processes?.find((p) => p.gate === `experiment.${ID}.Kerbin.InSpaceLow`)).toEqual({
      partId: "hab",
      inputs: { ElectricCharge: 0.1 },
      outputs: { [`kerbalism.subject.${ID}.Kerbin.InSpaceLow`]: 0.1, "kerbalism.drive.files": 0.1 },
      switch: ID,
      gate: `experiment.${ID}.Kerbin.InSpaceLow`,
    });
    expect(model?.gaps).toContainEqual({
      id: "kerbalism.transmit",
      label: "Data sent home is not predicted, so the drives only fill",
    });
  });

  it("records a whole result per subject when forced, whatever science is left", () => {
    expect(run({ state: "Forced" })?.stores?.[1]).toEqual({
      resource: `kerbalism.subject.${ID}.Kerbin.InSpaceLow`,
      capacity: 20,
      label: "Magnetometer data",
    });
  });

  it("leaves a flying subject not known, and not impossible, over a body whose atmosphere was not read", () => {
    const model = buildSuppliesModel({
      "kerbalism.profile": {
        ...profile,
        environment: {
          ...environment,
          bodies: { ...environment.bodies, Kerbin: { ...environment.bodies.Kerbin, atmosphereDepth: null } },
        },
      } as never,
      "editor.parts": {
        parts: [
          { ...part("pod", ["ModuleCommand"], {}), name: "mk1pod.v2" },
          { ...part("hab", [], {}), name: "sensorThermometer" },
        ],
      } as never,
      "kerbalism.editorPlan": {
        crewCount: value("count", 1),
        crewCapacity: value("count", 3),
        processes: [],
        driveFileCapacity: value("MB", 100),
        driveFileUnlimited: false,
        driveSampleCapacity: value("MB", 1024),
        driveSampleUnlimited: false,
        experiments: [
          {
            partId: "hab",
            ordinal: 0,
            title: "Magnetometer",
            ecRate: perSecond(0.1),
            state: "Running",
            actions: [],
            situations: ["FlyingLow"],
            bodies: ["Kerbin"],
            requirements: [],
            dataSize: value("MB", 20),
            fullResultSeconds: value("s", 200),
            isSample: false,
            subjects: [subject("Kerbin", "FlyingLow")],
          },
        ],
      } as never,
    });
    expect(model?.gates?.map((g) => g.id)).toContain(`experiment.${ID}.Kerbin.figures`);
  });

  it("draws nothing in a subject with no science left", () => {
    const model = run({ subjects: [subject("Kerbin", "InSpaceLow", { scienceRemaining: value("science", 0) })] });
    expect(model?.processes?.some((p) => p.switch === ID)).toBe(false);
  });

  it("needs no drive store for unlimited drives, and names drives whose space is not known", () => {
    expect(run({}, { driveFileUnlimited: true, driveFileCapacity: null })?.stores?.map((s) => s.resource)).toEqual([
      `kerbalism.subject.${ID}.Kerbin.InSpaceLow`,
      `kerbalism.subject.${ID}.Mun.InSpaceLow`,
    ]);
    expect(run({}, { driveFileCapacity: null })?.gaps).toContainEqual({
      id: `kerbalism.experiment.${ID}`,
      label: "Magnetometer needs the space on the craft's drives, which is not predicted",
    });
  });

  it("is not known inside a subject it splits by biome, and names that", () => {
    const model = run({ subjects: [subject("Kerbin", "InSpaceLow", { biomeSplit: true })] });
    expect(model?.processes?.find((p) => p.switch === ID)).toMatchObject({
      gate: `experiment.${ID}.Kerbin.InSpaceLow`,
      notKnownWhile: [],
    });
    expect(model?.gaps).toContainEqual({
      id: `kerbalism.experiment.${ID}.biomes`,
      label: "Magnetometer records each biome apart, which is not predicted",
    });
  });

  it("leaves one body without figures not known and named, and the rest of the experiment goes on", () => {
    const model = run({
      bodies: ["Kerbin", "Sun"],
      subjects: [subject("Kerbin", "InSpaceLow"), subject("Sun", "InSpaceLow")],
    });
    /* Kerbin still records into its subject and the drive. */
    expect(model?.stores?.some((s) => s.resource === `kerbalism.subject.${ID}.Kerbin.InSpaceLow`)).toBe(true);
    expect(model?.processes?.some((p) => p.gate === `experiment.${ID}.Kerbin.InSpaceLow`)).toBe(true);
    /* The Sun is a gate that leaves the charge it draws not known, and a gap that says why. */
    expect(model?.gates?.find((g) => g.id === `experiment.${ID}.Sun.figures`)?.anyOf).toEqual([{ bodyIn: ["Sun"] }]);
    expect(model?.processes?.find((p) => p.gate === `experiment.${ID}.Sun.figures`)).toMatchObject({ notKnownWhile: [] });
    expect(model?.gaps).toContainEqual({
      id: `kerbalism.experiment.${ID}.Sun.figures`,
      label: "Magnetometer needs the figures of Sun, which are not predicted",
    });
    /* The experiment as a whole is not named as not known. */
    expect(model?.gaps?.some((g) => g.id === `kerbalism.experiment.${ID}`)).toBe(false);
  });

  const biomeRow = (biome: string, remaining: number, max = 12) => ({
    biome,
    scienceRemaining: value("science", remaining),
    scienceMax: value("science", max),
  });
  const biomes = (kind: string, rows: ReturnType<typeof biomeRow>[], situation = "InSpaceLow") => ({
    subjects: [subject("Kerbin", situation, { biomeSplit: true, biomeKind: kind, biomes: rows })],
    ...(situation === "InSpaceLow" ? {} : { situations: [situation] }),
  });
  const storeName = (biome: string, situation = "InSpaceLow") => `kerbalism.subject.${ID}.Kerbin.${situation}.${biome}`;

  it("gives each biome of the map its own store, and one process that names the biome", () => {
    const model = run(biomes("map", [biomeRow("Shores", 3), biomeRow("Grasslands", 6)]));
    expect(model?.stores).toEqual(
      expect.arrayContaining([
        { resource: storeName("Shores"), capacity: 5, label: "Magnetometer data in Kerbin Shores" },
        { resource: storeName("Grasslands"), capacity: 10, label: "Magnetometer data in Kerbin Grasslands" },
      ]),
    );
    const process = model?.processes?.find((p) => p.switch === ID && p.gate === `experiment.${ID}.Kerbin.InSpaceLow`);
    expect(process?.outputs).toEqual({ [storeName("{biome}")]: 0.1, "kerbalism.drive.files": 0.1 });
    expect(model?.gaps?.some((g) => g.id === `kerbalism.experiment.${ID}.biomes`)).toBe(false);
  });

  it("stores nothing for a biome with no science left, and is not known where a biome's science could not be read", () => {
    const done = run(biomes("map", [biomeRow("Shores", 0), biomeRow("Grasslands", 6)]));
    expect(done?.stores?.some((s) => s.resource === storeName("Shores"))).toBe(false);
    expect(done?.stores?.some((s) => s.resource === storeName("Grasslands"))).toBe(true);
    const unread = run(biomes("map", [{ biome: "Shores", scienceRemaining: null, scienceMax: null } as never]));
    expect(unread?.gaps).toContainEqual({
      id: `kerbalism.experiment.${ID}`,
      label: "Magnetometer needs the science left in Shores of Kerbin, which is not predicted",
    });
  });

  it("splits a subject on Kerbalism's own hemispheres by the craft's latitude, in space by the sign", () => {
    const model = run(biomes("virtual", [biomeRow("NorthernHemisphere", 3), biomeRow("SouthernHemisphere", 6)]));
    const gate = (h: string) => model?.gates?.find((g) => g.id === `experiment.${ID}.Kerbin.InSpaceLow.${h}`);
    expect(gate("NorthernHemisphere")?.anyOf).toEqual([expect.objectContaining({ bodyIn: ["Kerbin"], latitudeAbove: 0 })]);
    expect(gate("SouthernHemisphere")?.anyOf).toEqual([expect.objectContaining({ bodyIn: ["Kerbin"], latitudeAtOrBelow: 0 })]);
    expect(model?.processes?.find((p) => p.gate === `experiment.${ID}.Kerbin.InSpaceLow.NorthernHemisphere`)?.outputs).toEqual({
      [storeName("NorthernHemisphere")]: 0.1,
      "kerbalism.drive.files": 0.1,
    });
  });

  it("splits a subject on the ground by the other hemisphere rule, which differs only at 0 and the poles", () => {
    const model = run(
      biomes("virtual", [biomeRow("NorthernHemisphere", 3), biomeRow("SouthernHemisphere", 6)], "SrfLanded"),
    );
    const gate = (h: string) => model?.gates?.find((g) => g.id === `experiment.${ID}.Kerbin.SrfLanded.${h}`);
    expect(gate("NorthernHemisphere")?.anyOf).toEqual([expect.objectContaining({ landed: true, latitudeNotMultipleOf: 90 })]);
    expect(gate("SouthernHemisphere")?.anyOf).toEqual([expect.objectContaining({ landed: true, latitudeMultipleOf: 90 })]);
  });

  it("is not known where Kerbalism's own biomes depend on radiation or reentry, and says so", () => {
    const model = run(biomes("virtual", [biomeRow("Magnetosphere", 3), biomeRow("NorthernHemisphere", 3)]));
    expect(model?.gaps?.some((g) => g.label.includes("radiation or reentry"))).toBe(true);
    expect(model?.stores?.some((s) => s.resource === storeName("NorthernHemisphere"))).toBe(false);
  });

  it("tells landed from splashed by the body's ocean, 5 m under the datum", () => {
    const model = run({
      situations: ["SrfLanded", "SrfSplashed"],
      subjects: [
        subject("Kerbin", "SrfLanded"),
        subject("Mun", "SrfLanded"),
        subject("Kerbin", "SrfSplashed"),
        subject("Mun", "SrfSplashed"),
      ],
    });
    expect(gateOf(model, "Kerbin", "SrfLanded")?.anyOf).toEqual([{ bodyIn: ["Kerbin"], landed: true, altitudeMin: -5 }]);
    expect(gateOf(model, "Mun", "SrfLanded")?.anyOf).toEqual([{ bodyIn: ["Mun"], landed: true }]);
    expect(gateOf(model, "Kerbin", "SrfSplashed")?.anyOf).toEqual([{ bodyIn: ["Kerbin"], landed: true, altitudeMax: -5 }]);
    expect(gateOf(model, "Mun", "SrfSplashed")).toBeUndefined();
  });

  it("adds each requirement of where the craft is to every subject, and settles those of the craft from the editor", () => {
    const model = run({
      requirements: [
        { name: "AltitudeMin", value: 70_000 },
        { name: "Shadow" },
        { name: "OrbitMinInclination", value: 80 },
        { name: "CrewMin", value: 1 },
        { name: "Part", text: "sensorTherm" },
      ],
    });
    expect(gateOf(model, "Kerbin", "InSpaceLow")?.anyOf).toEqual([
      {
        bodyIn: ["Kerbin"],
        landed: false,
        inAtmosphere: false,
        altitudeMax: 250_000,
        altitudeMin: 70_000,
        sunlit: false,
        inclinationMin: 80,
        partsAboard: ["hab"],
      },
    ]);
    expect(run({ requirements: [{ name: "CrewMin", value: 2 }] })?.gates ?? []).toEqual([]);
  });

  it("is not known wherever it is on when a requirement cannot be evaluated, and names it", () => {
    const model = run({ requirements: [{ name: "RadiationMax", value: 0.1 }] });
    expect(model?.gates ?? []).toEqual([]);
    expect(model?.processes?.find((p) => p.switch === ID)?.notKnownWhile).toEqual([]);
    expect(model?.gaps).toContainEqual({
      id: `kerbalism.experiment.${ID}`,
      label: "Magnetometer needs RadiationMax, which is not predicted",
    });
  });

  it("starts a stopped experiment off and draws nothing for a broken one", () => {
    expect(run({ state: "Stopped" })?.switches?.find((s) => s.id === ID)?.initially).toBe(false);
    expect(run({ state: "Broken" })?.processes?.some((p) => p.switch === ID)).toBe(false);
  });
});
