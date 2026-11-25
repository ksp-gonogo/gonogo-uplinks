import { getPilots, getWaitEnds } from "@ksp-gonogo/sitrep-sdk/registry";
import { wrapTopicPayload } from "@ksp-gonogo/sitrep-sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { clearCoverageReads } from "./coverageRead.js";
import { SCAN_KINDS, scanMeters, scannerPower } from "./register.js";
import { rememberScanners } from "./scanners.js";
import { SCAN_STEP_KINDS } from "./scanTypes.js";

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
    expect(target).toBe("Mun · 50 %");
  });

  it("write what they wait for when no coverage is asked for", () => {
    expect(SCAN_KINDS[1].target?.({ body: "Mun", coverage: 0 })).toBe("Mun · any new coverage");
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

  it("hands the worker plain numbers for each scanner of the craft", () => {
    const [rule] = getWaitEnds().filter((w) => w.id === "scansat.scan");
    expect(rule.settings(topics([row()]))).toEqual({
      daylightCheck: true,
      homeRadius: 600_000,
      scanners: [
        {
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

describe("the scanners' draw in Planning's prediction", () => {
  it("draws each scanner's charge only through a scan step for a type it takes", () => {
    const model = scannerPower.build(topics([row({ types: 2 | 8, rate: 1.5 })]));
    expect(model?.resources).toEqual([
      {
        partId: "101",
        resource: "ElectricCharge",
        perSecond: -1.5,
        when: { kind: "plan-step", stepKind: "scansat.scan.altimetry-high" },
      },
      {
        partId: "101",
        resource: "ElectricCharge",
        perSecond: -1.5,
        when: { kind: "plan-step", stepKind: "scansat.scan.biome" },
      },
    ]);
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

  it("charges nothing for a scanner whose part declares no draw, and says so", () => {
    const model = scannerPower.build(topics([row({ rate: null })]));
    expect(model?.resources).toEqual([]);
    expect(model?.gaps?.map((g) => g.id)).toEqual(["scansat-no-draw"]);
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
  const step = (kind: string, inputs: Record<string, number | string>) => ({
    id: "s",
    kind,
    inputs,
  });
  const meter = (label: string) => {
    const found = scanMeters.find((m) => m.label === label);
    if (!found?.valueForStep) throw new Error(`no meter ${label}`);
    return found.valueForStep;
  };

  beforeEach(() => {
    clearCoverageReads();
    rememberScanners([]);
  });

  it("writes the target as a percentage", () => {
    expect(
      meter("Coverage at the end")(step("scansat.scan.biome", { body: "Mun", coverage: 60 }), { from: 0, to: 1 }),
    ).toBe("60 %");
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
    const text = meter("Scanners on")(step("scansat.scan.altimetry-high", { body: "Kerbin", coverage: 50 }), { from: 0, to: 1 });
    expect(text).toMatch(/^2, /);
    /* Written as SCANsat writes it, with nothing of the app loaded. */
    expect(text).toMatch(/EC\/s$/);
    expect(text).toMatch(/2/);
  });
});
