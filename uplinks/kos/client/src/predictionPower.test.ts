import { wrapTopicPayload } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import { kosProcessorPower } from "./predictionPower.js";

interface Row {
  partId: string;
  rate: number;
  least: number;
  most: number;
  running: boolean;
  on: boolean;
}

const row = (partId: string, over: Partial<Row> = {}): Row => ({
  partId,
  rate: 0.03,
  least: 0.0002,
  most: 0.03,
  running: false,
  on: true,
  ...over,
});

const editor = (rows: Row[]) =>
  wrapTopicPayload("kos.editor.power", { processors: rows } as never);

const vessel = (rows: Row[]) =>
  wrapTopicPayload("kos.vessel.power", { processors: rows } as never);

const scene = (name: string) =>
  wrapTopicPayload("spaceCenter.scene", { scene: name } as never);

const inEditor = (rows: Row[]) =>
  kosProcessorPower.build({
    "spaceCenter.scene": scene("Editor"),
    "kos.editor.power": editor(rows),
    "kos.vessel.power": undefined,
  } as never);

const inFlight = (rows: Row[]) =>
  kosProcessorPower.build({
    "spaceCenter.scene": scene("Flight"),
    "kos.editor.power": undefined,
    "kos.vessel.power": vessel(rows),
  } as never);

const draws = (
  model: { resources?: readonly { perSecond: number }[] } | null | undefined,
) =>
  model?.resources?.map((r) => r.perSecond);

describe("the kOS processors' draw in the prediction", () => {
  it("draws each switched-on processor's rate in the editor, and marks when they stop", () => {
    const model = inEditor([row("101"), row("202", { on: false })]);
    expect(model?.resources).toEqual([
      { partId: "101", resource: "ElectricCharge", perSecond: -0.03 },
    ]);
    expect(model?.conditions?.[0]).toMatchObject({
      supplyBelow: 0.5,
      effects: [],
      mark: "kOS processors stop",
    });
  });

  it("gives the editor craft's draw as a range from a processor running nothing to one running flat out", () => {
    const model = inEditor([row("101")]);
    expect(draws(model?.bounds?.least)).toEqual([-0.0002]);
    expect(draws(model?.bounds?.most)).toEqual([-0.03]);
  });

  it("reads the active vessel's processors in flight, not the editor's last craft", () => {
    const model = kosProcessorPower.build({
      "spaceCenter.scene": scene("Flight"),
      "kos.editor.power": editor([row("101")]),
      "kos.vessel.power": vessel([row("9", { rate: 0.0002 })]),
    } as never);
    expect(model?.resources?.map((r) => r.partId)).toEqual(["9"]);
  });

  it("bills a processor in flight what kOS measured it drawing, not the most it can draw", () => {
    const model = inFlight([row("9", { rate: 0.009, running: true })]);
    expect(draws(model)).toEqual([-0.009]);
  });

  it("gives a running program's draw as a range from the least to the most the processor draws", () => {
    const model = inFlight([row("9", { rate: 0.009, running: true })]);
    expect(draws(model?.bounds?.least)).toEqual([-0.0002]);
    expect(draws(model?.bounds?.most)).toEqual([-0.03]);
  });

  it("gives no range for a vessel whose processors run no program", () => {
    const model = inFlight([row("9", { rate: 0.0002 })]);
    expect(draws(model)).toEqual([-0.0002]);
    expect(model?.bounds).toBeUndefined();
  });

  it("holds a processor running no program at its measured draw in both ends of another's range", () => {
    const model = inFlight([
      row("9", { rate: 0.009, running: true }),
      row("10", { rate: 0.0002 }),
    ]);
    expect(draws(model?.bounds?.least)).toEqual([-0.0002, -0.0002]);
    expect(draws(model?.bounds?.most)).toEqual([-0.03, -0.0002]);
  });

  it("gives each end of the range the model's own id and stop condition, and no range of its own", () => {
    const model = inFlight([row("9", { rate: 0.009, running: true })]);
    for (const end of [model?.bounds?.least, model?.bounds?.most]) {
      expect(end?.id).toBe(model?.id);
      expect(end?.conditions).toEqual(model?.conditions);
      expect(end?.bounds).toBeUndefined();
    }
  });

  it("has no model for a craft with no processor switched on, and none outside the editor and flight", () => {
    expect(inEditor([row("1", { on: false })])).toBeNull();
    expect(
      kosProcessorPower.build({
        "spaceCenter.scene": scene("SpaceCenter"),
        "kos.editor.power": editor([row("1")]),
        "kos.vessel.power": undefined,
      } as never),
    ).toBeNull();
  });
});
