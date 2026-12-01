import { wrapTopicPayload } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import { realAntennasIdlePower } from "./predictionPower.js";

const scene = (name: string) =>
  wrapTopicPayload("spaceCenter.scene", { scene: name } as never);

const uplinks = (ids: string[]) =>
  wrapTopicPayload("system.uplinks", {
    uplinks: ids.map((id) => ({ id, available: true })),
  } as never);

const editor = (
  antennas: { partId: string; idlePowerDrawEc: number | null; condition: string | null }[] | null,
) => wrapTopicPayload("realantennas.editor.power", { antennas } as never);

const flight = (
  rows: { antennaId: string; idlePowerDrawEc: number | null; condition: string | null }[],
) => wrapTopicPayload("realantennas.antennas", rows as never);

const topics = (over: Record<string, unknown>) =>
  ({
    "spaceCenter.scene": scene("Editor"),
    "system.uplinks": uplinks([]),
    "realantennas.editor.power": undefined,
    "realantennas.antennas": undefined,
    ...over,
  }) as never;

describe("the RealAntennas idle draw in Planning's prediction", () => {
  it("drains a pod's one antenna at its idle figure in the editor", () => {
    const model = realAntennasIdlePower.build(
      topics({
        "realantennas.editor.power": editor([
          { partId: "101", idlePowerDrawEc: 0.0117, condition: "Enabled" },
        ]),
      }),
    );
    expect(model?.resources).toEqual([
      { partId: "101", resource: "ElectricCharge", perSecond: -0.0117 },
    ]);
  });

  it("drains nothing for a craft with no antenna, and for one whose reading is withdrawn", () => {
    expect(
      realAntennasIdlePower.build(
        topics({ "realantennas.editor.power": editor([]) }),
      ),
    ).toBeNull();
    expect(
      realAntennasIdlePower.build(
        topics({ "realantennas.editor.power": editor(null) }),
      ),
    ).toBeNull();
  });

  it("reads the active vessel's antennas in flight, not the editor's last craft", () => {
    const model = realAntennasIdlePower.build(
      topics({
        "spaceCenter.scene": scene("Flight"),
        "realantennas.editor.power": editor([
          { partId: "101", idlePowerDrawEc: 0.0117, condition: "Enabled" },
        ]),
        "realantennas.antennas": flight([
          { antennaId: "9001/0", idlePowerDrawEc: 0.02, condition: "Enabled" },
          { antennaId: "index/1", idlePowerDrawEc: 0.5, condition: "Enabled" },
        ]),
      }),
    );
    expect(model?.resources).toEqual([
      { partId: "9001", resource: "ElectricCharge", perSecond: -0.02 },
    ]);
  });

  it("skips a disabled or permanently shut down antenna without Kerbalism", () => {
    const model = realAntennasIdlePower.build(
      topics({
        "realantennas.editor.power": editor([
          { partId: "1", idlePowerDrawEc: 0.01, condition: "Disabled" },
          { partId: "2", idlePowerDrawEc: 0.01, condition: "PermanentShutdown" },
          { partId: "3", idlePowerDrawEc: 0.03, condition: "Enabled, Broken" },
        ]),
      }),
    );
    expect(model?.resources?.map((r) => r.partId)).toEqual(["3"]);
  });

  it("counts every antenna, disabled ones included, with Kerbalism installed", () => {
    const model = realAntennasIdlePower.build(
      topics({
        "system.uplinks": uplinks(["kerbalism"]),
        "realantennas.editor.power": editor([
          { partId: "1", idlePowerDrawEc: 0.01, condition: "Disabled" },
          { partId: "2", idlePowerDrawEc: 0.02, condition: "PermanentShutdown" },
          { partId: "3", idlePowerDrawEc: 0.03, condition: "Enabled" },
        ]),
      }),
    );
    expect(model?.resources?.map((r) => r.partId)).toEqual(["1", "2", "3"]);
  });

  it("does not count an antenna whose idle figure was unreadable", () => {
    expect(
      realAntennasIdlePower.build(
        topics({
          "realantennas.editor.power": editor([
            { partId: "1", idlePowerDrawEc: null, condition: "Enabled" },
          ]),
        }),
      ),
    ).toBeNull();
  });

  it("has no model outside the editor and flight", () => {
    expect(
      realAntennasIdlePower.build(
        topics({
          "spaceCenter.scene": scene("SpaceCenter"),
          "realantennas.editor.power": editor([
            { partId: "1", idlePowerDrawEc: 0.01, condition: "Enabled" },
          ]),
        }),
      ),
    ).toBeNull();
  });
});
