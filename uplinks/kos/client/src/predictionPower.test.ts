import { wrapTopicPayload } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import { kosProcessorPower } from "./predictionPower.js";

const power = (rows: { partId: string; rate: number; on: boolean }[]) =>
  wrapTopicPayload("kos.editor.power", { processors: rows } as never);

const scene = (name: string) =>
  wrapTopicPayload("spaceCenter.scene", { scene: name } as never);

describe("the kOS processors' draw in Planning's prediction", () => {
  it("draws each switched-on processor's rate in the editor, and marks when they stop", () => {
    const model = kosProcessorPower.build({
      "spaceCenter.scene": scene("Editor"),
      "kos.editor.power": power([
        { partId: "101", rate: 0.06, on: true },
        { partId: "202", rate: 0.04, on: false },
      ]),
      "kos.vessel.power": undefined,
    } as never);
    expect(model?.resources).toEqual([
      { partId: "101", resource: "ElectricCharge", perSecond: -0.06 },
    ]);
    expect(model?.conditions?.[0]).toMatchObject({
      supplyBelow: 0.5,
      effects: [],
      mark: "kOS processors stop",
    });
  });

  it("reads the active vessel's processors in flight, not the editor's last craft", () => {
    const model = kosProcessorPower.build({
      "spaceCenter.scene": scene("Flight"),
      "kos.editor.power": power([{ partId: "101", rate: 0.06, on: true }]),
      "kos.vessel.power": wrapTopicPayload("kos.vessel.power", {
        processors: [{ partId: "9", rate: 0.05, on: true }],
      } as never),
    } as never);
    expect(model?.resources?.map((r) => r.partId)).toEqual(["9"]);
  });

  it("has no model for a craft with no processor switched on, and none outside the editor and flight", () => {
    expect(
      kosProcessorPower.build({
        "spaceCenter.scene": scene("Editor"),
        "kos.editor.power": power([{ partId: "1", rate: 0.06, on: false }]),
        "kos.vessel.power": undefined,
      } as never),
    ).toBeNull();
    expect(
      kosProcessorPower.build({
        "spaceCenter.scene": scene("SpaceCenter"),
        "kos.editor.power": power([{ partId: "1", rate: 0.06, on: true }]),
        "kos.vessel.power": undefined,
      } as never),
    ).toBeNull();
  });
});
