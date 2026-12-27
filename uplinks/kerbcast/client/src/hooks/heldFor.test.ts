import { describe, expect, it } from "vitest";
import { createHeldFor } from "./heldFor.js";

/** Runs the game at `rate` for `seconds` from `from`, reading each quarter second, and returns the last reading. */
function run(
  held: ReturnType<typeof createHeldFor>,
  from: { ut: number; s: number },
  seconds: number,
  rate: number,
  delay: number,
) {
  let reading = Number.NaN;
  for (let t = 0; t <= seconds; t += 0.25) {
    const ut = from.ut + t * rate;
    reading = held.read({
      ut,
      atMs: (from.s + t) * 1000,
      warpRate: 1,
      edgeUt: ut - delay,
    });
  }
  return { reading, ut: from.ut + seconds * rate, s: from.s + seconds };
}

describe("createHeldFor", () => {
  it("before any time has passed is the delay at the warp rate", () => {
    const held = createHeldFor();
    expect(
      held.read({ ut: 100, atMs: 0, warpRate: 4, edgeUt: 60 }),
    ).toBe(10_000);
  });

  it("is the wall time a frame shown now has waited, in a game slower than the clock", () => {
    expect(run(createHeldFor(), { ut: 100, s: 0 }, 300, 0.5, 40).reading).toBeCloseTo(80_000, -1);
  });

  it("comes back down once the game keeps time again", () => {
    const held = createHeldFor();
    const slow = run(held, { ut: 100, s: 0 }, 300, 0.5, 40);
    expect(run(held, slow, 60, 1, 40).reading).toBeCloseTo(40_000, -1);
  });

  it("starts again when the capture time goes back, as for an earlier save", () => {
    const held = createHeldFor();
    const before = run(held, { ut: 1000, s: 0 }, 300, 0.5, 40);
    expect(
      held.read({ ut: 500, atMs: before.s * 1000, warpRate: 1, edgeUt: 460 }),
    ).toBe(40_000);
  });

  it("is nothing where the present may be shown", () => {
    const held = createHeldFor();
    expect(held.read({ ut: 100, atMs: 0, warpRate: 1, edgeUt: 100 })).toBe(0);
  });
});
