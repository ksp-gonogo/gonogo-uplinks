import { describe, expect, it } from "vitest";
import { HeldPresent } from "./frameStampMeta.js";

const present = (captureUt: number) => ({ captureUt, captureEpoch: 1 });
const unbuilt = (captureUt: number, captureEpoch = 1) => ({
  captureUt,
  captureEpoch,
  fromRecord: true,
  undrawnReason: "nearTerrain",
});

function watching(): HeldPresent {
  const held = new HeldPresent();
  held.covers(42, present(100));
  return held;
}

describe("which record frames the held present frames cover", () => {
  it("covers a record frame with no picture, of an instant before the newest present one", () => {
    const held = watching();

    expect(held.covers(42, unbuilt(44))).toBe(true);
    expect(held.covers(42, unbuilt(45))).toBe(true);
  });

  it.each([
    ["one with a picture", { captureUt: 44, captureEpoch: 1, fromRecord: true }],
    ["one past everything held", unbuilt(100)],
    ["one after a load", unbuilt(44, 2)],
    ["a withheld one", { ...unbuilt(44), undrawnReason: "withheld" }],
  ])("does not cover %s, nor any frame after it", (_, stamp) => {
    const held = watching();

    expect(held.covers(42, stamp)).toBe(false);
    expect(held.covers(42, unbuilt(44))).toBe(false);
  });

  it("covers nothing on a camera it has seen no present picture of", () => {
    expect(watching().covers(7, unbuilt(44))).toBe(false);
  });

  it.each(["partAbsent", "withheld"])(
    "keeps what it holds over a black frame of the present saying %s",
    (undrawnReason) => {
      const held = watching();

      expect(held.covers(42, { ...present(101), undrawnReason })).toBe(false);
      expect(held.covers(42, unbuilt(44))).toBe(true);
    },
  );

  it.each([
    ["after a load", { captureUt: 30, captureEpoch: 2, undrawnReason: "withheld" }],
    ["that starts a new run", { ...present(101), undrawnReason: "withheld", restartCounter: 1 }],
  ])("lets go of what it holds at a black frame of the present %s", (_, stamp) => {
    const held = watching();
    held.covers(42, stamp);

    expect(held.covers(42, unbuilt(44, stamp.captureEpoch))).toBe(false);
  });

  it("forgets what it saw with the connection", () => {
    const held = watching();
    held.forget();

    expect(held.covers(42, unbuilt(44))).toBe(false);
  });
});
