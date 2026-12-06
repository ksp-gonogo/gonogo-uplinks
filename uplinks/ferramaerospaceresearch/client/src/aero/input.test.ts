import { value } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import {
  craftKeyOf,
  farInputFrom,
  farInputFromTopics,
  farInputWithin,
} from "./input.js";

const m = (x: number) => value("m", x);
const parts = (
  list: Array<[string, number, number, number]>,
): Parameters<typeof craftKeyOf>[0] =>
  ({
    revision: value("count", 1),
    parts: list.map(([id, x, y, z]) => ({
      id,
      position: { x: m(x), y: m(y), z: m(z) },
    })),
  }) as never;

const tables = (key: string) =>
  ({
    craftKey: key,
    farVersion: "0.17.0.0",
    adiabaticIndex: value("1", 1.4),
    tables: [
      {
        partIds: ["a"],
        referencePoint: { x: m(0), y: m(0), z: m(0) },
        noseAxis: { x: value("1", 0), y: value("1", 1), z: value("1", 0) },
        rightAxis: { x: value("1", 1), y: value("1", 0), z: value("1", 0) },
        upAxis: { x: value("1", 0), y: value("1", 0), z: value("1", -1) },
        machAxis: [value("1", 0.5)],
        angleOfAttackAxis: [value("°", 0)],
        sideslipAxis: [value("°", 0)],
        commandAxis: [value("1", -1), value("1", 1)],
        densityAxis: [value("kg/m³", 1.2), value("kg/m³", 0.6), value("kg/m³", 0.1)],
        base: "",
        pitch: "",
        densityIncrement: "",
        holdOutError: value("ratio", 0.02),
      },
    ],
    parachutes: [
      {
        partId: "a",
        minPressure: value("kPa", 4.053),
        deployAltitude: value("m", 1000),
        preDeployedArea: null,
        deployedArea: value("m²", 80),
      },
    ],
  }) as never;

describe("the FAR model's input", () => {
  it("keys a craft by its parts in ordinal order, each in whole millimetres", () => {
    expect(
      craftKeyOf(parts([["b", 0.0004, -1.2345, 2], ["a", 0, 0.0005, -0.0004]])),
    ).toBe("a@0,1,0;b@0,-1234,2000");
  });

  it("holds the data back while the tables are for another craft", () => {
    const now = parts([["a", 0, 0, 0]]);
    expect(farInputFrom(tables("a@1,0,0"), now)).toBeNull();
    expect(farInputFrom(undefined, now)).toBeNull();
    expect(farInputFrom(tables("a@0,0,0"), undefined)).toBeNull();
  });

  it("hands the worker plain numbers, with the chute pressure in atmospheres", () => {
    const now = parts([["a", 0, 0, 0]]);
    const input = farInputFrom(tables("a@0,0,0"), now);
    const json = JSON.parse(JSON.stringify(input));
    expect(json).toEqual(input);
    expect(input?.value.parachutes?.[0].minPressure).toBeCloseTo(0.04, 3);
    expect(input?.value.parachutes?.[0].semiDeployedArea).toBeNull();
    expect(input?.value.tables[0].holdOutError).toBe(0.02);
  });

  it("takes the flying vessel's tables against its parts when no craft is open in the editor", () => {
    const input = farInputFromTopics({
      "aero.flightTables": tables("a@0,0,0"),
      "vessel.parts": parts([["a", 0, 0, 0]]),
      "editor.parts": null,
    });
    expect(input?.value.craftKey).toBe("a@0,0,0");
    expect(input?.value.flying).toBe(true);
  });

  it("holds the flying vessel's data back while its tables are for another arrangement", () => {
    expect(
      farInputFromTopics({
        "aero.flightTables": tables("a@0,0,0;b@0,-1000,0"),
        "vessel.parts": parts([["a", 0, 0, 0]]),
      }),
    ).toBeNull();
  });

  it("never flies the craft open in the editor on the flying vessel's tables", () => {
    expect(
      farInputFromTopics({
        "editor.parts": parts([["a", 0, 0, 0]]),
        "aero.flightTables": tables("a@0,0,0"),
        "vessel.parts": parts([["a", 0, 0, 0]]),
      }),
    ).toBeNull();
  });

  it("takes the flying vessel's tables for a craft that has dropped some of their parts, and not for a part they lack", () => {
    const flight = tables("a@0,0,0;b@0,-1000,0");
    expect(farInputWithin(flight, parts([["a", 0, 0, 0]]))).not.toBeNull();
    expect(farInputWithin(flight, parts([["c", 0, 0, 0]]))).toBeNull();
    expect(farInputWithin(flight, parts([["a", 1, 0, 0]]))).toBeNull();
    expect(farInputWithin(flight, parts([]))).toBeNull();
  });
});
