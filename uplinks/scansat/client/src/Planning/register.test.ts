import { wrapTopicPayload } from "@ksp-gonogo/sitrep-sdk";
import {
  getFlightSources,
  getPilots,
  getWaitEnds,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { beforeEach, describe, expect, it } from "vitest";
import { clearCoverageReads } from "./coverageRead.js";
import { SCAN_KINDS, scanMeters, scannerPower } from "./register.js";
import { rememberScanners } from "./scanners.js";
import { SCAN_STEP_KINDS, SCAN_STEP_TYPES } from "./scanTypes.js";

const scene = (name: string) =>
  wrapTopicPayload("spaceCenter.scene", { scene: name } as never);

const row = (over: Record<string, unknown> = {}) => ({
  partId: "101",
  partTitle: "SAR Altimetry Sensor",
  types: 2,
  fov: 4,
  minAlt: 250_000,
  maxAlt: 1_000_000,
  bestAlt: 500_000,
  requireLight: false,
  rate: 1.5,
  scanning: false,
  ...over,
});

const editor = (rows: ReturnType<typeof row>[]) =>
  wrapTopicPayload("scansat.editor.scanners", {
    daylightCheck: true,
    homeRadius: 600_000,
    scanners: rows,
  } as never);

const topics = (rows: ReturnType<typeof row>[], name = "Editor") =>
  ({
    "spaceCenter.scene": scene(name),
    "scansat.editor.scanners": editor(rows),
    "scansat.vessel.scanners": undefined,
  }) as never;

const step = (kind: string, inputs: Record<string, number | string>) => ({
  id: "s",
  kind,
  inputs,
});
/** A stretch of one second in which the run has every scanner of these parts on from end to end. */
const allOn = (parts: readonly string[] = ["1", "2", "3", "101"]) => ({
  from: 0,
  to: 1,
  devices: parts.map((p) => ({
    id: `device:${p}:SCANsat:0`,
    label: p,
    on: [{ fromUt: 0, toUt: 1 }],
  })),
});

const meter = (label: string) => {
  const found = scanMeters.find((m) => m.label === label);
  if (!found?.valueForStep) throw new Error(`no meter ${label}`);
  return found.valueForStep;
};

describe("the scan steps", () => {
  it("are one kind for each scan type the mod publishes coverage for", () => {
    expect(SCAN_KINDS.map((k) => k.id)).toEqual([
      "scansat.scan.altimetry-low",
      "scansat.scan.altimetry-high",
      "scansat.scan.biome",
      "scansat.scan.anomaly",
      "scansat.scan.resource-low",
      "scansat.scan.resource-high",
    ]);
  });

  it("cover a wait, so core holds the craft on its path through them", () => {
    for (const kind of SCAN_KINDS) expect(kind.covers).toEqual(["wait"]);
  });

  it("take a body and a coverage in percent", () => {
    const high = SCAN_KINDS.find((k) => k.id === "scansat.scan.altimetry-high");
    expect(high?.inputs.body.default).toBe("Kerbin");
    expect(high?.inputs.coverage.default).toMatchObject({ unit: "%", magnitude: 50 });
  });

  it("write their target as the body and the coverage with its unit", () => {
    const high = SCAN_KINDS[1];
    const target = high.target?.({ body: "Mun", coverage: 50 });
    expect(target).toBe("Mun · 50%");
  });

  it("write what they wait for when no coverage is asked for", () => {
    expect(SCAN_KINDS[1].target?.({ body: "Mun", coverage: 0 })).toBe("Mun · any new coverage");
  });

  it("end aboard when the body's coverage of their type reaches the target, read off its coverage Topic", () => {
    for (const kind of SCAN_KINDS) {
      const bit = SCAN_STEP_TYPES.find((t) => t.kind === kind.id)?.bit;
      expect(kind.aboardEnd?.({ body: "Mun", coverage: 50 })).toEqual({
        topic: `scansat.coverage.Mun.${bit}`,
        field: "",
        op: ">=",
        value: 50,
      });
    }
  });

  it("give no aboard end for any new coverage, which no fixed reading can say", () => {
    expect(SCAN_KINDS[1].aboardEnd?.({ body: "Mun", coverage: 0 })).toBeUndefined();
  });

  it("are listed under SCANsat in Add step", () => {
    for (const kind of SCAN_KINDS) expect(kind.group).toBe("SCANsat");
  });
});

describe("the end rule's registration", () => {
  it("names every scan kind and reads the scanners of the editor and of the vessel", () => {
    const [rule] = getWaitEnds().filter((w) => w.id === "scansat.scan");
    expect(rule.steps).toEqual(SCAN_STEP_KINDS);
    expect(rule.deps).toEqual([
      "spaceCenter.scene",
      "scansat.editor.scanners",
      "scansat.vessel.scanners",
    ]);
    expect(getPilots().some((p) => p.id === "scansat.scan")).toBe(false);
  });

  it("names SCANsat as the rule's Uplink", () => {
    const [rule] = getWaitEnds().filter((w) => w.id === "scansat.scan");
    expect(rule.owner?.name).toBe("SCANsat");
  });

  it("hands the worker plain numbers for each scanner of the craft", () => {
    const [rule] = getWaitEnds().filter((w) => w.id === "scansat.scan");
    expect(rule.settings(topics([row()]))).toEqual({
      daylightCheck: true,
      homeRadius: 600_000,
      scanners: [
        {
          device: "device:101:SCANsat:0",
          types: 2,
          fov: 4,
          minAlt: 250_000,
          maxAlt: 1_000_000,
          bestAlt: 500_000,
          requireLight: false,
        },
      ],
    });
  });

  it("gives the rule nothing to end by outside the editor and flight", () => {
    const [rule] = getWaitEnds().filter((w) => w.id === "scansat.scan");
    expect(rule.settings(topics([row()], "SpaceCenter"))).toBeNull();
  });

  it("has a craft with no scanner say so rather than go without a rule", () => {
    const [rule] = getWaitEnds().filter((w) => w.id === "scansat.scan");
    expect(rule.settings(topics([]))).toEqual({
      daylightCheck: true,
      homeRadius: 600_000,
      scanners: [],
    });
  });
});

describe("the coverage source's registration", () => {
  const source = () => getFlightSources().filter((f) => f.id === "scansat.coverage")[0];
  const bodies = wrapTopicPayload("trackingStation.bodies", {
    bodies: [
      { name: "Sun", index: 0, radius: 261_600_000, sphereOfInfluence: null },
      { name: "Kerbin", index: 1, radius: 600_000, sphereOfInfluence: 84_159_286 },
    ],
  } as never);

  it("runs in the worker with a relay, for the SCANsat Domain", () => {
    expect(source()).toMatchObject({ requires: "scansat", module: { export: "scanCoverageSource" } });
    expect(source().relay).toBeTypeOf("function");
  });

  it("begins each run with the scanners, each by its switch, and each body's radius and the height of the edge of its sphere of influence", () => {
    expect(source().settings({ ...(topics([row()]) as object), "trackingStation.bodies": bodies } as never)).toEqual({
      daylightCheck: true,
      homeRadius: 600_000,
      scanners: [
        {
          device: "device:101:SCANsat:0",
          types: 2,
          fov: 4,
          minAlt: 250_000,
          maxAlt: 1_000_000,
          bestAlt: 500_000,
          requireLight: false,
        },
      ],
      bodies: {
        Sun: { radius: 261_600_000, soiRadius: Number.POSITIVE_INFINITY },
        Kerbin: { radius: 600_000, soiRadius: 83_559_286 },
      },
    });
  });

  it("has nothing to run by with no scanner on the craft, or outside the editor and flight", () => {
    expect(source().settings(topics([]))).toBeNull();
    expect(source().settings(topics([row()], "SpaceCenter"))).toBeNull();
  });

  it("gives every body as not known before the bodies are heard", () => {
    expect((source().settings(topics([row()])) as { bodies: object }).bodies).toEqual({});
  });
});

describe("the stores the coverage is made into", () => {
  it("has one for each scan type a scanner takes, named by the type, holding up to the whole body", () => {
    const model = scannerPower.build(topics([row({ types: 1 | 8 }), row({ partId: "102", types: 8 })]));
    expect(model?.stores).toEqual([
      { resource: "scansat.covered.1", capacity: 100, label: "Low-resolution altimetry coverage gained" },
      { resource: "scansat.covered.8", capacity: 100, label: "Biome coverage gained" },
    ]);
  });
});

describe("the scanners' draw in Planning's prediction", () => {
  const unrated = (over: Record<string, unknown> = {}) => {
    const r = row({ scanning: true, ...over });
    // biome-ignore lint/performance/noDelete: the game states no draw for this row
    delete (r as { rate?: number }).rate;
    return r;
  };
  const billed = (devices: unknown[], rows = [unrated()]) =>
    ({
      ...(topics(rows) as object),
      "kerbalism.editorPlan": { devices },
      "kerbalism.profile": {},
    }) as never;
  const stated = { partId: "101", device: "SCANsat", ordinal: 0, ecRate: 0.75 };

  it("leaves the charge not known while a scanner whose draw nothing states is on", () => {
    const model = scannerPower.build(topics([unrated(), row({ partId: "102" })]));
    expect(model?.processes).toEqual([
      {
        partId: "101",
        inputs: { ElectricCharge: 0 },
        outputs: {},
        switch: "device:101:SCANsat:0",
        notKnownWhile: [],
      },
    ]);
  });

  it("leaves a draw another mod states to that mod's charge, and shows it on the step", () => {
    const model = scannerPower.build(billed([stated]));
    expect(model?.processes).toEqual([]);
    expect(model?.resources).toEqual([]);
    rememberScanners([
      { partId: "101", partTitle: "A", types: 2, fov: 1, minAlt: 1, maxAlt: 2, bestAlt: 1, requireLight: false, rate: undefined },
    ]);
    const scan = step("scansat.scan.altimetry-high", { body: "Kerbin", coverage: 50 });
    expect(meter("Scanners on")(scan, allOn())).toMatch(/^1, 0\.75.*EC\/s$/);
    scannerPower.build(topics([unrated()]));
    expect(meter("Scanners on")(scan, allOn())).toMatch(/^1, \u2014\sEC\/s$/);
  });

  it("does not count on a draw the other mod could not read, or states for another module, or cannot yet charge", () => {
    for (const device of [
      { ...stated, ecRate: null },
      { ...stated, ordinal: 1 },
      { ...stated, device: null },
    ])
      expect(scannerPower.build(billed([device]))?.processes).toHaveLength(1);
    const early = { ...(billed([stated]) as object), "kerbalism.profile": undefined } as never;
    expect(scannerPower.build(early)?.processes).toHaveLength(1);
  });

  it("draws each scanner's charge while its device is on, by the shared id of its module", () => {
    const model = scannerPower.build(
      topics([row({ types: 2 | 8, rate: 1.5, scanning: true })]),
    );
    expect(model?.resources).toEqual([
      {
        partId: "101",
        resource: "ElectricCharge",
        perSecond: -1.5,
        switch: "device:101:SCANsat:0",
      },
    ]);
    expect(model?.switches).toEqual([
      expect.objectContaining({
        id: "device:101:SCANsat:0",
        partId: "101",
        initially: true,
      }),
    ]);
  });

  it("starts the device as the craft has it, and not known where the craft does not say", () => {
    expect(
      scannerPower.build(topics([row({ scanning: false })]))?.switches?.[0]?.initially,
    ).toBe(false);
    const unsaid = row();
    // biome-ignore lint/performance/noDelete: the Topic carries no flag for this row
    delete (unsaid as { scanning?: boolean }).scanning;
    expect(
      "initially" in (scannerPower.build(topics([unsaid]))?.switches?.[0] ?? {}),
    ).toBe(false);
  });

  it("numbers two scanners on one part by their place among the part's SCANsat modules", () => {
    const model = scannerPower.build(
      topics([row({ partId: "7" }), row({ partId: "7" }), row({ partId: "8" })]),
    );
    expect(model?.switches?.map((d) => d.id)).toEqual([
      "device:7:SCANsat:0",
      "device:7:SCANsat:1",
      "device:8:SCANsat:0",
    ]);
  });

  it("declares exactly the labels the game gives the scanner, its toggle flipping whatever its group says, and nothing it did not give", () => {
    const labelled = scannerPower.build(
      topics([
        row({
          startAction: "Start Scan: RADAR",
          stopAction: "Stop Scan: RADAR",
          toggleAction: "Toggle Scan: RADAR",
          startEvent: "Start Scan: RADAR",
          stopEvent: "Stop Scan: RADAR",
        }),
      ]),
    )?.switches?.[0]?.actions;
    expect(labelled).toEqual([
      { label: "Start Scan: RADAR", sets: "on" },
      { label: "Stop Scan: RADAR", sets: "off" },
      { label: "Toggle Scan: RADAR", sets: "toggle" },
    ]);
    expect(labelled?.some((a) => "followsGroup" in a)).toBe(false);
    /* A mod that gives none declares none, so no bound label is guessed at. */
    expect(scannerPower.build(topics([row()]))?.switches?.[0]?.actions).toEqual([]);
  });

  it("stops the scanners with the game's threshold: the charge gone and under 90 % of the draw made", () => {
    const model = scannerPower.build(topics([row()]));
    expect(model?.conditions).toEqual([
      {
        id: "scansat-scanners",
        resource: "ElectricCharge",
        atOrBelow: 0,
        supplyBelow: 0.9,
        effects: ["no-scan"],
      },
    ]);
  });

  it("charges nothing for a scanner whose part declares no draw, and leaves the gap to core, which raises it only when no model gates a rate on the device", () => {
    const model = scannerPower.build(topics([row({ rate: null })]));
    expect(model?.resources).toEqual([]);
    expect(model?.gaps).toBeUndefined();
    expect(model?.switches).toHaveLength(1);
  });

  it("names SCANsat as its Uplink, so a gap for it says so", () => {
    expect(scannerPower.owner?.name).toBe("SCANsat");
  });

  it("has no model for a craft with no scanner, or outside the editor and flight", () => {
    expect(scannerPower.build(topics([]))).toBeNull();
    expect(scannerPower.build(topics([row()], "SpaceCenter"))).toBeNull();
  });

  it("reads the vessel's scanners in flight, not the editor's last craft", () => {
    const model = scannerPower.build({
      "spaceCenter.scene": scene("Flight"),
      "scansat.editor.scanners": editor([row()]),
      "scansat.vessel.scanners": wrapTopicPayload("scansat.vessel.scanners", {
        daylightCheck: true,
        homeRadius: 600_000,
        scanners: [row({ partId: "9", rate: 2 })],
      } as never),
    } as never);
    expect(model?.resources?.map((r) => r.partId)).toEqual(["9"]);
  });
});

describe("the figures under a scan step's card", () => {
  beforeEach(() => {
    clearCoverageReads();
    rememberScanners([]);
  });

  it("writes the target as a percentage", () => {
    expect(
      meter("Coverage at the end")(step("scansat.scan.biome", { body: "Mun", coverage: 60 }), { from: 0, to: 1 }),
    ).toBe("60%");
  });

  it("states what a step with no coverage asked for waits for, and gives no target", () => {
    const none = step("scansat.scan.biome", { body: "Mun", coverage: 0 });
    expect(meter("Waits for")(none, { from: 0, to: 1 })).toBe("Any new coverage");
    expect(meter("Coverage at the end")(none, { from: 0, to: 1 })).toBeUndefined();
    const some = step("scansat.scan.biome", { body: "Mun", coverage: 60 });
    expect(meter("Waits for")(some, { from: 0, to: 1 })).toBeUndefined();
  });

  it("calls the time to the first new coverage that, and the time to a target the time to target", () => {
    const stretch = { from: 0, to: 600 };
    const none = step("scansat.scan.biome", { body: "Mun", coverage: 0 });
    const some = step("scansat.scan.biome", { body: "Mun", coverage: 60 });
    expect(meter("Time to new coverage")(none, stretch)).toBeDefined();
    expect(meter("Time to target")(none, stretch)).toBeUndefined();
    expect(meter("Time to target")(some, stretch)).toBeDefined();
    expect(meter("Time to new coverage")(some, stretch)).toBeUndefined();
  });

  it("writes the time the prediction spends on the step as a duration", () => {
    const text = meter("Time to target")(step("scansat.scan.biome", { body: "Mun", coverage: 60 }), {
      from: 100,
      to: 3_700,
    });
    expect(text).toMatch(/1 h|1 h|1h/);
  });

  it("spells the time out whole for the tip when the written form leaves a unit out", () => {
    const found = scanMeters.find((m) => m.label === "Time to target");
    const some = step("scansat.scan.biome", { body: "Mun", coverage: 60 });
    expect(found?.hintForStep?.(some, { from: 0, to: 22_645 })).toBe(
      "1 day 0 hours 17 minutes 25 seconds",
    );
    expect(found?.hintForStep?.(some, { from: 0, to: 8_100 })).toBeUndefined();
  });

  it("writes no reading of the coverage now before the prediction has read it", () => {
    expect(
      meter("Coverage now")(step("scansat.scan.biome", { body: "Mun", coverage: 60 }), { from: 0, to: 1 }),
    ).toBeUndefined();
  });

  it("counts the scanners the step switches on and the charge they draw", () => {
    rememberScanners([
      { partId: "1", partTitle: "A", types: 2, fov: 1, minAlt: 1, maxAlt: 2, bestAlt: 1, requireLight: false, rate: 1.5 },
      { partId: "2", partTitle: "B", types: 2 | 8, fov: 1, minAlt: 1, maxAlt: 2, bestAlt: 1, requireLight: false, rate: 0.5 },
      { partId: "3", partTitle: "C", types: 8, fov: 1, minAlt: 1, maxAlt: 2, bestAlt: 1, requireLight: false, rate: 4 },
    ]);
    const text = meter("Scanners on")(step("scansat.scan.altimetry-high", { body: "Kerbin", coverage: 50 }), allOn());
    expect(text).toMatch(/^2, /);
    /* Written as SCANsat writes it, with nothing of the app loaded. */
    expect(text).toMatch(/EC\/s$/);
    expect(text).toMatch(/2/);
  });

  it("counts only the scanners the run has on during the step", () => {
    const base = { types: 2, fov: 1, minAlt: 1, maxAlt: 2, bestAlt: 1, requireLight: false };
    rememberScanners(
      ["1", "2", "3", "4", "5"].map((partId) => ({ ...base, partId, partTitle: partId, rate: Number(partId) })),
    );
    const id = (p: string) => `device:${p}:SCANsat:0`;
    const scan = step("scansat.scan.altimetry-high", { body: "Kerbin", coverage: 50 });
    const devices = [
      { id: id("1"), label: "on", on: [{ fromUt: 0, toUt: 100 }] },
      /* Switched on part way through the step. */
      { id: id("2"), label: "late", on: [{ fromUt: 60, toUt: 100 }] },
      { id: id("3"), label: "off", on: [] },
      /* On before the step and off as it begins. */
      { id: id("4"), label: "gone", on: [{ fromUt: 0, toUt: 10 }] },
      { id: id("5"), label: "unknown", on: [], unknownFromUt: 0 },
    ];
    expect(meter("Scanners on")(scan, { from: 10, to: 100, devices } as never)).toMatch(/^2, 3.*EC\/s$/);
  });

  it("says nothing of the scanners on where the run states no devices", () => {
    rememberScanners([
      { partId: "1", partTitle: "A", types: 2, fov: 1, minAlt: 1, maxAlt: 2, bestAlt: 1, requireLight: false, rate: 1 },
    ]);
    const scan = step("scansat.scan.altimetry-high", { body: "Kerbin", coverage: 50 });
    expect(meter("Scanners on")(scan, { from: 0, to: 1 })).toBeUndefined();
  });

  it("shows a dash beside the unit, never zero, when any scanner taking the step states no rate", () => {
    const base = { fov: 1, minAlt: 1, maxAlt: 2, bestAlt: 1, requireLight: false, rate: undefined as number | undefined };
    const scan = step("scansat.scan.altimetry-high", { body: "Kerbin", coverage: 50 });

    rememberScanners([{ ...base, partId: "1", partTitle: "A", types: 2 }]);
    const hint = scanMeters.find((m) => m.label === "Scanners on")?.hintForStep;
    expect(hint?.(scan, allOn())).toBe("Draw not known");
    expect(meter("Scanners on")(scan, allOn())).toMatch(/^1, \u2014\sEC\/s$/);

    /* One known draw beside an unknown one is still a total that is not known. */
    rememberScanners([
      { ...base, partId: "1", partTitle: "A", types: 2, rate: 1.5 },
      { ...base, partId: "2", partTitle: "B", types: 2 },
    ]);
    expect(meter("Scanners on")(scan, allOn())).toMatch(/^2, \u2014\sEC\/s$/);

    /* A scanner of another type that states no rate does not touch the figure. */
    rememberScanners([
      { ...base, partId: "1", partTitle: "A", types: 2, rate: 1.5 },
      { ...base, partId: "3", partTitle: "C", types: 8 },
    ]);
    expect(meter("Scanners on")(scan, allOn())).toMatch(/^1, .*EC\/s$/);
    expect(hint?.(scan, allOn())).toBeUndefined();
  });
});
