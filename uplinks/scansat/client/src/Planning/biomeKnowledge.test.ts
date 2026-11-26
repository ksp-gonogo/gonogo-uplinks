import { getBiomeKnowledge } from "@ksp-gonogo/sitrep-sdk/testing";
import { describe, expect, it } from "vitest";
import { biomeCoverageOf, biomeTopicsOf } from "./biomeKnowledge.js";
import { GRID_HEIGHT, GRID_WIDTH } from "./scanModel.js";

/** A plane with the given cells set, each as `[longitude cell, latitude cell from the south pole]`. */
const plane = (marked: [number, number][]) => {
  const bytes = new Uint8Array((GRID_WIDTH * GRID_HEIGHT) / 8);
  for (const [lon, lat] of marked) {
    const i = lon * GRID_HEIGHT + lat;
    bytes[i >> 3] |= 1 << (7 - (i & 7));
  }
  return {
    width: GRID_WIDTH,
    height: GRID_HEIGHT,
    type: 8,
    bits: btoa(String.fromCharCode(...bytes)),
  };
};

const at = (cells: Uint8Array, column: number, row: number) =>
  cells[row * GRID_WIDTH + column];

const [SAVED, MASK] = biomeTopicsOf("Kerbin");

describe("SCANsat's biome knowledge", () => {
  it("registers for the SCANsat Domain and reads the saved and the live plane of the biome scan", () => {
    const def = getBiomeKnowledge().find((d) => d.id === "scansat.biome");
    expect(def?.requires).toBe("scansat");
    expect(def?.topicsFor("Kerbin")).toEqual([
      "scansat.saved.Kerbin.8",
      "scansat.mask.Kerbin.8",
    ]);
  });

  it("is not known until either plane has answered", () => {
    expect(biomeCoverageOf("Kerbin", {})).toBeUndefined();
    expect(biomeCoverageOf("Kerbin", { [SAVED]: undefined, [MASK]: undefined })).toBeUndefined();
    expect(biomeCoverageOf("Kerbin", { [SAVED]: { bits: 3 } })).toBeUndefined();
    expect(
      biomeCoverageOf("Kerbin", { [MASK]: { ...plane([]), width: 90 } }),
    ).toBeUndefined();
  });

  it("is a body known nowhere, not a body not known, when a plane answers with nothing in it", () => {
    const known = biomeCoverageOf("Kerbin", { [SAVED]: plane([]) });
    expect(known?.cells.some((c) => c !== 0)).toBe(false);
    expect(known).toMatchObject({ width: 360, height: 180 });
  });

  it("turns a half-scanned body over: row 0 is the north and column 0 is longitude -180", () => {
    const south = 0;
    const north = GRID_HEIGHT - 1;
    // The western half of the body, from the south pole to the equator.
    const half: [number, number][] = [];
    for (let lon = 0; lon < 180; lon++)
      for (let lat = south; lat < 90; lat++) half.push([lon, lat]);
    const known = biomeCoverageOf("Kerbin", { [MASK]: plane(half) });
    const cells = known?.cells ?? new Uint8Array();
    expect(at(cells, 0, GRID_HEIGHT - 1)).toBe(1); // lon -180, the south pole
    expect(at(cells, 179, 90)).toBe(1); // lon -1, just south of the equator
    expect(at(cells, 0, 0)).toBe(0); // lon -180, the north pole
    expect(at(cells, 180, GRID_HEIGHT - 1)).toBe(0); // lon 0, the south pole
    expect(at(cells, 0, north - 90)).toBe(0); // the equator's row north of the scanned half
    expect([...cells].reduce((n, c) => n + c, 0)).toBe(180 * 90);
  });

  it("knows what either plane marks when both have answered", () => {
    const known = biomeCoverageOf("Kerbin", {
      [SAVED]: plane([[10, 0]]),
      [MASK]: plane([[20, 179]]),
    });
    const cells = known?.cells ?? new Uint8Array();
    expect(at(cells, 10, GRID_HEIGHT - 1)).toBe(1);
    expect(at(cells, 20, 0)).toBe(1);
    expect([...cells].reduce((n, c) => n + c, 0)).toBe(2);
  });

  it("knows the saved plane alone, as in the editor, and the live plane alone", () => {
    expect(
      biomeCoverageOf("Kerbin", { [SAVED]: plane([[1, 1]]) })?.cells[(GRID_HEIGHT - 2) * GRID_WIDTH + 1],
    ).toBe(1);
    expect(
      biomeCoverageOf("Kerbin", { [MASK]: plane([[1, 1]]) })?.cells[(GRID_HEIGHT - 2) * GRID_WIDTH + 1],
    ).toBe(1);
  });
});
