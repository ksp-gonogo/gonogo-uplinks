import { coefficients } from "../aero/farModel.js";
import type { FarTable } from "../aero/tableData.js";

const DEG = Math.PI / 180;

type Vec = [number, number, number];
const vec = (v: { x: number; y: number; z: number }): Vec => [v.x, v.y, v.z];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec): Vec => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : a;
};

/** One curve of a craft's aerodynamics: where it is read and the three figures there, per unit of dynamic pressure. */
export interface Curve {
  x: number[];
  /** Force across the path of the craft, over dynamic pressure, in m². */
  lift: number[];
  /** Force along the path, against it, over dynamic pressure, in m². */
  drag: number[];
  /** Pitching moment about the table's reference point, positive nose-up, over dynamic pressure, in m³. */
  moment: number[];
}

/**
 * The table read at one angle of attack and Mach number, at no sideslip, no
 * pitch command and the air the base block was sampled in. Lift and drag are
 * the table's force taken across and along the craft's path in the plane of
 * the nose and the up axis, and the moment is its moment about the axis a
 * nose-up turn is about.
 */
function at(table: FarTable, alpha: number, mach: number) {
  const w = table.wire;
  const c = coefficients(table, alpha, 0, mach, 0, w.densityAxis[0]);
  const nose = vec(w.noseAxis);
  const up = vec(w.upAxis);
  const down: Vec = [-up[0], -up[1], -up[2]];
  const a = alpha * DEG;
  const along: Vec = [
    nose[0] * Math.cos(a) + down[0] * Math.sin(a),
    nose[1] * Math.cos(a) + down[1] * Math.sin(a),
    nose[2] * Math.cos(a) + down[2] * Math.sin(a),
  ];
  const across: Vec = [
    nose[0] * Math.sin(a) - down[0] * Math.cos(a),
    nose[1] * Math.sin(a) - down[1] * Math.cos(a),
    nose[2] * Math.sin(a) - down[2] * Math.cos(a),
  ];
  const force: Vec = [c[0], c[1], c[2]];
  const moment: Vec = [c[3], c[4], c[5]];
  return {
    lift: dot(force, across),
    drag: -dot(force, along),
    moment: dot(moment, unit(cross(nose, up))),
  };
}

/** The curves against angle of attack, at the Mach number given, over the angles of the table within `from` and `to` degrees. */
export function againstAngle(
  table: FarTable,
  mach: number,
  from: number,
  to: number,
): Curve {
  const x = table.wire.angleOfAttackAxis.filter((a) => a >= from && a <= to);
  const read = x.map((alpha) => at(table, alpha, mach));
  return {
    x,
    lift: read.map((r) => r.lift),
    drag: read.map((r) => r.drag),
    moment: read.map((r) => r.moment),
  };
}

/** The curves against Mach number, at the angle of attack given, over the Mach numbers of the table up to `to`. */
export function againstMach(
  table: FarTable,
  alpha: number,
  to: number,
): Curve {
  const x = table.wire.machAxis.filter((m) => m <= to);
  const read = x.map((mach) => at(table, alpha, mach));
  return {
    x,
    lift: read.map((r) => r.lift),
    drag: read.map((r) => r.drag),
    moment: read.map((r) => r.moment),
  };
}
