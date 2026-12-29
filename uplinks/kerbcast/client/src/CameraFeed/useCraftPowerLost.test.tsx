/**
 * The no-power state follows the craft's Electric Charge as it reaches the
 * command centre: under a one-way signal delay an empty battery is known only
 * once that reading has had time to arrive. Runs the real hook over the real
 * telemetry pipeline on a stream the test feeds by hand.
 */

import { CameraKind, type CameraState } from "@ksp-gonogo/kerbcast";
import { act, renderHook, setupStreamFixture } from "@ksp-gonogo/sitrep-sdk/testing";
import { describe, expect, it } from "vitest";
import { useCraftPowerLost } from "./useCraftPowerLost.js";

const CAMERA = {
  flightId: 42,
  kind: CameraKind.Part,
  vesselName: "Kerbal X",
} as CameraState;

/** Mounts the hook under a one-way delay, with the game at UT 100 and the battery charged. */
function mount(delaySeconds: number, craftId?: string) {
  const stream = setupStreamFixture({ delaySeconds });
  const { result } = renderHook(() => useCraftPowerLost(CAMERA, craftId).lost, {
    wrapper: stream.Provider,
  });
  const frame = () => act(() => stream.store.beginFrame());
  const charge = (current: number, ut: number) =>
    act(() => {
      const at = { validAt: ut, deliveredAt: ut };
      stream.emit("vessel.identity", { vesselId: "a", name: "Kerbal X" }, at);
      stream.emit(
        "vessel.resources",
        { resources: { ElectricCharge: { current, max: 100, active: true } } },
        at,
      );
    });
  /** Moves the game on by `seconds` and reports what the hook reads then. */
  const after = (seconds: number) => {
    stream.wall.advanceBy(seconds);
    frame();
    return result.current;
  };
  stream.wall.advanceBy(100);
  charge(40, 100);
  frame();
  return { charge, after, lost: () => result.current };
}

describe("useCraftPowerLost", () => {
  it("reads an empty battery at once with no signal delay", () => {
    const { charge, after } = mount(0);
    expect(after(10)).toBe(false);
    charge(0, 110);
    expect(after(0)).toBe(true);
  });

  it("reads an empty battery no earlier than the one-way delay after the craft lost power", () => {
    const { charge, after } = mount(4);
    expect(after(10)).toBe(false);

    /* The craft loses power at UT 110. */
    charge(0, 110);
    expect(after(0)).toBe(false);
    expect(after(2)).toBe(false);
    expect(after(1.9)).toBe(false);

    /* UT 114: the reading has crossed the 4 s delay. */
    expect(after(0.2)).toBe(true);
  });

  it.each([
    ["the craft being flown", "vessel:a", true],
    ["another craft of the same name", "vessel:b", false],
  ])("reads the empty battery of the craft being flown for a camera on %s: %s, %s", (_where, craftId, lost) => {
    const { charge, after } = mount(0, craftId);
    after(10);
    charge(0, 110);
    expect(after(0)).toBe(lost);
  });
});
