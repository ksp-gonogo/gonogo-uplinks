import { describe, expect, it } from "vitest";
import type { CameraSite } from "./CameraFeed/cameraSite.js";
import { UNHEARD_AFTER_MS } from "./CameraFeed/unheardCameras.js";
import {
  cameraEndDue,
  END_REVEAL_MARGIN_SECONDS,
  endUndatable,
} from "./cameraEndDue.js";

/** The shared view clock with the game at `present` and a one-way delay of `delay` seconds. */
const clock = (present: number, delay: number) => ({
  confirmedEdgeUt: () => present - delay,
  utNowEstimate: () => present,
  onFrame: () => () => {},
});

const elsewhere = (delaySeconds: number | undefined): CameraSite => ({
  kind: "elsewhere",
  clock: undefined,
  inContact: false,
  link: delaySeconds === undefined ? "unknown" : "live",
  delaySeconds,
});

/** A camera destroyed at UT 1000, seen live before. */
const end = { ut: 1000, neverLive: false, heldMs: 0 };

describe("cameraEndDue", () => {
  it("holds the end of a camera on the craft being flown until the delayed view has passed it", () => {
    const delay = 1200;
    const active: CameraSite = { kind: "active" };
    const due = (present: number) => cameraEndDue(end, active, clock(present, delay));

    expect(due(1000)).toBe(false);
    expect(due(1000 + delay - 1)).toBe(false);
    expect(due(1000 + delay)).toBe(false);
    expect(due(1000 + delay + END_REVEAL_MARGIN_SECONDS)).toBe(true);
  });

  it("holds the end of a camera on another craft by that craft's own delay, not the flown craft's", () => {
    const due = (present: number) =>
      cameraEndDue(end, elsewhere(1200), clock(present, 0));

    expect(due(1000)).toBe(false);
    expect(due(2199)).toBe(false);
    expect(due(2200 + END_REVEAL_MARGIN_SECONDS)).toBe(true);
  });

  it("shows an end at once where there is no delay, past the pacing margin", () => {
    expect(
      cameraEndDue(end, { kind: "ground" }, clock(1000 + END_REVEAL_MARGIN_SECONDS, 0)),
    ).toBe(true);
  });

  it("holds an end while the camera's craft is not known or was never heard from", () => {
    const late = clock(1e9, 0);
    expect(cameraEndDue(end, { kind: "pending" }, late)).toBe(false);
    expect(cameraEndDue(end, elsewhere(undefined), late)).toBe(false);
    expect(endUndatable({ kind: "pending" }, late)).toBe(true);
    expect(endUndatable(elsewhere(undefined), late)).toBe(true);
    expect(endUndatable({ kind: "active" }, late)).toBe(false);
  });

  it("shows a camera first heard of as destroyed once its craft has stayed unheard", () => {
    const never = { ut: 1000, neverLive: true, heldMs: UNHEARD_AFTER_MS - 1 };
    const view = clock(1000, 0);

    expect(cameraEndDue(never, elsewhere(undefined), view)).toBe(false);
    expect(
      cameraEndDue({ ...never, heldMs: UNHEARD_AFTER_MS }, elsewhere(undefined), view),
    ).toBe(true);
    /* A craft that has been heard from says when the end is due. */
    expect(
      cameraEndDue({ ...never, heldMs: UNHEARD_AFTER_MS }, elsewhere(1200), view),
    ).toBe(false);
  });
});
