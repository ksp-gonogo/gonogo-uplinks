import { bodyNameOf, heatDrawnOn } from "./planBody.js";

const BODIES = [
  { index: 1, name: "Kerbin" },
  { index: 2, name: "Mun" },
];

describe("the body a plan flies about", () => {
  it("is the body the craft's index names, and not known without either", () => {
    expect(bodyNameOf(2, BODIES)).toBe("Mun");
    expect(bodyNameOf(null, BODIES)).toBeUndefined();
    expect(bodyNameOf(9, BODIES)).toBeUndefined();
    expect(bodyNameOf(1, undefined)).toBeUndefined();
  });
});

describe("whether the heat is drawn on the map", () => {
  it("draws for a plan with runs on the map of its own body, whether or not the craft has a place now", () => {
    expect(heatDrawnOn("Kerbin", "Kerbin", 8)).toBe(true);
  });

  it("draws nothing on the map of another body, with no runs, or with a body not known", () => {
    expect(heatDrawnOn("Kerbin", "Mun", 8)).toBe(false);
    expect(heatDrawnOn("Kerbin", "Kerbin", 0)).toBe(false);
    expect(heatDrawnOn(undefined, "Kerbin", 8)).toBe(false);
    expect(heatDrawnOn("Kerbin", undefined, 8)).toBe(false);
  });
});
