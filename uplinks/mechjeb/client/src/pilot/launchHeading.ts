import {
  add,
  cross,
  DEG,
  dot,
  length,
  normalize,
  scale,
  sub,
  type Vec3,
} from "./vector.js";

const NORTH_POLE: Vec3 = [0, 0, 1];

const latitudeOf = (r: Vec3): number =>
  Math.asin(Math.max(-1, Math.min(1, r[2] / length(r))));
const longitudeOf = (r: Vec3): number => Math.atan2(r[1], r[0]);

/** A velocity on the east, north and up axes at `r`. */
function toEnu(r: Vec3, v: Vec3): Vec3 {
  const lat = latitudeOf(r);
  const lon = longitudeOf(r);
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinLon = Math.sin(lon);
  const cosLon = Math.cos(lon);
  return [
    -sinLon * v[0] + cosLon * v[1],
    -sinLat * cosLon * v[0] - sinLat * sinLon * v[1] + cosLat * v[2],
    cosLat * cosLon * v[0] + cosLat * sinLon * v[1] + sinLat * v[2],
  ];
}

/** The inverse of {@link toEnu}. */
function fromEnu(r: Vec3, e: Vec3): Vec3 {
  const lat = latitudeOf(r);
  const lon = longitudeOf(r);
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinLon = Math.sin(lon);
  const cosLon = Math.cos(lon);
  return [
    -sinLon * e[0] - sinLat * cosLon * e[1] + cosLat * cosLon * e[2],
    cosLon * e[0] - sinLat * sinLon * e[1] + cosLat * sinLon * e[2],
    cosLat * e[1] + sinLat * e[2],
  ];
}

/** The angle from east toward north, in radians, of the direction that crosses the equator at `inc`, from a place at `lat`. */
function angleForInclination(inc: number, lat: number): number {
  const ratio = Math.cos(inc) / Math.cos(lat);
  if (Math.abs(ratio) > 1) {
    const wrapped = Math.atan2(Math.sin(inc), Math.cos(inc));
    return Math.abs(wrapped) < Math.PI / 2 ? 0 : Math.PI;
  }
  const angle = Math.acos(ratio);
  return inc < 0 ? -angle : angle;
}

/** `v` turned, at its horizontal speed, to the heading that gives an orbit of inclination `inc`. */
function velocityForInclination(r: Vec3, v: Vec3, inc: number): Vec3 {
  const enu = toEnu(r, v);
  const speed = Math.hypot(enu[0], enu[1]);
  const a = angleForInclination(inc, latitudeOf(r));
  return fromEnu(r, [Math.cos(a) * speed, Math.sin(a) * speed, enu[2]]);
}

/** The apoapsis radius of the orbit through `r` with velocity `v`. */
function apoapsisRadius(mu: number, r: Vec3, v: Vec3): number {
  const sma = 1 / (2 / length(r) - dot(v, v) / mu);
  const ecc = length(sub(scale(cross(v, cross(r, v)), 1 / mu), normalize(r)));
  return sma * (1 + ecc);
}

/**
 * The velocity change along `v` that leaves the orbit through `r` with an
 * apoapsis radius of `target`, found by bisecting the speed between rest and
 * escape.
 */
function deltaVToChangeApoapsisPrograde(
  mu: number,
  r: Vec3,
  v: Vec3,
  target: number,
): Vec3 {
  if (length(r) >= target && target >= 0) return [0, 0, 0];
  const direction = normalize(v);
  if (length(direction) === 0) return [0, 0, 0];
  let low = 0;
  let high = Math.sqrt((2 * mu) / length(r)) - 1;
  const at = (speed: number) =>
    apoapsisRadius(mu, r, scale(direction, speed)) - target;
  if (at(high) < 0) return sub(scale(direction, high), v);
  for (let i = 0; i < 80; i++) {
    const mid = (low + high) / 2;
    if (at(mid) < 0) low = mid;
    else high = mid;
  }
  return sub(scale(direction, (low + high) / 2), v);
}

/**
 * The compass heading, in degrees, a craft launched toward an orbit of
 * inclination `inclination` (degrees) and apoapsis radius
 * `apoapsisRadiusTarget` should fly: the heading of the velocity change that
 * raises the apoapsis and sets the plane, taking whichever of the two planes
 * (rising or falling node) costs less.
 *
 * `r` and `v` are the craft's inertial position and velocity relative to the
 * body's centre, `rotationRate` the body's turn in rad/s.
 */
export function headingForLaunchInclination(
  mu: number,
  r: Vec3,
  v: Vec3,
  inclination: number,
  rotationRate: number,
  apoapsisRadiusTarget: number,
): number {
  const inc = inclination * DEG;
  const toApoapsis = deltaVToChangeApoapsisPrograde(
    mu,
    r,
    v,
    apoapsisRadiusTarget,
  );
  const raised = add(v, toApoapsis);
  const plane = sub(velocityForInclination(r, raised, inc), raised);
  const otherPlane = sub(velocityForInclination(r, raised, -inc), raised);
  const a = add(toApoapsis, plane);
  const b = add(toApoapsis, otherPlane);
  let result = length(a) < length(b) ? a : b;
  const up = normalize(r);
  const overGround = sub(v, cross(scale(NORTH_POLE, rotationRate), r));
  const horizontal = sub(overGround, scale(up, dot(overGround, up)));
  if (
    length(horizontal) / length(plane) < 0.05 &&
    Math.abs(length(a) - length(b)) / length(a) < 0.05
  )
    result = a;
  const enu = toEnu(r, result);
  const heading = Math.atan2(enu[0], enu[1]);
  return (((heading % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / DEG;
}

/**
 * The velocity change, on the run's axes, that sets the orbit through `r` and
 * `v` to inclination `inclination` degrees at constant horizontal speed.
 */
export function deltaVToChangeInclination(
  r: Vec3,
  v: Vec3,
  inclination: number,
): Vec3 {
  return sub(velocityForInclination(r, v, inclination * DEG), v);
}

/** The velocity of a circular orbit through `r` in the plane whose normal is `h`, going the way `h` turns. */
export function circularVelocityInPlane(mu: number, r: Vec3, h: Vec3): Vec3 {
  return scale(normalize(cross(h, r)), Math.sqrt(mu / length(r)));
}

/** The velocity change that makes the orbit through `r` and `v` circular at `r`, in its own plane. */
export function deltaVToCircularize(mu: number, r: Vec3, v: Vec3): Vec3 {
  return sub(circularVelocityInPlane(mu, r, cross(r, v)), v);
}

/** The place and velocity at the apoapsis of the orbit through `r` and `v`, or `undefined` for a path that does not close. */
export function stateAtApoapsis(
  mu: number,
  r: Vec3,
  v: Vec3,
): { position: Vec3; velocity: Vec3 } | undefined {
  const h = cross(r, v);
  const ecc = sub(scale(cross(v, h), 1 / mu), normalize(r));
  const e = length(ecc);
  if (e >= 1) return undefined;
  if (e < 1e-9) return { position: r, velocity: v };
  const sma = 1 / (2 / length(r) - dot(v, v) / mu);
  const ra = sma * (1 + e);
  const position = scale(normalize(ecc), -ra);
  return {
    position,
    velocity: scale(normalize(cross(h, position)), length(h) / ra),
  };
}
