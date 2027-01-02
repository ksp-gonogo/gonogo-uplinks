import { describe, expect, it } from "vitest";
import { CaptureTimelines, HeldPresent, stampRun } from "./frameStampMeta.js";

const present = (captureUt: number) => ({ captureUt });
const unbuilt = (captureUt: number) => ({
  captureUt,
  fromRecord: true,
  undrawnReason: "nearTerrain",
});

function watching(): HeldPresent {
  const held = new HeldPresent();
  held.covers(42, present(100), 1);
  return held;
}

describe("which record frames the held present frames cover", () => {
  it("covers a record frame with no picture, of an instant before the newest present one", () => {
    const held = watching();

    expect(held.covers(42, unbuilt(44), 1)).toBe(true);
    expect(held.covers(42, unbuilt(45), 1)).toBe(true);
  });

  it.each([
    ["one with a picture", { captureUt: 44, fromRecord: true }, 1],
    ["one past everything held", unbuilt(100), 1],
    ["one after a load", unbuilt(44), 2],
    ["a withheld one", { ...unbuilt(44), undrawnReason: "withheld" }, 1],
  ])("does not cover %s, nor any frame after it", (_, stamp, timeline) => {
    const held = watching();

    expect(held.covers(42, stamp, timeline)).toBe(false);
    expect(held.covers(42, unbuilt(44), 1)).toBe(false);
  });

  it("covers nothing on a camera it has seen no present picture of", () => {
    expect(watching().covers(7, unbuilt(44), 1)).toBe(false);
  });

  it.each(["partAbsent", "withheld"])(
    "keeps what it holds over a black frame of the present saying %s",
    (undrawnReason) => {
      const held = watching();

      expect(held.covers(42, { ...present(101), undrawnReason }, 1)).toBe(false);
      expect(held.covers(42, unbuilt(44), 1)).toBe(true);
    },
  );

  it.each([
    ["after a load", { captureUt: 30, undrawnReason: "withheld" }, 2],
    ["that starts a new run", { ...present(101), undrawnReason: "withheld", restartCounter: 1 }, 1],
  ])("lets go of what it holds at a black frame of the present %s", (_, stamp, timeline) => {
    const held = watching();
    held.covers(42, stamp, timeline);

    expect(held.covers(42, unbuilt(44), timeline)).toBe(false);
  });

  it("forgets what it saw with the connection", () => {
    const held = watching();
    held.forget();

    expect(held.covers(42, unbuilt(44), 1)).toBe(false);
  });
});

describe("the capture timeline a stamp is on", () => {
  const at = (captureUt: number, captureEpoch: number) => ({ captureUt, captureEpoch });

  it("goes on through a new capture epoch that carries on in time, as a change of scene does", () => {
    const timelines = new CaptureTimelines();
    expect(timelines.note(42, at(100, 1))).toBe(1);
    expect(timelines.note(42, at(100, 2))).toBe(1);
    expect(timelines.note(42, at(101, 3))).toBe(1);
  });

  it("is a new one when a new epoch starts any time earlier, as a load does", () => {
    const timelines = new CaptureTimelines();
    timelines.note(42, at(100, 1));
    expect(timelines.note(42, at(99.9, 2))).toBe(2);
    expect(timelines.note(42, at(101, 2))).toBe(2);
  });

  it("measures a load against the newest frame sent, not the last, where the picture has moved to the past", () => {
    const timelines = new CaptureTimelines();
    timelines.note(42, at(100, 1));
    expect(timelines.note(42, { ...at(60, 1), fromRecord: true })).toBe(1);
    expect(timelines.note(42, at(80, 2))).toBe(2);
  });

  it("is not moved by a withheld frame, whose time is not the one it shows", () => {
    const timelines = new CaptureTimelines();
    timelines.note(42, at(100, 1));
    expect(timelines.note(42, { ...at(500, 1), undrawnReason: "withheld" })).toBe(1);
    expect(timelines.note(42, at(101, 2))).toBe(1);
  });

  it("is each camera's own", () => {
    const timelines = new CaptureTimelines();
    timelines.note(42, at(100, 1));
    expect(timelines.note(7, at(50, 2))).toBe(2);
    expect(timelines.note(42, at(101, 2))).toBe(1);
  });

  it("makes a new run with the restart count, as it does with the timeline", () => {
    expect(stampRun({}, 1)).not.toBe(stampRun({}, 2));
    expect(stampRun({ restartCounter: 1 }, 1)).not.toBe(stampRun({}, 1));
  });
});
