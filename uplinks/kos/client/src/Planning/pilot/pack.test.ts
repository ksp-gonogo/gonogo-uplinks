import { describe, expect, it, vi } from "vitest";
import { blend, pack } from "./pack.js";

type State = { t: number } & Record<string, unknown>;

/* The game's reading of a packed review, as SimPacking.Unpack does it. */
function unpack(
  packed: ReturnType<typeof pack>["packed"],
  last: Record<string, unknown> | undefined,
): State[] {
  let before = last;
  const keys = packed.states.map((key) => {
    const full: Record<string, unknown> = { ...(before ?? {}) };
    for (const k of (key.unset as string[] | undefined) ?? []) delete full[k];
    for (const [k, v] of Object.entries(key)) if (k !== "unset") full[k] = v;
    before = full;
    return full;
  });
  const times = packed.ticks.flatMap(([first, step, count]) =>
    Array.from({ length: count }, (_, i) => first + i * step),
  );
  return times.map((time, i) => {
    let k = 0;
    while (k < packed.at.length - 1 && packed.at[k + 1] <= i) k++;
    if (packed.at[k] === i) return keys[k] as State;
    const t0 = times[packed.at[k]];
    const t1 = times[packed.at[k + 1]];
    return blend(keys[k], keys[k + 1], (time - t0) / (t1 - t0)) as State;
  });
}

/* A powered climb: altitude curving up, fuel draining, a stage at 3 s and a program started at 1 s. */
const climb = (n: number, from = 0): State[] =>
  Array.from({ length: n }, (_, i) => {
    const t = from + i * 0.02;
    return {
      t,
      status: t < 0.5 ? "PRELAUNCH" : "FLYING",
      stage: t < 3 ? 3 : 2,
      altitude: 72 + 4 * t * t,
      position: [600_072 + 4 * t * t, 175 * t, 0],
      stageResources: { SolidFuel: Math.max(0, 300 - 20 * t) },
      ...(Math.abs(t - 1) < 1e-9 ? { start: { cpu: "flight", file: "a.ks", args: [] } } : {}),
    };
  });

describe("a review's ticks packed for the kOS simulation", () => {
  it("unpacks to every tick within a few parts per million, with each one-off field on its own tick", () => {
    const states = climb(300);
    const { packed } = pack(states, undefined);
    const ticks = unpack(packed, undefined);

    expect(ticks).toHaveLength(states.length);
    expect(packed.states.length).toBeLessThan(states.length);
    states.forEach((s, i) => {
      const got = ticks[i];
      expect(got.status).toBe(s.status);
      expect(got.stage).toBe(s.stage);
      expect("start" in got).toBe("start" in s);
      expect(got.altitude as number).toBeCloseTo(s.altitude as number, 2);
      expect(got.t).toBeCloseTo(s.t, 6);
    });
  });

  it("writes each key against the session's last, and unsets what it no longer has", () => {
    const first = pack(climb(60), undefined);
    const second = pack(climb(60, 1.2), first.last);

    expect(second.packed.states[0]).not.toHaveProperty("status");
    expect(unpack(second.packed, first.last)[0]).toMatchObject({ status: "FLYING", stage: 3 });
    const startKey = first.packed.states.findIndex((k) => "start" in k);
    expect(first.packed.states[startKey + 1].unset).toEqual(["start"]);
  });

  it("tells which fields changed since the last key without writing them out", () => {
    const written = vi.spyOn(JSON, "stringify");
    try {
      pack(climb(300), undefined);
      expect(written).not.toHaveBeenCalled();
    } finally {
      written.mockRestore();
    }
  });
});
