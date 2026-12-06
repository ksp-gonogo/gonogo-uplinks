import type {
  AeroConfiguration,
  AeroFlow,
  AeroLoads,
  AeroModel,
  AeroPartState,
  AeroVector,
} from "@ksp-gonogo/sitrep-sdk";
import {
  ENTRY,
  type FarChuteWire,
  type FarTable,
  type FarTablesWire,
  partSetKey,
  tableFor,
  tablesOf,
  type Vec,
} from "./tableData.js";

const DEG = Math.PI / 180;
const ZERO: AeroVector = [0, 0, 0];

const dot = (a: AeroVector, b: AeroVector) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: AeroVector, b: AeroVector): AeroVector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const add = (a: AeroVector, b: AeroVector): AeroVector => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
const sub = (a: AeroVector, b: AeroVector): AeroVector => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
const scale = (a: AeroVector, k: number): AeroVector => [
  a[0] * k,
  a[1] * k,
  a[2] * k,
];
const length = (a: AeroVector) => Math.hypot(a[0], a[1], a[2]);
const vec = (v: Vec): AeroVector => [v.x, v.y, v.z];

interface Bracket {
  low: number;
  high: number;
  /** Where between the two, 0 to 1. */
  at: number;
}

/** The two knots of an ascending axis around `x`, held at the ends. */
function bracket(axis: readonly number[], x: number): Bracket {
  const last = axis.length - 1;
  if (last === 0 || x <= axis[0]) return { low: 0, high: 0, at: 0 };
  if (x >= axis[last]) return { low: last, high: last, at: 0 };
  let high = 1;
  while (axis[high] < x) high++;
  const low = high - 1;
  return { low, high, at: (x - axis[low]) / (axis[high] - axis[low]) };
}

/** As {@link bracket} for an axis that goes once round a circle, so the last knot meets the first. */
function bracketAround(axis: readonly number[], x: number, period: number) {
  const first = axis[0];
  const wrapped = ((((x - first) % period) + period) % period) + first;
  const last = axis.length - 1;
  if (wrapped >= axis[last]) {
    const span = first + period - axis[last];
    return { low: last, high: 0, at: (wrapped - axis[last]) / span };
  }
  return bracket(axis, wrapped);
}

const circular = (axis: readonly number[]) =>
  axis.length > 2 &&
  Math.abs(
    axis[axis.length - 1] -
      axis[0] +
      (axis[axis.length - 1] - axis[axis.length - 2]) -
      360,
  ) < 1e-6;

/** One entry's six numbers, blended over the bracketing knots. */
function blend(
  out: number[],
  data: Float32Array,
  weights: readonly (readonly [number, number])[],
): void {
  for (const [offset, w] of weights) {
    if (w === 0) continue;
    for (let k = 0; k < ENTRY; k++) out[k] += data[offset + k] * w;
  }
}

/** The loads one table gives, before it is scaled by dynamic pressure. */
export function coefficients(
  table: FarTable,
  alphaDeg: number,
  betaDeg: number,
  mach: number,
  command: number,
  density: number,
): number[] {
  const w = table.wire;
  const a = bracketAround(w.angleOfAttackAxis, alphaDeg, 360);
  const b = bracket(w.sideslipAxis, betaDeg);
  const m = bracket(w.machAxis, mach);
  const nb = w.sideslipAxis.length;
  const nm = w.machAxis.length;
  const na = w.angleOfAttackAxis.length;
  const out = new Array<number>(ENTRY).fill(0);

  const base: [number, number][] = [];
  for (const [ai, aw] of [
    [a.low, 1 - a.at],
    [a.high, a.at],
  ] as const)
    for (const [bi, bw] of [
      [b.low, 1 - b.at],
      [b.high, b.at],
    ] as const)
      for (const [mi, mw] of [
        [m.low, 1 - m.at],
        [m.high, m.at],
      ] as const)
        base.push([((ai * nb + bi) * nm + mi) * ENTRY, aw * bw * mw]);
  blend(out, table.base, base);

  /* The increments were sampled at beta 0, so they are read by angle of attack and Mach alone. */
  const slice = (block: number) => {
    const items: [number, number][] = [];
    for (const [ai, aw] of [
      [a.low, 1 - a.at],
      [a.high, a.at],
    ] as const)
      for (const [mi, mw] of [
        [m.low, 1 - m.at],
        [m.high, m.at],
      ] as const)
        items.push([((block * na + ai) * nm + mi) * ENTRY, aw * mw]);
    return items;
  };

  if (command !== 0 && table.pitchMatters) {
    const side = command > 0 ? w.commandAxis.indexOf(1) : w.commandAxis.indexOf(-1);
    if (side >= 0)
      blend(
        out,
        table.pitch,
        slice(side).map(([o, wt]) => [o, wt * Math.abs(Math.min(1, Math.max(-1, command)))]),
      );
  }

  /* Reynolds number stands in as density: the increments sit at the extra densities and are read on log density between them and the base. */
  const knots = w.densityAxis.map((d, i) => ({ at: Math.log(d), i }));
  knots.sort((p, q) => p.at - q.at);
  const here = Math.log(Math.max(density, 1e-12));
  const lowKnot = [...knots].reverse().find((k) => k.at <= here) ?? knots[0];
  const highKnot = knots.find((k) => k.at >= here) ?? knots[knots.length - 1];
  const span = highKnot.at - lowKnot.at;
  const t = span > 0 ? (here - lowKnot.at) / span : 0;
  for (const [knot, weight] of [
    [lowKnot, 1 - t],
    [highKnot, t],
  ] as const) {
    if (knot.i === 0 || weight === 0) continue;
    blend(
      out,
      table.density,
      slice(knot.i - 1).map(([o, wt]) => [o, wt * weight]),
    );
  }
  return out;
}

/** The loads on the craft at one flow, about its centre of mass. */
function loadsAt(table: FarTable, flow: AeroFlow): AeroLoads {
  const w = table.wire;
  const speed = length(flow.velocity);
  if (speed <= 0 || flow.density <= 0) return { force: ZERO, torque: ZERO };
  const nose = vec(w.noseAxis);
  const up = vec(w.upAxis);
  const right = vec(w.rightAxis);
  const down = scale(up, -1);
  const u = dot(flow.velocity, nose);
  const v = dot(flow.velocity, right);
  const d = dot(flow.velocity, down);
  const alpha = Math.atan2(d, u) / DEG;
  const beta = Math.asin(Math.max(-1, Math.min(1, v / speed))) / DEG;
  /*
   * FAR's pitch control turns the craft about its own pitch axis, the one a nose-up
   * turn is about. The caller names the axis it is turning the craft about, which for
   * a rocket on a gravity turn is any lateral axis, so the command is taken to the
   * extent that axis is the craft's pitch axis: the whole command about it, none about
   * a perpendicular one, and a reversed one about its opposite. FAR's roll and yaw
   * control are not in the table.
   */
  const pitchPlane = cross(nose, up);
  const planeLength = length(pitchPlane);
  const axisLength = flow.pitchAxis ? length(flow.pitchAxis) : 0;
  const share =
    flow.pitchAxis && planeLength > 0 && axisLength > 0
      ? dot(flow.pitchAxis, pitchPlane) / (axisLength * planeLength)
      : 1;
  const c = coefficients(
    table,
    alpha,
    beta,
    flow.mach,
    (flow.pitchControl ?? 0) * share,
    flow.density,
  );
  /* Dynamic pressure in kPa: the table's m² and m³ then give kN and kN·m. */
  const q = (0.5 * flow.density * speed * speed) / 1000;
  const force: AeroVector = [c[0] * q, c[1] * q, c[2] * q];
  const moment: AeroVector = [c[3] * q, c[4] * q, c[5] * q];
  const arm = sub(vec(w.referencePoint), flow.centreOfMass);
  return { force, torque: add(moment, cross(arm, force)) };
}

function chuteDrag(
  chutes: ReadonlyMap<string, FarChuteWire>,
  states: readonly AeroPartState[],
  flow: AeroFlow,
): AeroLoads {
  const speed = length(flow.velocity);
  let force: AeroVector = ZERO;
  let torque: AeroVector = ZERO;
  if (speed <= 0) return { force, torque };
  for (const { part, parachute } of states) {
    if (parachute !== "semi-deployed" && parachute !== "deployed") continue;
    const chute = chutes.get(part.id);
    const area =
      parachute === "deployed" ? chute?.deployedArea : chute?.semiDeployedArea;
    if (area === undefined || area === null) continue;
    /* Canopy drag coefficient 1: rho v^2 A / 2 in newtons, here in kN. */
    const f = scale(flow.velocity, (-0.5 * flow.density * speed * area) / 1000);
    force = add(force, f);
    torque = add(torque, cross(sub(part.position, flow.centreOfMass), f));
  }
  return { force, torque };
}

class FarConfiguration implements AeroConfiguration {
  readonly pitchControl: boolean;

  constructor(
    private readonly table: FarTable | undefined,
    private readonly states: readonly AeroPartState[],
    private readonly chutes: ReadonlyMap<string, FarChuteWire>,
  ) {
    this.pitchControl = table?.pitchMatters ?? false;
  }

  loads(flow: AeroFlow): AeroLoads | undefined {
    if (!this.table) return undefined;
    const body = loadsAt(this.table, flow);
    const chute = chuteDrag(this.chutes, this.states, flow);
    return {
      force: add(body.force, chute.force),
      torque: add(body.torque, chute.torque),
    };
  }

  /**
   * The point of the line the air's force acts along that lies nearest the
   * table's reference point, which is where the force acts when the flow
   * gives one.
   */
  centreOfLift(flow: AeroFlow): AeroVector | undefined {
    if (!this.table) return undefined;
    const speed = length(flow.velocity);
    if (speed <= 0) return undefined;
    const reference = vec(this.table.wire.referencePoint);
    /* Moved to the reference point, where the table's own moment is about. */
    const at = loadsAt(this.table, { ...flow, centreOfMass: reference });
    const along = scale(flow.velocity, 1 / speed);
    const lift = sub(at.force, scale(along, dot(at.force, along)));
    const size = dot(at.force, at.force);
    if (length(lift) <= 0 || size <= 0) return undefined;
    return add(reference, scale(cross(at.force, at.torque), 1 / size));
  }
}

function chutesOf(data: FarTablesWire): Map<string, FarChuteWire> {
  return new Map((data.parachutes ?? []).map((c) => [c.partId, c]));
}

/** FAR's aerodynamics, flown from the tables the mod sampled from FAR in the editor or in flight. */
export const far: AeroModel = {
  id: "far",
  configure(parts, data) {
    const wire = data as FarTablesWire;
    const table = tableFor(
      tablesOf(wire),
      parts.map((s) => s.part.id),
    );
    return new FarConfiguration(table, parts, chutesOf(wire));
  },
  parachutes(data) {
    return ((data as FarTablesWire).parachutes ?? []).flatMap((c) =>
      c.minPressure === null ||
      c.minPressure === undefined ||
      c.deployAltitude === null ||
      c.deployAltitude === undefined
        ? []
        : [
            {
              partId: c.partId,
              minPressure: c.minPressure,
              deployAltitude: c.deployAltitude,
            },
          ],
    );
  },
  gaps(parts, data) {
    const wire = data as FarTablesWire;
    const table = tableFor(
      tablesOf(wire),
      parts.map((p) => p.id),
    );
    const gaps = [
      {
        id: "far-stall-memory",
        label: "Stall is read from FAR's rising branch only",
      },
      {
        id: "far-roll-yaw",
        label: "FAR's roll and yaw control surfaces fly as fixed ones",
      },
      { id: "far-intake-drag", label: "Intake ram drag is left out" },
      {
        id: "far-chute-opening",
        label: "Parachutes open at once, not over the time FAR ramps them",
      },
    ];
    if (wire.flying)
      gaps.push({
        id: "far-flight-stages",
        label: "Parts a planned stage drops still add to FAR's forces",
      });
    if (table)
      gaps.push({
        id: "far-table-error",
        label: `FAR's forces are interpolated from a sampled table, which misses by up to ${(table.wire.holdOutError * 100).toFixed(1)} percent of the force at the worst of its random check points`,
      });
    if (
      (wire.parachutes ?? []).some(
        (c) => c.semiDeployedArea == null || c.deployedArea == null,
      )
    )
      gaps.push({
        id: "far-chute-drag",
        label: "A parachute's canopy area is not known, so it adds no drag",
      });
    return gaps;
  },
};

export { partSetKey };
