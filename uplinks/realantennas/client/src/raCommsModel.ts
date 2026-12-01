import {
	azimuthElevation,
	orbitRelative,
} from "./raUnity.js";
import {
	beamwidth as defaultBeamwidth,
	type D3,
	type LinkAntenna,
	type LinkEnd,
	type LinkOutcome,
	link,
	type OccluderFacts,
	type PairGate,
} from "./raPrecompute.js";
import { type RaLinkAnswer, raLinkAnswer } from "./raLinkState.js";

/*
 * The comms model the prediction worker loads for RealAntennas: the plugin's own
 * link computation (raPrecompute) fed the way the plugin feeds it (RaLiveLinkSolve,
 * RaLinkInputs and RaAim in the C# half), over the figures a capture hands it. Each
 * function here follows its C# twin line for line and is held to it by
 * golden-fixtures/port-vectors.json, as bits.
 *
 * The types below repeat the shapes of the sitrep-sdk's comms model contract
 * (CommsEnd, CommsFrames, CommsLinkState) rather than importing them, so the module
 * stays a self-contained file the worker loads.
 */

const f = Math.fround;

/** One end of a link at one instant, as the run gives it. */
export interface RaEnd {
	id: string;
	position: D3;
	velocity?: D3;
	bodyIndex?: number;
	isGroundStation: boolean;
}

/** Where the bodies are and how they turn, as the run gives them. */
export interface RaFrames {
	bodyPosition(bodyIndex: number, ut: number): D3;
	bodyOrientation(
		bodyIndex: number,
		ut: number,
	): readonly [number, number, number, number] | undefined;
	bodyRadius(bodyIndex: number): number | undefined;
	/** Where a craft or station is at a time, where the run can place it; absent where the run places only the two ends. */
	nodePosition?(id: string, ut: number): D3 | undefined;
}

/** What a captured antenna is aimed at, in the words the capture writes. */
export type RaAimKind =
	| "Untargeted"
	| "Vessel"
	| "BodyCentre"
	| "SurfacePoint"
	| "AzimuthElevation"
	| "OrbitRelative"
	| "Unplaced";

/** An antenna as the capture holds it; the keys are those `RaPlannedAntennaData` writes. */
export interface RaPlannedAntennaFigures {
	id: string;
	steerable: boolean;
	beamwidthRadians?: number | null;
	beamwidthDegrees?: number | null;
	band?: string | null;
	txPowerDbm?: number | null;
	gainDbi?: number | null;
	frequencyHz?: number | null;
	symbolRateHz?: number | null;
	noiseTemperatureKelvin?: number | null;
	requiredEbN0Db?: number | null;
	minSymbolRateHz?: number | null;
	modulationBits?: number | null;
	techLevel?: number | null;
	encoderTechLevel?: number | null;
	codingRate?: number | null;
	encoderRequiredEbN0Db?: number | null;
	aim?: string | null;
	aimNodeId?: string | null;
	aimBodyIndex?: number | null;
	groundBodyIndex?: number | null;
	aimLatitude?: number | null;
	aimLongitude?: number | null;
	aimAltitude?: number | null;
	aimAzimuth?: number | null;
	aimElevation?: number | null;
	aimForward?: number | null;
}

/** What RealAntennas reads of a body to give it a temperature. */
export interface RaBodyThermalFigures {
	isSun: boolean;
	hasAtmosphere: boolean;
	atmosphereTemperature: number;
	albedo: number;
	coreTemperatureOffset: number;
	solarLuminosity: number;
	stefanBoltzmann: number;
}

/** A body as the capture holds it for noise and occlusion. */
export interface RaOccluderData {
	bodyIndex: number;
	radiusMeters: number;
	temperatureKelvin: number;
	isStar: boolean;
	temperatureInQuestion: boolean;
	thermal?: RaBodyThermalFigures | null;
}

/** One end's antennas and where it stands, by the id the run names it with. */
export interface RaNodeData {
	antennas: readonly RaPlannedAntennaFigures[];
	/** The body a station stands on or a craft orbits, by index, where the end itself does not say. */
	bodyIndex?: number | null;
}

/** The model's input: every node's antennas, every body, and the game's relay minimum. */
export interface RaCommsModelData {
	/** The antenna tech level a craft must have to carry others' traffic, from `RaReflection.MinRelayTechLevel`. Absent or 0 where the game has none. */
	minRelayTechLevel?: number | null;
	nodes: Readonly<Record<string, RaNodeData>>;
	occluders: readonly RaOccluderData[];
}

const sub = (a: D3, b: D3): D3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: D3, b: D3): D3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: D3, k: number): D3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: D3, b: D3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: D3): D3 => scale(a, 1.0 / Math.sqrt(dot(a, a)));
/* The plan's frame is KSP's world with Y and Z swapped; the swap is its own inverse. */
const ksp = (v: D3): D3 => [v[0], v[2], v[1]];

/** `RaBodyTemperature.BaseTemperature`: a body's temperature at its distance from the Sun, as a float. */
export function bodyBaseTemperature(
	body: RaBodyThermalFigures,
	squaredDistanceToSun: number,
): number {
	if (body.hasAtmosphere) return f(body.atmosphereTemperature);
	let equilibrium: number;
	if (body.isSun) equilibrium = 5000000;
	else {
		const flux = f(
			((body.solarLuminosity / (12.566370964050293 * squaredDistanceToSun)) *
				(1.0 - body.albedo)) /
				(4.0 * body.stefanBoltzmann),
		);
		equilibrium = f(Math.pow(flux, f(0.25)));
	}
	return f(equilibrium + f(body.coreTemperatureOffset));
}

/** `q v q*` for a unit quaternion `[x, y, z, w]`, as `RaPlanFrames.Turn` works it. */
function turn(q: readonly [number, number, number, number], v: D3): D3 {
	const [qx, qy, qz, qw] = q;
	const tx = 2.0 * (qy * v[2] - qz * v[1]);
	const ty = 2.0 * (qz * v[0] - qx * v[2]);
	const tz = 2.0 * (qx * v[1] - qy * v[0]);
	return [
		v[0] + qw * tx + (qy * tz - qz * ty),
		v[1] + qw * ty + (qz * tx - qx * tz),
		v[2] + qw * tz + (qx * ty - qy * tx),
	];
}

/**
 * The plan's answers `RaAim` needs, from the two ends and the run's frames. A node
 * other than the two ends is placed only where the run's frames place it, so an
 * aim at one the run cannot place is not known.
 */
export class RaPlanFrames {
	constructor(
		private readonly ends: readonly RaEnd[],
		private readonly frames: RaFrames,
	) {}

	nodeAt(nodeId: string, ut: number): D3 | null {
		const end = this.ends.find((e) => e.id === nodeId);
		if (end !== undefined) return end.position;
		return this.frames.nodePosition?.(nodeId, ut) ?? null;
	}

	bodyAt(bodyIndex: number, ut: number): D3 {
		return this.frames.bodyPosition(bodyIndex, ut);
	}

	nodeVelocityAt(nodeId: string): D3 | null {
		return this.ends.find((e) => e.id === nodeId)?.velocity ?? null;
	}

	surfacePointAt(
		bodyIndex: number,
		latitude: number,
		longitude: number,
		altitude: number,
		ut: number,
	): D3 | null {
		const orientation = this.frames.bodyOrientation(bodyIndex, ut);
		const radius = this.frames.bodyRadius(bodyIndex);
		if (orientation === undefined || radius === undefined) return null;
		const lat = latitude * (Math.PI / 180.0);
		const lon = longitude * (Math.PI / 180.0);
		const fixedOnBody = scale(
			[
				Math.cos(lat) * Math.cos(lon),
				Math.cos(lat) * Math.sin(lon),
				Math.sin(lat),
			],
			radius + altitude,
		);
		return add(this.bodyAt(bodyIndex, ut), turn(orientation, fixedOnBody));
	}

	northPoleAt(bodyIndex: number, ut: number): D3 | null {
		const orientation = this.frames.bodyOrientation(bodyIndex, ut);
		return orientation === undefined ? null : turn(orientation, [0, 0, 1]);
	}
}

/** `RaAim.ToTarget`: the direction an antenna points, zero for one that does not, or null where the plan cannot place it. */
export function toTarget(
	antenna: RaPlannedAntennaFigures,
	selfNodeId: string | null,
	selfBodyIndex: number | null,
	self: D3,
	ut: number,
	frames: RaPlanFrames,
): D3 | null {
	const aim = antenna.aim ?? "Untargeted";
	if (!antenna.steerable || aim === "Untargeted") return [0, 0, 0];
	switch (aim) {
		case "Vessel": {
			if (antenna.aimNodeId == null) return null;
			const node = frames.nodeAt(antenna.aimNodeId, ut);
			return node === null ? null : sub(node, self);
		}
		case "BodyCentre":
			return antenna.aimBodyIndex == null
				? null
				: sub(frames.bodyAt(antenna.aimBodyIndex, ut), self);
		case "SurfacePoint": {
			if (
				antenna.aimBodyIndex == null ||
				antenna.aimLatitude == null ||
				antenna.aimLongitude == null ||
				antenna.aimAltitude == null
			)
				return null;
			const point = frames.surfacePointAt(
				antenna.aimBodyIndex,
				antenna.aimLatitude,
				antenna.aimLongitude,
				antenna.aimAltitude,
				ut,
			);
			return point === null ? null : sub(point, self);
		}
		case "AzimuthElevation": {
			const north =
				selfBodyIndex === null ? null : frames.northPoleAt(selfBodyIndex, ut);
			if (
				selfBodyIndex === null ||
				antenna.aimAzimuth == null ||
				antenna.aimElevation == null ||
				north === null
			)
				return null;
			const aimed = azimuthElevation(
				ksp(unit(north)),
				ksp(unit(sub(self, frames.bodyAt(selfBodyIndex, ut)))),
				f(antenna.aimAzimuth),
				f(antenna.aimElevation),
			);
			return scale(ksp(aimed), 1000000.0);
		}
		case "OrbitRelative": {
			const velocity =
				selfNodeId === null ? null : frames.nodeVelocityAt(selfNodeId);
			if (
				selfNodeId === null ||
				selfBodyIndex === null ||
				antenna.aimForward == null ||
				antenna.aimElevation == null ||
				velocity === null
			)
				return null;
			const aimed = orbitRelative(
				ksp(unit(velocity)),
				ksp(unit(sub(self, frames.bodyAt(selfBodyIndex, ut)))),
				f(antenna.aimForward),
				f(antenna.aimElevation),
			);
			return scale(ksp(aimed), 1000000.0);
		}
		default:
			return null;
	}
}

/** `RaLinkInputs.Antenna`: the antenna as the link computation reads it, or null where a figure it needs was not read. */
export function linkAntenna(a: RaPlannedAntennaFigures): LinkAntenna | null {
	const ebN0 = a.encoderRequiredEbN0Db ?? a.requiredEbN0Db;
	if (
		a.band == null ||
		a.txPowerDbm == null ||
		a.gainDbi == null ||
		a.frequencyHz == null ||
		a.symbolRateHz == null ||
		a.minSymbolRateHz == null ||
		a.modulationBits == null ||
		a.codingRate == null ||
		ebN0 == null ||
		a.noiseTemperatureKelvin == null ||
		a.encoderTechLevel == null
	)
		return null;
	const gain = f(a.gainDbi);
	const degrees =
		a.beamwidthDegrees ??
		(a.beamwidthRadians == null
			? null
			: a.beamwidthRadians * (180.0 / Math.PI));
	return {
		id: a.id,
		band: a.band,
		txPower: f(a.txPowerDbm),
		frequency: f(a.frequencyHz),
		gain,
		beamwidth: degrees === null ? defaultBeamwidth(gain) : f(degrees),
		isTracking: a.steerable && (a.aim ?? "Untargeted") === "Untargeted",
		microwaveTemp: f(a.noiseTemperatureKelvin),
		techLevel: a.techLevel ?? null,
		encoderTechLevel: a.encoderTechLevel,
		codingRate: f(a.codingRate),
		requiredEbN0: f(ebN0),
		maxSymbolRate: f(a.symbolRateHz),
		minSymbolRate: f(a.minSymbolRateHz),
		modulationBits: Math.trunc(a.modulationBits),
	};
}

/** `RaLinkInputs.End`: one end of the link, or null where something it needs is not known. */
export function linkEnd(
	antennas: readonly RaPlannedAntennaFigures[],
	end: RaEnd,
	nodeBodyIndex: number | null,
	ut: number,
	frames: RaPlanFrames,
): LinkEnd | null {
	let groundBody: number | null = null;
	for (const a of antennas)
		if (a.groundBodyIndex != null) groundBody = a.groundBodyIndex;
	/*
	 * A station stands on its own body: the run's `bodyIndex` for an end is the body
	 * the craft launches from, which says nothing of where a station is.
	 */
	const bodyIndex = end.isGroundStation
		? (groundBody ?? nodeBodyIndex)
		: (end.bodyIndex ?? nodeBodyIndex);

	let surfaceNormal: D3 = [0, 0, 0];
	if (end.isGroundStation) {
		if (bodyIndex === null) return null;
		const up = sub(end.position, frames.bodyAt(bodyIndex, ut));
		const length = Math.sqrt(dot(up, up));
		if (!(length > 0.0)) return null;
		surfaceNormal = scale(up, 1.0 / length);
	}

	const placed: { antenna: LinkAntenna; toTarget: D3 }[] = [];
	for (const a of antennas) {
		const figures = linkAntenna(a);
		if (figures === null) return null;
		if (a.aim === "Unplaced") return null;
		const aimed = toTarget(
			a,
			end.id,
			bodyIndex ?? groundBody,
			end.position,
			ut,
			frames,
		);
		if (aimed === null) return null;
		placed.push({ antenna: figures, toTarget: aimed });
	}
	return {
		position: end.position,
		surfaceNormal,
		isGroundStation: end.isGroundStation,
		canComm: true,
		antennas: placed,
	};
}

/** `RaLinkInputs.Occluders`: every body as RealAntennas holds it for noise, or null where a body's temperature is in question. */
export function occluderFacts(
	occluders: readonly RaOccluderData[],
	frames: RaPlanFrames,
	ut: number,
): OccluderFacts[] | null {
	let sun: D3 | null = null;
	for (const o of occluders)
		if (o.isStar) {
			sun = frames.bodyAt(o.bodyIndex, ut);
			break;
		}
	const facts: OccluderFacts[] = [];
	for (const o of occluders) {
		if (o.temperatureInQuestion) return null;
		const position = frames.bodyAt(o.bodyIndex, ut);
		let temperature = f(o.temperatureKelvin);
		if (o.thermal != null) {
			/* An airless body's temperature follows its distance to the Sun; one with air, and the Sun, do not. */
			if (!o.thermal.hasAtmosphere && sun === null) return null;
			const apart: D3 = sun === null ? [0, 0, 0] : sub(position, sun);
			temperature = bodyBaseTemperature(o.thermal, dot(apart, apart));
		}
		facts.push({
			position,
			radius: f(o.radiusMeters),
			temp: temperature,
			isStar: o.isStar,
		});
	}
	return facts;
}

/**
 * `RaLiveLinkSolve.Run`: a pair's link under RealAntennas at one instant, or null
 * where a figure, an aim or a body's temperature is not known. Between two craft
 * RealAntennas admits a pairing only when either antenna clears the relay minimum.
 */
export function solveLink(
	data: RaCommsModelData,
	from: RaEnd,
	to: RaEnd,
	ut: number,
	frames: RaFrames,
): LinkOutcome | null {
	const fromNode = data.nodes[from.id];
	const toNode = data.nodes[to.id];
	if (fromNode === undefined || toNode === undefined) return null;
	const plan = new RaPlanFrames([from, to], frames);
	const a = linkEnd(fromNode.antennas, from, fromNode.bodyIndex ?? null, ut, plan);
	const b = linkEnd(toNode.antennas, to, toNode.bodyIndex ?? null, ut, plan);
	if (a === null || b === null) return null;
	const facts = occluderFacts(data.occluders, plan, ut);
	if (facts === null) return null;
	const minimum = data.minRelayTechLevel ?? 0;
	const gated = minimum > 0 && !from.isGroundStation && !to.isGroundStation;
	const pairs: PairGate | undefined = gated
		? (tx, rx) =>
				tx.techLevel == null ||
				rx.techLevel == null ||
				Math.max(tx.techLevel, rx.techLevel) >= minimum
		: undefined;
	return link(a, b, facts, pairs);
}

/** The comms model the prediction worker loads. Its `configure` takes {@link RaCommsModelData}. */
export const raCommsModel = {
	id: "realantennas",
	configure(data: unknown) {
		const input = data as RaCommsModelData;
		return {
			/* Null where the capture states no minimum, which gates nothing; the game's own figure otherwise. */
			minRelayTechLevel: input.minRelayTechLevel ?? null,
			/* A craft with no antenna passes nothing on, so it is not one a route can go through. */
			relayIds: Object.entries(input.nodes).flatMap(([id, node]) =>
				id.startsWith("vessel:") && node.antennas.length > 0 ? [id] : [],
			),
			linkAt(
				from: RaEnd,
				to: RaEnd,
				ut: number,
				frames: RaFrames,
			): RaLinkAnswer {
				return raLinkAnswer(solveLink(input, from, to, ut, frames));
			},
		};
	},
};
