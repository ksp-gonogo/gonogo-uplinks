import type { D3 } from "./raPrecompute.js";

/*
 * The two RealAntennas aims that turn with Unity's Vector3.RotateTowards and
 * Quaternion.AngleAxis, in KSP's own axes and single precision, ported from the
 * plugin's C# port (RaUnity in RaLiveLink.cs). Unity's maths is native, so the
 * port follows its algorithms and differs from Unity's own answers in the last
 * bits for some inputs; the C# port holds that difference, and this port is
 * held to the C# port's answers by golden-fixtures/port-vectors.json.
 */

const f = Math.fround;
const PI_F = f(Math.PI);
const EPSILON = f(0.00001);

type V = readonly [number, number, number];
type Q = readonly [number, number, number, number];

const fromD = (d: D3): V => [f(d[0]), f(d[1]), f(d[2])];

const mag = (v: V): number =>
	f(Math.sqrt(f(f(f(v[0] * v[0]) + f(v[1] * v[1])) + f(v[2] * v[2]))));
const div = (v: V, d: number): V => [f(v[0] / d), f(v[1] / d), f(v[2] / d)];
const cross = (l: V, r: V): V => [
	f(f(l[1] * r[2]) - f(l[2] * r[1])),
	f(f(l[2] * r[0]) - f(l[0] * r[2])),
	f(f(l[0] * r[1]) - f(l[1] * r[0])),
];

/* Matrix3x3f.SetAxisAngle (GetRotMatrixNormVec), applied to a point. */
function axisAngle(n: V, radians: number, v: V): V {
	const s = f(Math.sin(radians));
	const c = f(Math.cos(radians));
	const xx = f(n[0] * n[0]);
	const yy = f(n[1] * n[1]);
	const zz = f(n[2] * n[2]);
	const xy = f(n[0] * n[1]);
	const yz = f(n[1] * n[2]);
	const zx = f(n[2] * n[0]);
	const xs = f(n[0] * s);
	const ys = f(n[1] * s);
	const zs = f(n[2] * s);
	const oc = f(1 - c);
	const m00 = f(f(oc * xx) + c);
	const m10 = f(f(oc * xy) - zs);
	const m20 = f(f(oc * zx) + ys);
	const m01 = f(f(oc * xy) + zs);
	const m11 = f(f(oc * yy) + c);
	const m21 = f(f(oc * yz) - xs);
	const m02 = f(f(oc * zx) - ys);
	const m12 = f(f(oc * yz) + xs);
	const m22 = f(f(oc * zz) + c);
	return [
		f(f(f(m00 * v[0]) + f(m10 * v[1])) + f(m20 * v[2])),
		f(f(f(m01 * v[0]) + f(m11 * v[1])) + f(m21 * v[2])),
		f(f(f(m02 * v[0]) + f(m12 * v[1])) + f(m22 * v[2])),
	];
}

/* Unity's native RotateTowards with no change of magnitude allowed, which is how RealAntennas calls it. */
function rotateTowards(from: V, to: V, maxRadians: number): V {
	const fromMag = mag(from);
	const toMag = mag(to);
	if (!(fromMag > EPSILON) || !(toMag > EPSILON)) return from;
	const a = div(from, fromMag);
	const b = div(to, toMag);
	const dot = f(f(f(a[0] * b[0]) + f(a[1] * b[1])) + f(a[2] * b[2]));
	if (dot > f(1 - EPSILON) || dot < f(-1 + EPSILON)) return from;
	const angle = f(Math.acos(dot));
	const c = cross(a, b);
	const crossMag = mag(c);
	const axis: V = crossMag > EPSILON ? div(c, crossMag) : [0, 0, 0];
	const turned = axisAngle(axis, Math.min(maxRadians, angle), a);
	return [
		f(turned[0] * fromMag),
		f(turned[1] * fromMag),
		f(turned[2] * fromMag),
	];
}

/* Unity's native AxisAngleToQuaternionSafe, from degrees. */
function angleAxis(degrees: number, axis: V): Q {
	const m = mag(axis);
	if (!(m > f(0.000001))) return [0, 0, 0, 1];
	const half = f(f(degrees * f(PI_F / 180)) * 0.5);
	const s = f(f(Math.sin(half)) / m);
	return [f(s * axis[0]), f(s * axis[1]), f(s * axis[2]), f(Math.cos(half))];
}

/* Quaternion * Vector3 as KSP's Mono runs it: each local rounded to float, each expression evaluated in double. */
function rotate(r: Q, p: V): V {
	const [rx, ry, rz, rw] = r;
	const n1 = f(rx * 2);
	const n2 = f(ry * 2);
	const n3 = f(rz * 2);
	const n4 = f(rx * n1);
	const n5 = f(ry * n2);
	const n6 = f(rz * n3);
	const n7 = f(rx * n2);
	const n8 = f(rx * n3);
	const n9 = f(ry * n3);
	const n10 = f(rw * n1);
	const n11 = f(rw * n2);
	const n12 = f(rw * n3);
	const [x, y, z] = p;
	return [
		f((1 - (n5 + n6)) * x + (n7 - n12) * y + (n8 + n11) * z),
		f((n7 + n12) * x + (1 - (n4 + n6)) * y + (n9 - n10) * z),
		f((n8 - n11) * x + (n9 + n10) * y + (1 - (n4 + n5)) * z),
	];
}

const toD = (v: V): D3 => [v[0], v[1], v[2]];

/** `AntennaTargetAzEl.GetPosition`, from the north pole's and the local up's directions. */
export function azimuthElevation(
	north: D3,
	up: D3,
	azimuth: number,
	elevation: number,
): D3 {
	const u = fromD(up);
	let v = rotateTowards(u, fromD(north), f(PI_F / 2));
	v = rotate(angleAxis(azimuth, u), v);
	return toD(rotateTowards(v, u, f(f(elevation * PI_F) / 180)));
}

/** `AntennaTargetOrbitRelative.GetPosition`, from the normalized orbital velocity and the local up. */
export function orbitRelative(
	velocity: D3,
	up: D3,
	forward: number,
	elevation: number,
): D3 {
	const vel = fromD(velocity);
	const axis = cross(vel, fromD(up));
	const v = rotate(angleAxis(forward, axis), vel);
	return toD(rotateTowards(v, axis, f(f(elevation * PI_F) / 180)));
}
