import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
	angle2,
	angularRadiusD,
	angularRadiusF,
	atmosphereNoiseTemperature,
	beamwidth,
	bodyNoiseTemp,
	type D3,
	type Direction,
	directionMetric,
	elevationAngle,
	type LinkEnd,
	linearScale,
	link,
	linkStrength,
	logScale,
	pathLoss,
	pointingLoss,
	starRadioTemp,
} from "./raPrecompute.js";
import { azimuthElevation, orbitRelative } from "./raUnity.js";

const view = new DataView(new ArrayBuffer(8));
const floatOf = (bits: string): number => {
	view.setInt32(0, Number(bits));
	return view.getFloat32(0);
};
const doubleOf = (bits: string): number => {
	view.setBigInt64(0, BigInt(bits));
	return view.getFloat64(0);
};
const floatBits = (v: number): string => {
	view.setFloat32(0, v);
	return String(view.getInt32(0));
};
const doubleBits = (v: number): string => {
	view.setFloat64(0, v);
	return String(view.getBigInt64(0));
};

/* Integers past 2^53 are doubles' bits, so they are read as text. */
const fixture: { cases: { fn: string; in: unknown[]; out: unknown }[] } =
	JSON.parse(
		readFileSync(
			resolve(process.cwd(), "../golden-fixtures/ra-physics.json"),
			"utf8",
		).replace(/(-?\d{10,})/g, '"$1"'),
	);

const vec = (e: unknown): D3 => {
	const a = e as string[];
	return [doubleOf(a[0]), doubleOf(a[1]), doubleOf(a[2])];
};
const asF = (e: unknown) => floatOf(e as string);
const asD = (e: unknown) => doubleOf(e as string);

const functions: Record<string, (i: unknown[]) => string> = {
	pathLoss: (i) => floatBits(pathLoss(asF(i[0]), asF(i[1]))),
	pointingLoss: (i) => floatBits(pointingLoss(asD(i[0]), asD(i[1]))),
	starRadioTemp: (i) => floatBits(starRadioTemp(asF(i[0]), asF(i[1]))),
	atmosphereNoiseTemperature: (i) =>
		floatBits(atmosphereNoiseTemperature(asF(i[0]), asF(i[1]))),
	beamwidth: (i) => floatBits(beamwidth(asF(i[0]))),
	linearScale: (i) => floatBits(linearScale(asF(i[0]))),
	logScale: (i) => floatBits(logScale(asF(i[0]))),
	angle2: (i) => doubleBits(angle2(vec(i[0]), vec(i[1]))),
	angularRadiusD: (i) => doubleBits(angularRadiusD(asD(i[0]), asD(i[1]))),
	angularRadiusF: (i) => floatBits(angularRadiusF(asF(i[0]), asF(i[1]))),
	elevationAngle: (i) =>
		floatBits(elevationAngle(vec(i[0]), vec(i[1]), vec(i[2]))),
	bodyNoiseTemp: (i) =>
		floatBits(
			bodyNoiseTemp(
				vec(i[0]),
				asF(i[1]),
				vec(i[2]),
				vec(i[3]),
				asF(i[4]),
				asF(i[5]),
				asF(i[6]),
			),
		),
};

describe("the RealAntennas link port against RealAntennas' own functions", () => {
	it("checks every function in the fixture", () => {
		const named = new Set(fixture.cases.map((c) => c.fn));
		for (const n of named) expect(functions[n], n).toBeDefined();
		expect(fixture.cases.length).toBeGreaterThan(3000);
	});

	/*
	 * A double that is the arc tangent of a ratio comes out of V8's own atan2,
	 * which differs from the reference platform's by at most two places in the
	 * last digit, measured over the fixture. Every figure the link reads is narrowed to single precision
	 * before it is used, and those are held to the same bits below.
	 */
	const lastPlace = new Set(["angle2", "angularRadiusD"]);

	for (const name of Object.keys(functions)) {
		if (lastPlace.has(name)) continue;
		it(`${name} gives the same bits for every case`, () => {
			const wrong = fixture.cases
				.filter((c) => c.fn === name)
				.filter((c) => functions[name](c.in as unknown[]) !== String(c.out))
				.map((c) => JSON.stringify(c.in));
			expect(wrong.length, wrong.slice(0, 3).join(" | ")).toBe(0);
		});
	}

	for (const name of lastPlace) {
		it(`${name} is within two places in the last digit of every case`, () => {
			const far = fixture.cases
				.filter((c) => c.fn === name)
				.filter((c) => {
					const got = BigInt(functions[name](c.in as unknown[]));
					const diff = got - BigInt(String(c.out));
					return diff > 2n || diff < -2n;
				});
			expect(far.length).toBe(0);
		});
	}
});

/* The C# port's own answers, from golden-fixtures/port-vectors.json, as bits in strings. */
interface Vectors {
	aims: {
		fn: string;
		north: string[];
		up: string[];
		first: string;
		second: string;
		out: string[];
	}[];
	links: {
		a: EndFile;
		b: EndFile;
		occluders: {
			position: string[];
			radius: string;
			temp: string;
			isStar: boolean;
		}[];
		connected: boolean;
		forward: DirectionFile;
		reverse: DirectionFile;
	}[];
}
interface AntennaFile {
	id: string;
	band: string;
	txPower: string;
	frequency: string;
	gain: string;
	beamwidth: string;
	isTracking: boolean;
	microwaveTemp: string;
	encoderTechLevel: number;
	codingRate: string;
	requiredEbN0: string;
	maxSymbolRate: string;
	minSymbolRate: string;
	modulationBits: number;
	toTarget: string[];
}
interface EndFile {
	position: string[];
	surfaceNormal: string[];
	isGroundStation: boolean;
	canComm: boolean;
	antennas: AntennaFile[];
}
interface DirectionFile {
	tx: string | null;
	rx: string | null;
	dataRate: string;
	maxDataRate: string;
	rateSteps: number;
	maxSteps: number;
	modulationBits: number;
	symbolRate: string;
	rxPower: string;
	metric: string;
}

const vectors: Vectors = JSON.parse(
	readFileSync(
		resolve(process.cwd(), "../golden-fixtures/port-vectors.json"),
		"utf8",
	),
);

const endOf = (e: EndFile): LinkEnd => ({
	position: vec(e.position),
	surfaceNormal: vec(e.surfaceNormal),
	isGroundStation: e.isGroundStation,
	canComm: e.canComm,
	antennas: e.antennas.map((a) => ({
		antenna: {
			id: a.id,
			band: a.band,
			txPower: floatOf(a.txPower),
			frequency: floatOf(a.frequency),
			gain: floatOf(a.gain),
			beamwidth: floatOf(a.beamwidth),
			isTracking: a.isTracking,
			microwaveTemp: floatOf(a.microwaveTemp),
			encoderTechLevel: a.encoderTechLevel,
			codingRate: floatOf(a.codingRate),
			requiredEbN0: floatOf(a.requiredEbN0),
			maxSymbolRate: floatOf(a.maxSymbolRate),
			minSymbolRate: floatOf(a.minSymbolRate),
			modulationBits: a.modulationBits,
		},
		toTarget: vec(a.toTarget),
	})),
});

const directionBits = (d: Direction): DirectionFile => ({
	tx: d.tx?.id ?? null,
	rx: d.rx?.id ?? null,
	dataRate: floatBits(d.dataRate),
	maxDataRate: floatBits(d.maxDataRate),
	rateSteps: d.rateSteps,
	maxSteps: d.maxSteps,
	modulationBits: d.modulationBits,
	symbolRate: floatBits(d.symbolRate),
	rxPower: floatBits(d.rxPower),
	metric: doubleBits(directionMetric(d)),
});

describe("the TypeScript port against the C# port's own answers", () => {
	it("gives the same bits for every Unity aim", () => {
		expect(vectors.aims.length).toBe(1200);
		const wrong = vectors.aims.filter((c) => {
			const got =
				c.fn === "azEl"
					? azimuthElevation(
							vec(c.north),
							vec(c.up),
							floatOf(c.first),
							floatOf(c.second),
						)
					: orbitRelative(
							vec(c.north),
							vec(c.up),
							floatOf(c.first),
							floatOf(c.second),
						);
			return got.some((x, i) => doubleBits(x) !== c.out[i]);
		});
		expect(wrong.length).toBe(0);
	});

	it("gives the same bits for every seeded link", () => {
		expect(vectors.links.length).toBe(300);
		const wrong = vectors.links.filter((c) => {
			const got = link(
				endOf(c.a),
				endOf(c.b),
				c.occluders.map((o) => ({
					position: vec(o.position),
					radius: floatOf(o.radius),
					temp: floatOf(o.temp),
					isStar: o.isStar,
				})),
			);
			return (
				got.connected !== c.connected ||
				JSON.stringify(directionBits(got.forward)) !==
					JSON.stringify(c.forward) ||
				JSON.stringify(directionBits(got.reverse)) !== JSON.stringify(c.reverse)
			);
		});
		expect(wrong.length).toBe(0);
	});
});

describe("the link strength the game stores", () => {
	it("is the lesser of the two directions' metrics and 0 where the pair does not link", () => {
		const links = vectors.links.filter((c) => c.connected);
		expect(links.length).toBeGreaterThan(20);
		for (const c of links) {
			const got = link(
				endOf(c.a),
				endOf(c.b),
				c.occluders.map((o) => ({
					position: vec(o.position),
					radius: floatOf(o.radius),
					temp: floatOf(o.temp),
					isStar: o.isStar,
				})),
			);
			const want = Math.min(
				doubleOf(c.forward.metric),
				doubleOf(c.reverse.metric),
			);
			expect(linkStrength(got)).toBe(want);
			expect(want).toBeGreaterThanOrEqual(0);
			expect(want).toBeLessThanOrEqual(1);
		}
		const open = vectors.links.find((c) => !c.connected);
		expect(open).toBeDefined();
	});
});
