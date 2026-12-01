import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
	bodyBaseTemperature,
	type RaCommsModelData,
	type RaEnd,
	type RaFrames,
	raCommsModel,
	solveLink,
} from "./raCommsModel.js";
import { type Direction, directionMetric } from "./raPrecompute.js";

interface DirectionFile {
	tx: string | null;
	rx: string | null;
	dataRate: string;
	rxPower: string;
	rateSteps: number;
	maxSteps: number;
	metric: string;
}
interface CaseFile {
	ut: number;
	minRelayTechLevel: number | null;
	from: RaEnd;
	to: RaEnd;
	nodes: RaCommsModelData["nodes"];
	occluders: RaCommsModelData["occluders"];
	bodies: {
		index: number;
		position: [number, number, number];
		orientation: [number, number, number, number] | null;
		radius: number | null;
	}[];
	out: {
		known: boolean;
		connected: boolean;
		forward: DirectionFile | null;
		reverse: DirectionFile | null;
	};
}

const view = new DataView(new ArrayBuffer(8));
const floatBits = (x: number): string => {
	view.setFloat32(0, x);
	return String(view.getInt32(0));
};
const doubleBits = (x: number): string => {
	view.setFloat64(0, x);
	return String(view.getBigInt64(0));
};

const file: { cases: CaseFile[] } = JSON.parse(
	readFileSync(
		resolve(process.cwd(), "../golden-fixtures/solve-vectors.json"),
		"utf8",
	),
);

const framesOf = (c: CaseFile): RaFrames => ({
	bodyPosition: (i) => {
		const b = c.bodies.find((x) => x.index === i);
		if (!b) throw new Error(`no body ${i}`);
		return b.position;
	},
	bodyOrientation: (i) => c.bodies.find((x) => x.index === i)?.orientation ?? undefined,
	bodyRadius: (i) => c.bodies.find((x) => x.index === i)?.radius ?? undefined,
});

const dataOf = (c: CaseFile): RaCommsModelData => ({
	minRelayTechLevel: c.minRelayTechLevel,
	nodes: c.nodes,
	occluders: c.occluders,
});

const directionBits = (d: Direction): DirectionFile => ({
	tx: d.tx?.id ?? null,
	rx: d.rx?.id ?? null,
	dataRate: floatBits(d.dataRate),
	rxPower: floatBits(d.rxPower),
	rateSteps: d.rateSteps,
	maxSteps: d.maxSteps,
	metric: doubleBits(directionMetric(d)),
});

describe("the TypeScript comms model against the plugin's own planned pairs", () => {
	it("gives the same bits for every seeded pair", () => {
		expect(file.cases.length).toBe(500);
		const wrong = file.cases.filter((c) => {
			const got = solveLink(dataOf(c), c.from, c.to, c.ut, framesOf(c));
			if (got === null) return c.out.known;
			return (
				!c.out.known ||
				got.connected !== c.out.connected ||
				JSON.stringify(directionBits(got.forward)) !==
					JSON.stringify(c.out.forward) ||
				JSON.stringify(directionBits(got.reverse)) !==
					JSON.stringify(c.out.reverse)
			);
		});
		expect(wrong.length).toBe(0);
	});

	it("holds both known and unknown pairs, connected and not", () => {
		expect(file.cases.filter((c) => c.out.known).length).toBeGreaterThan(150);
		expect(file.cases.filter((c) => !c.out.known).length).toBeGreaterThan(50);
		expect(file.cases.filter((c) => c.out.connected).length).toBeGreaterThan(
			25,
		);
	});
});

describe("the model's link answer", () => {
	it("carries strength, route cost and receiver tech level for a connected pair", () => {
		const c = file.cases.find((x) => x.out.connected);
		if (!c) throw new Error("no connected case");
		const answer = raCommsModel
			.configure(dataOf(c))
			.linkAt(c.from, c.to, c.ut, framesOf(c));
		expect(answer.known).toBe(true);
		expect(answer.connected).toBe(true);
		expect(answer.rateBitsPerSecond).toBeGreaterThan(0);
		expect(answer.strength).toBeGreaterThanOrEqual(0);
		expect(answer.routeCost).toBeGreaterThan(0);
	});

	it("carries the relay minimum from its data, and null where there is none", () => {
		const c = file.cases[0];
		expect(
			raCommsModel.configure({ ...dataOf(c), minRelayTechLevel: 4 })
				.minRelayTechLevel,
		).toBe(4);
		expect(
			raCommsModel.configure({ ...dataOf(c), minRelayTechLevel: undefined })
				.minRelayTechLevel,
		).toBeNull();
	});

	it("is not known when an antenna's encoder tech level was not read", () => {
		const c = file.cases.find((x) => x.out.known);
		if (!c) throw new Error("no known case");
		const unread = Object.fromEntries(
			Object.entries(c.nodes).map(([id, node]) => [
				id,
				{
					...node,
					antennas: node.antennas.map((a) => ({ ...a, encoderTechLevel: null })),
				},
			]),
		);
		expect(
			raCommsModel.configure(dataOf(c)).linkAt(c.from, c.to, c.ut, framesOf(c))
				.known,
		).toBe(true);
		const answer = raCommsModel
			.configure({ ...dataOf(c), nodes: unread })
			.linkAt(c.from, c.to, c.ut, framesOf(c));
		expect(answer.known).toBe(false);
	});

	it("is not known for a node it was not given", () => {
		const c = file.cases[0];
		const answer = raCommsModel
			.configure({ ...dataOf(c), nodes: {} })
			.linkAt(c.from, c.to, c.ut, framesOf(c));
		expect(answer.known).toBe(false);
		expect(answer.strength).toBeNull();
		expect(answer.routeCost).toBeNull();
	});
});

describe("the other craft the model can route a signal through", () => {
	it("lists every craft it holds antennas for by its id, and neither a ground station nor the craft in the vehicle editor", () => {
		const antennas = Object.values(file.cases[0].nodes)[0].antennas;
		expect(antennas.length).toBeGreaterThan(0);
		const nodes = {
			"ground:KSC": { antennas, bodyIndex: 1 },
			"vessel:6667a929-ca1a-7df0-b765-cdab33ebf5bf": { antennas, bodyIndex: 1 },
			"vessel:empty": { antennas: [], bodyIndex: 1 },
			craft: { antennas, bodyIndex: null },
		};
		expect(
			raCommsModel.configure({ ...dataOf(file.cases[0]), nodes }).relayIds,
		).toEqual(["vessel:6667a929-ca1a-7df0-b765-cdab33ebf5bf"]);
	});
});

describe("a body's temperature", () => {
	const thermal = {
		isSun: false,
		hasAtmosphere: false,
		atmosphereTemperature: 0,
		albedo: 0.3,
		coreTemperatureOffset: 10,
		solarLuminosity: 3.1e26,
		stefanBoltzmann: 5.67e-8,
	};
	it("is the Sun's fixed figure for the Sun, the air's for a body with air", () => {
		expect(bodyBaseTemperature({ ...thermal, isSun: true, coreTemperatureOffset: 0 }, 1)).toBe(5000000);
		expect(
			bodyBaseTemperature({ ...thermal, hasAtmosphere: true, atmosphereTemperature: 288.5 }, 1),
		).toBe(Math.fround(288.5));
	});
	it("falls as an airless body moves away from the Sun", () => {
		const near = bodyBaseTemperature(thermal, (1.5e11) ** 2);
		const far = bodyBaseTemperature(thermal, (3e11) ** 2);
		expect(far).toBeLessThan(near);
	});
});

const answerOf = (c: CaseFile, data: RaCommsModelData, frames = framesOf(c)) =>
	raCommsModel.configure(data).linkAt(c.from, c.to, c.ut, frames);

const stationCase = (pick: (c: CaseFile) => boolean): CaseFile => {
	const c = file.cases.find((x) => x.out.known && pick(x));
	if (!c) throw new Error("no case");
	return c;
};

describe("a dish aimed at a third craft", () => {
	const THIRD = "vessel:third";
	const aimedAt = (c: CaseFile, id: string): RaCommsModelData => {
		const from = c.nodes[c.from.id];
		const [first, ...rest] = from.antennas;
		return {
			...dataOf(c),
			nodes: {
				...c.nodes,
				[c.from.id]: {
					...from,
					antennas: [
						{ ...first, steerable: true, aim: "Vessel", aimNodeId: id },
						...rest,
					],
				},
			},
		};
	};
	const c = stationCase(
		(x) =>
			x.from.isGroundStation &&
			!x.to.isGroundStation &&
			x.nodes[x.from.id].antennas[0].aim === "Untargeted" &&
			x.nodes[x.from.id].antennas[0].steerable === true,
	);

	it("is placed where the run's frames place it, as the dish would be aimed at that craft", () => {
		const direct = answerOf(c, aimedAt(c, c.to.id));
		expect(direct.known).toBe(true);
		const placed = answerOf(c, aimedAt(c, THIRD), {
			...framesOf(c),
			nodePosition: (id) => (id === THIRD ? c.to.position : undefined),
		});
		expect(placed).toEqual(direct);
	});

	it("is not known where the run does not place the craft, never in contact or out of it", () => {
		const data = aimedAt(c, THIRD);
		for (const frames of [
			framesOf(c),
			{ ...framesOf(c), nodePosition: () => undefined },
		]) {
			const answer = answerOf(c, data, frames);
			expect(answer.known).toBe(false);
			expect(answer.strength).toBeNull();
		}
	});
});

describe("a ground station's own body", () => {
	const c = stationCase(
		(x) =>
			x.from.isGroundStation &&
			!x.to.isGroundStation &&
			x.nodes[x.from.id].bodyIndex != null &&
			x.nodes[x.from.id].antennas.every((a) => a.groundBodyIndex != null),
	);
	const withStation = (
		body: number | null,
		groundBody: number | null,
	): RaCommsModelData => {
		const from = c.nodes[c.from.id];
		return {
			...dataOf(c),
			nodes: {
				...c.nodes,
				[c.from.id]: {
					...from,
					bodyIndex: body,
					antennas: from.antennas.map((a) => ({
						...a,
						groundBodyIndex: groundBody,
					})),
				},
			},
		};
	};
	const home = c.from.bodyIndex as number;
	const baseline = answerOf(c, dataOf(c));
	const elsewhere = { ...c, from: { ...c.from, bodyIndex: 99 } };

	it("is the body the station stands on, not the body the end is given", () => {
		const own = c.nodes[c.from.id].bodyIndex as number;
		expect(
			answerOf(elsewhere, withStation(own, null), framesOf(c)),
		).toEqual(baseline);
	});

	it("is the antennas' ground body where they state one", () => {
		expect(
			answerOf(elsewhere, withStation(null, home), framesOf(c)),
		).toEqual(baseline);
	});

	it("is not known where the wire states none, never the end's body", () => {
		const answer = answerOf(c, withStation(null, null));
		expect(answer.known).toBe(false);
		expect(answer.strength).toBeNull();
	});
});
