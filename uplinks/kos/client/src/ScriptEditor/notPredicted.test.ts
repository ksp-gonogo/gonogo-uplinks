import { describe, expect, it } from "vitest";
import { notPredictedReads } from "./notPredicted.js";

const reads = (text: string) => notPredictedReads(text).map((r) => ({ read: r.read, text: text.slice(r.from, r.to) }));

describe("the reads of a script the prediction does not carry", () => {
  it("marks a suffix the structure leaves out, naming the whole read as the run does", () => {
    expect(reads("print ship:sensors:pres.\n")).toEqual([{ read: "SHIP:SENSORS", text: "ship:sensors" }]);
  });

  it("walks the structure each suffix leads to", () => {
    expect(reads("print ship:orbit:apoapsis.\nprint ship:orbit:hasnextpatch.\n")).toEqual([
      { read: "SHIP:ORBIT:HASNEXTPATCH", text: "ship:orbit:hasnextpatch" },
    ]);
  });

  it("marks a global the prediction does not carry, and a function and list only the game has", () => {
    expect(reads("print kuniverse:activevessel.\nset v to vessel(\"Station\").\nlist sensors in s.\nlist engines in e.\n")).toEqual([
      { read: "KUNIVERSE", text: "kuniverse" },
      { read: "VESSEL()", text: "vessel" },
      { read: "LIST SENSORS", text: "list sensors" },
    ]);
  });

  it("leaves a global the script sets, locks or switches alone, and marks it where it is read", () => {
    expect(reads("lock steering to heading(90, 80).\nsas off.\nset gear to true.\nunlock steering.\nprint sas.\ntoggle lights.\n")).toEqual([
      { read: "SAS", text: "sas" },
      { read: "LIGHTS", text: "lights" },
    ]);
  });

  it("stops walking where it no longer knows the structure", () => {
    expect(reads("print ship:parts:length.\nprint ship:stagedeltav(1):foo.\nprint core:part:tag.\nprint x:sensors.\n")).toEqual([
      { read: "CORE:PART", text: "core:part" },
    ]);
  });

  it("reads nothing in strings or comments", () => {
    expect(reads('print "ship:sensors". // kuniverse\n')).toEqual([]);
  });

  it("reads a resource the craft carries as a suffix of the ship", () => {
    expect(reads("print ship:liquidfuel + stage:oxidizer.\n")).toEqual([]);
  });
});
