/*
 * RealAntennas 2.12.0.0's link computation for one pair of ends, ported from
 * the plugin's C# port (RaPrecompute.cs) so a worker can run the same
 * arithmetic. RealAntennas works its figures in single precision: every
 * float operation is rounded with Math.fround, every double one is left as it
 * is, and each Unity.Mathematics function is the managed definition the C#
 * port uses. Held to the C# answers by golden-fixtures/ra-physics.json.
 */

export type D3 = readonly [number, number, number];

const f = Math.fround;
const PI_F = f(Math.PI);

/** One antenna's figures, as RealAntennas' `Precompute.GatherAllAntennas` reads them. */
export interface LinkAntenna {
	id: string;
	/** The band, which two antennas must share to talk. */
	band: string;
	/** The antenna's tech level, which RealAntennas' router gates a relay hop on. Absent where it was not read. */
	techLevel?: number | null;
	txPower: number;
	frequency: number;
	gain: number;
	beamwidth: number;
	/** A dish with no target, which RealAntennas points at whichever end it is talking to. */
	isTracking: boolean;
	/** The receiver's own noise temperature, in kelvin. */
	microwaveTemp: number;
	encoderTechLevel: number;
	codingRate: number;
	requiredEbN0: number;
	maxSymbolRate: number;
	minSymbolRate: number;
	modulationBits: number;
}

/** One end of a link at one instant: where it is, its surface normal, and each antenna with the direction it points. */
export interface LinkEnd {
	position: D3;
	surfaceNormal: D3;
	isGroundStation: boolean;
	canComm: boolean;
	antennas: readonly { antenna: LinkAntenna; toTarget: D3 }[];
}

/** A body as RealAntennas' `Precompute.SetupOccluders` holds it. */
export interface OccluderFacts {
	position: D3;
	radius: number;
	temp: number;
	isStar: boolean;
}

/** One direction of a link, as RealAntennas settles it. */
export interface Direction {
	tx: LinkAntenna | null;
	rx: LinkAntenna | null;
	/** Bits per second, 0 when the direction does not close. */
	dataRate: number;
	maxDataRate: number;
	rateSteps: number;
	maxSteps: number;
	modulationBits: number;
	symbolRate: number;
	/** The power arriving at the receiver, in dBm. */
	rxPower: number;
}

/** A link between two ends at one instant: whether RealAntennas makes it, and each direction. */
export interface LinkOutcome {
	connected: boolean;
	/** True where a body is in the way, which is why the pair is not linked. Absent where something else is. */
	occluded?: boolean;
	forward: Direction;
	reverse: Direction;
}

const NO_DIRECTION: Direction = {
	tx: null,
	rx: null,
	dataRate: 0,
	maxDataRate: 0,
	rateSteps: 0,
	maxSteps: 0,
	modulationBits: 0,
	symbolRate: 0,
	rxPower: 0,
};

const CMB = f(2.725);

const sub = (a: D3, b: D3): D3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: D3, b: D3): D3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: D3, k: number): D3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: D3, b: D3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: D3): number => Math.sqrt(dot(a, a));
const asFloat3 = (a: D3): D3 => [f(a[0]), f(a[1]), f(a[2])];
const distanceSq = (a: D3, b: D3): number => {
	const d = sub(b, a);
	return dot(d, d);
};
/* cross as (x * y.yzx - x.yzx * y).yzx. */
const cross = (x: D3, y: D3): D3 => {
	const t: D3 = [
		x[0] * y[1] - x[1] * y[0],
		x[1] * y[2] - x[2] * y[1],
		x[2] * y[0] - x[0] * y[2],
	];
	return [t[1], t[2], t[0]];
};

/* Unity.Mathematics' managed definitions, and RATools'. */

const log2 = (x: number): number => f(Math.log(x) / Math.log(2));
const log10 = (x: number): number => f(Math.log10(x));
const pow = (x: number, y: number): number => f(x ** y);
const floor = (x: number): number => f(Math.floor(x));
const sqrt = (x: number): number => f(Math.sqrt(x));
const sin = (x: number): number => f(Math.sin(x));
const cos = (x: number): number => f(Math.cos(x));
const acos = (x: number): number => f(Math.acos(x));
const atan2 = (y: number, x: number): number => f(Math.atan2(y, x));
const radiansF = (x: number): number => f(x * f(f(Math.PI) / f(180)));
const radiansD = (x: number): number => x * (Math.PI / 180);
const degreesF = (x: number): number => f(x * f(57.29578));
const maxF = (x: number, y: number): number =>
	!Number.isNaN(y) && !(x > y) ? y : x;
const minF = (x: number, y: number): number =>
	!Number.isNaN(y) && !(x < y) ? y : x;
const clampF = (x: number, a: number, b: number): number => maxF(a, minF(b, x));
const remap = (
	a: number,
	b: number,
	c: number,
	d: number,
	x: number,
): number => {
	const s = f(f(x - a) / f(b - a));
	return f(c + f(s * f(d - c)));
};
/* UnityEngine.Mathf.Lerp clamps its parameter. */
const mathfLerp = (a: number, b: number, t: number): number =>
	f(a + f(f(b - a) * f(Math.max(0, Math.min(1, t)))));

export const linearScale = (x: number): number => pow(10, f(x / 10));
export const logScale = (x: number): number => f(10 * log10(x));

/** `Physics.PathLoss(float, float)`. */
export function pathLoss(distance: number, frequency: number): number {
	const n = maxF(f(distance * frequency), f(0.1));
	return f(f(20 * log10(n)) + f(-147.55243));
}

/** `Physics.PointingLoss(double, double)`. */
export function pointingLoss(angle: number, beamwidth: number): number {
	const n = f(angle / beamwidth);
	if (n > 1) return 200;
	const steps: readonly [number, number, number, number][] = [
		[0, 0.14, 0, 0.25],
		[0.14, 0.2, 0.25, 0.5],
		[0.2, 0.29, 0.5, 1],
		[0.29, 0.41, 1, 2],
		[0.41, 0.5, 2, 3],
		[0.5, 0.57, 3, 4],
		[0.57, 0.61, 4, 4.5],
		[0.61, 0.64, 4.5, 5],
		[0.64, 0.7, 5, 6],
		[0.7, 0.76, 6, 7],
		[0.76, 0.81, 7, 8],
		[0.81, 0.86, 8, 9],
	];
	for (const [a, b, c, d] of steps) {
		if (n < f(b)) return remap(f(a), f(b), f(c), f(d), n);
	}
	return remap(f(0.86), 1, 9, 10, n);
}

/** `Physics.StarRadioTemp`. */
export const starRadioTemp = (surfaceTemp: number, frequency: number): number =>
	f(surfaceTemp * pow(f(f(2.998e11) / frequency), f(0.24517)));

/** `Physics.AtmosphereZenithAttenuation`, with `Mathf.Lerp`. */
export function atmosphereZenithAttenuation(
	cd: number,
	frequency: number,
): number {
	if (frequency < 3_000_000_000) return f(0.035);
	if (frequency < 10_000_000_000) return mathfLerp(f(0.4), f(0.6), cd);
	return frequency < 27_000_000_000
		? mathfLerp(f(0.121), f(0.384), cd)
		: mathfLerp(f(0.084), f(0.373), cd);
}

/** `Physics.AtmosphereAttenuation`. */
export function atmosphereAttenuation(
	cd: number,
	elevationAngle: number,
	frequency: number,
): number {
	const n = f(1 / sin(radiansF(Math.abs(elevationAngle))));
	return f(atmosphereZenithAttenuation(cd, frequency) * n);
}

/** `Physics.AtmosphereNoiseTemperature`. */
export function atmosphereNoiseTemperature(
	elevationAngle: number,
	frequency: number,
): number {
	const loss = linearScale(
		atmosphereAttenuation(f(0.5), elevationAngle, frequency),
	);
	return f(f(255 + f(25 * f(0.5))) * f(1 - f(1 / loss)));
}

/** `Physics.Beamwidth(float)`. */
export const beamwidth = (gain: number): number =>
	sqrt(f(f(52525) / linearScale(gain)));

export const circleCircleIntersectionOffsetD = (
	bigR: number,
	r: number,
	d: number,
): number => (d * d - r * r + bigR * bigR) / (2 * d);

export const circleCircleIntersectionOffsetF = (
	bigR: number,
	r: number,
	d: number,
): number => f(f(f(f(d * d) - f(r * r)) + f(bigR * bigR)) / f(2 * d));

export function circleCircleIntersectionArea(
	bigR: number,
	r: number,
	d: number,
): number {
	const n = f(
		f(
			f(
				f(r * r) *
					acos(f(f(f(f(d * d) + f(r * r)) - f(bigR * bigR)) / f(f(2 * d) * r))),
			),
		) +
			f(
				f(bigR * bigR) *
					acos(
						f(f(f(f(d * d) + f(bigR * bigR)) - f(r * r)) / f(f(2 * d) * bigR)),
					),
			),
	);
	const a = f(f(f(0 - d) + r) + bigR);
	const b = f(f(d + r) - bigR);
	const c = f(f(d - r) + bigR);
	const e = f(f(d + r) + bigR);
	return f(n - f(sqrt(f(f(f(a * b) * c) * e)) / 2));
}

/** `MathUtils.Angle2(double3, double3)`, in degrees. */
export function angle2(a: D3, b: D3): number {
	const u = scale(a, length(b));
	const v = scale(b, length(a));
	return 2 * Math.atan2(length(sub(u, v)), length(add(u, v))) * (180 / Math.PI);
}

/** `MathUtils.ElevationAngle`. */
export function elevationAngle(
	position: D3,
	surfaceNormal: D3,
	origin: D3,
): number {
	const angle = f(angle2(surfaceNormal, sub(origin, position)));
	return maxF(0, f(90 - angle));
}

/** `MathUtils.AngularRadius(double, double)`, in degrees. */
export function angularRadiusD(radius: number, distance: number): number {
	const far: D3 = [0 + distance * 1, 0 + distance * 0, 0 + distance * 0];
	const x = circleCircleIntersectionOffsetD(radius, distance / 2, distance / 2);
	const y = Math.sqrt(Math.max(0, radius * radius - x * x));
	return angle2(sub([0, 0, 0], far), sub([x, y, 0], far));
}

/** `MathUtils.AngularRadius(float, float)`, in degrees. */
export function angularRadiusF(radius: number, distance: number): number {
	const farX = f(0 + f(distance * 1));
	const x = circleCircleIntersectionOffsetF(
		radius,
		f(distance / 2),
		f(distance / 2),
	);
	const y = sqrt(Math.max(0, f(f(radius * radius) - f(x * x))));
	const a: D3 = [f(0 - farX), 0, 0];
	const b: D3 = [f(x - farX), f(y - 0), 0];
	return f(angle2(a, b));
}

/** `Physics.BodyNoiseTempOmni`. */
export function bodyNoiseTempOmni(
	antPos: D3,
	bodyPos: D3,
	bodyRadius: number,
	bodyTemp: number,
): number {
	const n = f(
		radiansD(angularRadiusD(bodyRadius, length(sub(bodyPos, antPos)))),
	);
	const share = n > f(PI_F / 4) ? f(f(1 - cos(n)) / 2) : f(f(n * n) / 4);
	return f(bodyTemp * share);
}

/** `Physics.BodyNoiseTemp(double3, float, double3, double3, float, float, float)`. */
export function bodyNoiseTemp(
	antPos: D3,
	gain: number,
	dir: D3,
	bodyPos: D3,
	bodyRadius: number,
	bodyTemp: number,
	beamwidthIn: number,
): number {
	if (gain < 5) return bodyNoiseTempOmni(antPos, bodyPos, bodyRadius, bodyTemp);
	if (bodyTemp < f(1.4e-45)) return 0;
	const toBody = sub(bodyPos, antPos);
	const angle = f(angle2(toBody, dir));
	const distance = f(length(toBody));
	const width = beamwidthIn < 0 ? beamwidth(gain) : beamwidthIn;
	const bodyAngle =
		distance > f(10 * bodyRadius)
			? atan2(bodyRadius, distance)
			: radiansF(angularRadiusF(bodyRadius, distance));
	const bodyDegrees = degreesF(bodyAngle);
	if (width < f(angle - bodyDegrees)) return 0;
	const d = radiansF(angle);
	const beam = radiansF(width);
	let area: number;
	let x: number;
	if (width < f(bodyDegrees - angle)) {
		area = f(f(PI_F * beam) * beam);
		x = 0;
	} else if (width > f(bodyDegrees + angle)) {
		area = f(f(PI_F * bodyAngle) * bodyAngle);
		x = f(0 - pointingLoss(angle, width));
	} else {
		area = circleCircleIntersectionArea(beam, bodyAngle, d);
		x = f(
			0 -
				pointingLoss(
					f(
						degreesF(
							f(circleCircleIntersectionOffsetF(beam, bodyAngle, d) + beam),
						) / 2,
					),
					width,
				),
		);
	}
	const beamArea = f(f(PI_F * beam) * beam);
	return f(f(bodyTemp * f(area / beamArea)) * linearScale(x));
}

/** `Precompute.NoiseFromOccluders`. */
export function noiseFromOccluders(
	position: D3,
	gain: number,
	dir: D3,
	freq: number,
	width: number,
	occluders: readonly OccluderFacts[],
): number {
	let total = 0;
	for (const o of occluders) {
		const bodyTemp = o.isStar ? starRadioTemp(o.temp, freq) : o.temp;
		total = f(
			total +
				bodyNoiseTemp(
					position,
					gain,
					dir,
					o.position,
					o.radius,
					bodyTemp,
					width,
				),
		);
	}
	return total;
}

/** `FilterCommNodesByOcclusion.Occluded`. */
export function occluded(
	a: D3,
	b: D3,
	occluders: readonly OccluderFacts[],
): boolean {
	if (distanceSq(a, b) < 1) return false;
	const ab = sub(b, a);
	let blocked = false;
	for (let i = 0; !blocked && i < occluders.length; i++) {
		const p = occluders[i].position;
		const pa = sub(p, a);
		const pb = sub(p, b);
		let d: number;
		if (dot(pa, ab) < 0) d = length(pa);
		else
			d = !(dot(pb, ab) > 0) ? length(cross(ab, pa)) / length(ab) : length(pb);
		blocked = blocked || d <= occluders[i].radius;
	}
	return blocked;
}

/** One transmitter to one receiver, through every job in turn. */
export function direction(
	txEnd: LinkEnd,
	tx: LinkAntenna,
	txToTarget: D3,
	rxEnd: LinkEnd,
	rx: LinkAntenna,
	rxToTarget: D3,
	occluders: readonly OccluderFacts[],
): Direction {
	const txPos = txEnd.position;
	const rxPos = rxEnd.position;

	/* UpdateAllAntennas stores ToTarget as a float3; ExtractDataJob points a tracking dish at the other end. */
	const txDir = tx.isTracking
		? asFloat3(sub(rxPos, txPos))
		: asFloat3(txToTarget);
	const rxDir = rx.isTracking
		? asFloat3(sub(txPos, rxPos))
		: asFloat3(rxToTarget);

	/* PreCalcAntennaNoise and CalcAntennaBodyNoise. */
	const rxBodyNoise = rx.isTracking
		? noiseFromOccluders(
				rxPos,
				rx.gain,
				rxDir,
				rx.frequency,
				rx.beamwidth,
				occluders,
			)
		: noiseFromOccluders(
				rxPos,
				rx.gain,
				asFloat3(rxToTarget),
				rx.frequency,
				rx.beamwidth,
				occluders,
			);

	/* MatchedEncoderJob: the transmitter's encoder unless the receiver's has a lower tech level. */
	const txKeeps = tx.encoderTechLevel <= rx.encoderTechLevel;
	const codingRate = txKeeps ? tx.codingRate : rx.codingRate;
	const requiredEbN0 = txKeeps ? tx.requiredEbN0 : rx.requiredEbN0;

	/* RateBoundariesJob. */
	let maxSymbol = minF(tx.maxSymbolRate, rx.maxSymbolRate);
	let minSymbol = maxF(tx.minSymbolRate, rx.minSymbolRate);
	const maxBits =
		tx.modulationBits >= rx.modulationBits
			? rx.modulationBits
			: tx.modulationBits;
	if (minSymbol > maxSymbol) {
		minSymbol = 0;
		maxSymbol = 0;
	}

	const maxDataRate = f(f(maxSymbol * codingRate) * f(1 << (maxBits - 1)));
	const minDataRate = f(minSymbol * codingRate);
	const maxSteps =
		minDataRate > 0 ? Math.trunc(floor(log2(f(maxDataRate / minDataRate)))) : 0;

	/* PathLossJob, PointingLossJob, RxPowerJob. */
	const distance = f(length(sub(rxPos, txPos)));
	const loss = pathLoss(distance, tx.frequency);
	const txAngle = angle2(sub(rxPos, txPos), txDir);
	const rxAngle = angle2(sub(txPos, rxPos), rxDir);
	const pointing = f(
		pointingLoss(txAngle, tx.beamwidth) + pointingLoss(rxAngle, rx.beamwidth),
	);
	const rxPower = f(
		f(f(f(f(tx.gain + tx.txPower) + rx.gain) - pointing) - loss),
	);

	/* CalcAntennaAtmoNoise, LateCalcAntennaNoise, MinEbJob, MaxTheoreticalBitRateJob. */
	const elevation = elevationAngle(rxPos, rxEnd.surfaceNormal, txPos);
	const atmoNoise = rxEnd.isGroundStation
		? atmosphereNoiseTemperature(elevation, rx.frequency)
		: 0;
	const noiseTemp = f(f(f(rxBodyNoise + rx.microwaveTemp) + atmoNoise) + CMB);
	const n0 = f(f(-198.59917) + f(10 * log10(noiseTemp)));
	const minEb = f(requiredEbN0 + n0);
	const maxBitRate = linearScale(f(rxPower - minEb));

	/* SelectBitRateJob. */
	let symbolRate = 0;
	let bits = 0;
	if (!(maxBitRate < minSymbol)) {
		if (maxBitRate <= maxSymbol) {
			const down = floor(log2(f(maxBitRate / maxSymbol)));
			symbolRate = f(maxSymbol * pow(2, down));
			bits = 1;
		} else {
			let spare = f(f(rxPower - minEb) - logScale(maxSymbol));
			spare = clampF(spare, 0, 100);
			const upTo = 1 + Math.trunc(floor(f(spare / 3)));
			bits = maxBits >= upTo ? upTo : maxBits;
			symbolRate = maxSymbol;
		}
	}

	const dataRate = f(f(symbolRate * codingRate) * f(1 << (bits - 1)));

	/* CountRateSteps. */
	const rateSteps =
		dataRate > 0 ? Math.trunc(floor(log2(f(maxDataRate / dataRate)))) : 0;
	return {
		tx,
		rx,
		dataRate,
		maxDataRate,
		rateSteps,
		maxSteps,
		modulationBits: bits,
		symbolRate,
		rxPower,
	};
}

/** `GetBestLinkJob`: of every compatible pairing from `from` to `to`, the first with the highest rate. */
function best(
	from: LinkEnd,
	to: LinkEnd,
	occluders: readonly OccluderFacts[],
	pairs?: PairGate,
): Direction {
	let chosen = NO_DIRECTION;
	let bestRate = -1;
	let any = false;
	for (const { antenna: tx, toTarget: txTarget } of from.antennas) {
		for (const { antenna: rx, toTarget: rxTarget } of to.antennas) {
			if (tx.band !== rx.band || (pairs && !pairs(tx, rx))) continue;
			const d = direction(from, tx, txTarget, to, rx, rxTarget, occluders);
			if (d.dataRate > bestRate) {
				bestRate = d.dataRate;
				chosen = d;
				any = true;
			}
		}
	}
	return any ? chosen : NO_DIRECTION;
}

/** Whether a transmitter and receiver may be paired at all, over and above sharing a band. */
export type PairGate = (tx: LinkAntenna, rx: LinkAntenna) => boolean;

/** The link between two ends, given every body and, optionally, which antenna pairings are allowed. */
export function link(
	a: LinkEnd,
	b: LinkEnd,
	occluders: readonly OccluderFacts[],
	pairs?: PairGate,
): LinkOutcome {
	const paired = !(a.isGroundStation && b.isGroundStation) && a.canComm && b.canComm;
	const blocked = paired && occluded(a.position, b.position, occluders);
	if (!paired || blocked)
		return {
			connected: false,
			...(blocked ? { occluded: true } : {}),
			forward: NO_DIRECTION,
			reverse: NO_DIRECTION,
		};
	const forward = best(a, b, occluders, pairs);
	const reverse = best(b, a, occluders, pairs);
	const connected =
		forward.tx !== null &&
		reverse.tx !== null &&
		forward.dataRate > 0 &&
		reverse.dataRate > 0;
	return { connected, forward, reverse };
}

/**
 * A direction's rate-ladder metric, `1 - steps / (maxSteps + 1)`: the number
 * RealAntennas' `Precompute.Complete` hands `MakeLink` for the direction.
 */
export function directionMetric(d: Direction): number {
	return 1 - f(d.rateSteps / (d.maxSteps + 1));
}

/**
 * A link's strength as the game stores it: the lesser of the two directions'
 * metrics, 0 where the pair does not link. It is not a product of per-link
 * strengths, and nothing here says RealAntennas routes by it.
 */
export function linkStrength(outcome: LinkOutcome): number {
	return outcome.connected
		? Math.min(
				directionMetric(outcome.forward),
				directionMetric(outcome.reverse),
			)
		: 0;
}
