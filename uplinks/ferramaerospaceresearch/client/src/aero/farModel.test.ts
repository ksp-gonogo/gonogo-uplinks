import { describe, expect, it } from "vitest";
import { far } from "./farModel.js";
import type { FarTablesWire, FarTableWire } from "./tableData.js";

const pack = (values: Float32Array): string => {
  const bytes = new Uint8Array(values.buffer);
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
};

const alphas = [...Array.from({ length: 31 }, (_, i) => -150 + i * 10), 180];
const betas = [-20, -10, -5, -2, 0, 2, 5, 10, 20];
const machs = [0.1, 0.5, 0.8, 1, 2, 5];

/** A table whose entry is `fill(alpha, beta, mach)`, with increments from `pitch` and `density`. */
function table(
  ids: string[],
  fill: (alpha: number, beta: number, mach: number) => number[],
  extra: {
    pitch?: (alpha: number, mach: number, command: number) => number[];
    density?: (alpha: number, mach: number, which: number) => number[];
  } = {},
): FarTableWire {
  const base: number[] = [];
  for (const a of alphas)
    for (const b of betas) for (const m of machs) base.push(...fill(a, b, m));
  const pitch: number[] = [];
  for (const c of [-1, 1])
    for (const a of alphas)
      for (const m of machs)
        pitch.push(...(extra.pitch?.(a, m, c) ?? [0, 0, 0, 0, 0, 0]));
  const density: number[] = [];
  for (const w of [1, 2])
    for (const a of alphas)
      for (const m of machs)
        density.push(...(extra.density?.(a, m, w) ?? [0, 0, 0, 0, 0, 0]));
  return {
    partIds: ids,
    referencePoint: { x: 0, y: 0, z: 0 },
    noseAxis: { x: 0, y: 1, z: 0 },
    rightAxis: { x: 1, y: 0, z: 0 },
    upAxis: { x: 0, y: 0, z: -1 },
    machAxis: machs,
    angleOfAttackAxis: alphas,
    sideslipAxis: betas,
    commandAxis: [-1, 1],
    densityAxis: [1.2, 0.6, 0.1],
    base: pack(new Float32Array(base)),
    pitch: pack(new Float32Array(pitch)),
    densityIncrement: pack(new Float32Array(density)),
    holdOutError: 0.031,
  };
}

const wire = (tables: FarTableWire[]): FarTablesWire => ({
  craftKey: "k",
  farVersion: "0.17.0.0",
  adiabaticIndex: 1.4,
  tables,
});

const part = (id: string) => ({
  part: { id, position: [0, 0, 0] as const, rotation: [0, 0, 0, 1] as const },
});

const flow = (v: [number, number, number], extra = {}) => ({
  velocity: v,
  angularVelocity: [0, 0, 0] as const,
  centreOfMass: [0, 0, 0] as const,
  density: 1.2,
  pressure: 101,
  mach: 0.3,
  partMass: [1],
  ...extra,
});

describe("FAR's aero model", () => {
  it("scales the table's force by dynamic pressure, in kN", () => {
    const data = wire([table(["a"], () => [0, -2, 0, 0, 0, 0])]);
    const loads = far
      .configure([part("a")], data)
      .loads(flow([0, 100, 0]));
    /* q = 0.5 * 1.2 * 100^2 = 6 kPa, and the coefficient is -2 m2 */
    expect(loads?.force[1]).toBeCloseTo(-12, 4);
    expect(loads?.torque).toEqual([0, 0, 0]);
  });

  it("reads angle of attack from the flow along the craft's down axis", () => {
    const data = wire([
      table(["a"], (alpha) => [0, 0, alpha, 0, 0, 0]),
    ]);
    const config = far.configure([part("a")], data);
    /* Down is +z here, so a flow with +z in it is a positive angle of attack. */
    const atTen = config.loads(
      flow([0, 100 * Math.cos(Math.PI / 18), 100 * Math.sin(Math.PI / 18)]),
    );
    expect(atTen?.force[2]).toBeCloseTo(10 * 6, 1);
  });

  it("wraps angle of attack through 180 degrees", () => {
    const data = wire([table(["a"], (alpha) => [Math.abs(alpha), 0, 0, 0, 0, 0])]);
    const config = far.configure([part("a")], data);
    const behind = config.loads(flow([0, -100, 0.0001]));
    expect(behind?.force[0]).toBeGreaterThan(0.99 * 180 * 6);
    expect(behind?.force[0]).toBeLessThan(1.01 * 180 * 6);
  });

  it("moves the moment to the centre of mass with r x F", () => {
    const data = wire([table(["a"], () => [0, -1, 0, 0, 0, 0])]);
    const loads = far
      .configure([part("a")], data)
      .loads(flow([0, 100, 0], { centreOfMass: [0, 0, 1] }));
    /* arm = reference - com = (0,0,-1); F = (0,-6,0); arm x F = (-6, 0, 0)... */
    expect(loads?.torque[0]).toBeCloseTo(-6, 4);
  });

  it("adds the pitch increment in proportion to the command, and flags the control", () => {
    const data = wire([
      table(["a"], () => [0, 0, 0, 0, 0, 0], {
        pitch: (_a, _m, c) => [0, 0, 0, c * 3, 0, 0],
      }),
    ]);
    const config = far.configure([part("a")], data);
    expect(config.pitchControl).toBe(true);
    const half = config.loads(flow([0, 100, 0], { pitchControl: 0.5 }));
    expect(half?.torque[0]).toBeCloseTo(0.5 * 3 * 6, 4);
    const down = config.loads(flow([0, 100, 0], { pitchControl: -1 }));
    expect(down?.torque[0]).toBeCloseTo(-3 * 6, 4);
  });

  it("takes the pitch command only to the extent the caller's axis is the craft's pitch axis", () => {
    const data = wire([
      table(["a"], () => [0, 0, 0, 0, 0, 0], {
        pitch: (_a, _m, c) => [0, 0, 0, c * 3, 0, 0],
      }),
    ]);
    const config = far.configure([part("a")], data);
    /* The craft's nose-up axis is nose x up = (0,1,0) x (0,0,-1) = (-1,0,0). */
    const about = (pitchAxis: [number, number, number]) =>
      config.loads(flow([0, 100, 0], { pitchControl: 1, pitchAxis }))?.torque[0];
    expect(about([-1, 0, 0])).toBeCloseTo(3 * 6, 4);
    expect(about([1, 0, 0])).toBeCloseTo(-3 * 6, 4);
    expect(about([0, 0, -1])).toBeCloseTo(0, 6);
    expect(about([-1, 0, -1])).toBeCloseTo((3 * 6) / Math.SQRT2, 4);
  });

  it("reports no pitch control where the pitch block is only single-precision round-off", () => {
    const data = wire([
      table(["a"], () => [0, 100, 0, 0, 0, 0], {
        pitch: (_a, _m, c) => [0, 0, 0, c * 7.5e-6, 0, 0],
      }),
    ]);
    expect(far.configure([part("a")], data).pitchControl).toBe(false);
  });

  it("reports pitch control where the pitch block is a real fraction of the base block", () => {
    const data = wire([
      table(["a"], () => [0, 100, 0, 0, 0, 0], {
        pitch: (_a, _m, c) => [0, 0, 0, c * 30, 0, 0],
      }),
    ]);
    expect(far.configure([part("a")], data).pitchControl).toBe(true);
  });

  it("reports no pitch control for a table with no pitch effect", () => {
    const data = wire([table(["a"], () => [0, 0, 0, 0, 0, 0])]);
    expect(far.configure([part("a")], data).pitchControl).toBe(false);
  });

  it("reads the density increment on log density between the sampled densities", () => {
    const data = wire([
      table(["a"], () => [0, 0, 0, 0, 0, 0], {
        density: (_a, _m, which) => [0, which, 0, 0, 0, 0],
      }),
    ]);
    const config = far.configure([part("a")], data);
    const at = (density: number) =>
      (config.loads(flow([0, 100, 0], { density }))?.force[1] ?? 0) /
      ((0.5 * density * 100 * 100) / 1000);
    expect(at(1.2)).toBeCloseTo(0, 5);
    expect(at(0.6)).toBeCloseTo(1, 5);
    expect(at(0.1)).toBeCloseTo(2, 5);
    expect(at(0.01)).toBeCloseTo(2, 5);
  });

  it("gives no force with no air or no speed", () => {
    const data = wire([table(["a"], () => [1, 1, 1, 1, 1, 1])]);
    const config = far.configure([part("a")], data);
    expect(config.loads(flow([0, 0, 0]))?.force).toEqual([0, 0, 0]);
    expect(config.loads(flow([0, 100, 0], { density: 0 }))?.force).toEqual([
      0, 0, 0,
    ]);
  });

  it("gives the same loads for the same flow", () => {
    const data = wire([table(["a"], (a, b, m) => [a / 90, b / 20, m, 0, 0, 0])]);
    const config = far.configure([part("a")], data);
    const f = flow([30, 120, 20], { pitchControl: 0.3 });
    expect(config.loads(f)).toEqual(config.loads(f));
  });

  it("picks the table for the parts still attached, and the smallest superset after a part leaves", () => {
    const whole = table(["a", "b", "c"], () => [0, -1, 0, 0, 0, 0]);
    const upper = table(["a"], () => [0, -4, 0, 0, 0, 0]);
    const data = wire([whole, upper]);
    const force = (ids: string[]) =>
      far
        .configure(ids.map(part), data)
        .loads(flow([0, 100, 0]))?.force[1];
    expect(force(["a", "b", "c"])).toBeCloseTo(-6, 4);
    expect(force(["a"])).toBeCloseTo(-24, 4);
    expect(force(["a", "b"])).toBeCloseTo(-6, 4);
  });

  it("names the chutes it opens, and skips one whose figures are missing", () => {
    const data: FarTablesWire = {
      ...wire([table(["a"], () => [0, 0, 0, 0, 0, 0])]),
      parachutes: [
        { partId: "a", minPressure: 0.04, deployAltitude: 1000 },
        { partId: "b", minPressure: null, deployAltitude: null },
      ],
    };
    expect(far.parachutes?.(data)).toEqual([
      { partId: "a", minPressure: 0.04, deployAltitude: 1000 },
    ]);
  });

  it("adds canopy drag for a deployed chute with a known area and says when the area is unknown", () => {
    const data: FarTablesWire = {
      ...wire([table(["a"], () => [0, 0, 0, 0, 0, 0])]),
      parachutes: [
        { partId: "a", minPressure: 0.04, deployAltitude: 1000, deployedArea: 100 },
      ],
    };
    const states = [{ ...part("a"), parachute: "deployed" as const }];
    const loads = far.configure(states, data).loads(flow([0, -50, 0]));
    /* rho v^2 A / 2 = 1.2 * 2500 * 100 / 2 = 150 kN, against the motion */
    expect(loads?.force[1]).toBeCloseTo(150, 3);
    expect(far.gaps?.([part("a").part], data).map((g) => g.id)).toContain(
      "far-chute-drag",
    );
  });

  it("says how far off the table can be at its worst random check point, from its measured hold-out error", () => {
    const data = wire([table(["a"], () => [0, 0, 0, 0, 0, 0])]);
    const gap = far.gaps?.([part("a").part], data).find((g) => g.id === "far-table-error");
    expect(gap?.label).toContain("3.1 percent");
  });
});
