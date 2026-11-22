import {
  type Vec3Tuple,
  vecAdd,
  vecCross,
  vecDot,
  vecNorm,
  vecScale,
  vecSub,
} from "@ksp-gonogo/sitrep-sdk/maths";

/** A place or velocity as `[x, y, z]`, on the axes a predicted run flies on, with z toward the body's north pole. */
export type Vec3 = Vec3Tuple;

export const DEG = Math.PI / 180;

export const add = vecAdd;
export const sub = vecSub;
export const scale = vecScale;
export const dot = vecDot;
export const cross = vecCross;
export const length = vecNorm;

export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l === 0 ? [0, 0, 0] : scale(a, 1 / l);
};

/** The angle between two vectors in radians, 0 when either has no length. */
export const angleBetween = (a: Vec3, b: Vec3): number => {
  const la = length(a);
  const lb = length(b);
  if (la === 0 || lb === 0) return 0;
  return Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (la * lb))));
};

/** Up, east and north at a position, as unit vectors. */
export function horizonAt(position: Vec3): {
  up: Vec3;
  east: Vec3;
  north: Vec3;
} {
  const up = normalize(position);
  const reach = Math.hypot(up[0], up[1]) || 1;
  const east: Vec3 = [-up[1] / reach, up[0] / reach, 0];
  return { up, east, north: cross(up, east) };
}

/** The direction `heading` degrees clockwise of north and `pitch` degrees above the horizon at `position`. */
export function directionOf(
  position: Vec3,
  heading: number,
  pitch: number,
): Vec3 {
  const { up, east, north } = horizonAt(position);
  const across = add(
    scale(east, Math.sin(heading * DEG)),
    scale(north, Math.cos(heading * DEG)),
  );
  return add(
    scale(across, Math.cos(pitch * DEG)),
    scale(up, Math.sin(pitch * DEG)),
  );
}

/** The compass heading in degrees, 0 to 360, and the pitch above the horizon in degrees of a direction at `position`. */
export function headingAndPitch(
  position: Vec3,
  direction: Vec3,
): { heading: number; pitch: number } {
  const { up, east, north } = horizonAt(position);
  const heading =
    (((Math.atan2(dot(direction, east), dot(direction, north)) / DEG) % 360) +
      360) %
    360;
  const pitch = 90 - angleBetween(direction, up) / DEG;
  return { heading, pitch };
}

/**
 * `from` turned toward `to` by at most `limit` radians, as a unit vector. A
 * `to` already within `limit` of `from` comes back as its own direction.
 */
export function rotateTowards(from: Vec3, to: Vec3, limit: number): Vec3 {
  const f = normalize(from);
  const t = normalize(to);
  const angle = angleBetween(f, t);
  if (angle <= limit) return t;
  let across = sub(t, scale(f, dot(t, f)));
  if (length(across) < 1e-12) {
    /* Opposite directions have no single plane between them, so any perpendicular will do. */
    across = Math.abs(f[0]) < 0.9 ? cross(f, [1, 0, 0]) : cross(f, [0, 1, 0]);
  }
  const p = normalize(across);
  return add(scale(f, Math.cos(limit)), scale(p, Math.sin(limit)));
}
