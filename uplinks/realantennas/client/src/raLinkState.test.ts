import { describe, expect, it } from "vitest";
import { raLinkAnswer, routeCost } from "./raLinkState.js";
import type { Direction, LinkAntenna, LinkOutcome } from "./raPrecompute.js";

const antenna = (techLevel?: number): LinkAntenna => ({
	id: "0",
	band: "S",
	techLevel,
	txPower: 40,
	frequency: 2.2e9,
	gain: 3,
	beamwidth: 120,
	isTracking: false,
	microwaveTemp: 290,
	encoderTechLevel: 1,
	codingRate: 0.5,
	requiredEbN0: 5,
	maxSymbolRate: 1e5,
	minSymbolRate: 1e3,
	modulationBits: 2,
});

const direction = (dataRate: number, rx: LinkAntenna | null): Direction => ({
	tx: antenna(),
	rx,
	dataRate,
	maxDataRate: dataRate * 4,
	rateSteps: 2,
	maxSteps: 7,
	modulationBits: 2,
	symbolRate: 1e5,
	rxPower: -100,
});

describe("RealAntennas' route cost", () => {
	it("is (100000 / rate) squared, as RACommLink.CostFunc has it", () => {
		expect(routeCost(100_000)).toBe(1);
		expect(routeCost(10_000)).toBe(100);
		expect(routeCost(1_000)).toBe(10_000);
		expect(routeCost(2_000_000)).toBeCloseTo(0.0025, 12);
	});

	it("is null where a direction carries nothing, and not infinite", () => {
		expect(routeCost(0)).toBeNull();
	});
});

describe("the link answer", () => {
	const linked: LinkOutcome = {
		connected: true,
		forward: direction(50_000, antenna(4)),
		reverse: direction(200_000, antenna(3)),
	};

	it("carries the crossed direction's rate and cost, and the receiver's tech level", () => {
		const answer = raLinkAnswer(linked);
		expect(answer.known).toBe(true);
		expect(answer.connected).toBe(true);
		expect(answer.rateBitsPerSecond).toBe(50_000);
		expect(answer.routeCost).toBe(4);
		expect(answer.receiverTechLevel).toBe(4);
		expect(answer.strength).toBeCloseTo(1 - 2 / 8, 12);
	});

	it("says nothing of a link it could not work out", () => {
		const answer = raLinkAnswer(null);
		expect(answer.known).toBe(false);
		expect(answer.strength).toBeNull();
		expect(answer.routeCost).toBeNull();
		expect(answer.receiverTechLevel).toBeNull();
	});

	it("gives a pair that does not link no cost and strength 0", () => {
		const answer = raLinkAnswer({ ...linked, connected: false });
		expect(answer.known).toBe(true);
		expect(answer.rateBitsPerSecond).toBe(0);
		expect(answer.routeCost).toBeNull();
		expect(answer.strength).toBe(0);
	});

	it("leaves the receiver's tech level null where it was not read", () => {
		expect(
			raLinkAnswer({ ...linked, forward: direction(50_000, antenna()) })
				.receiverTechLevel,
		).toBeNull();
	});
});

describe("why a pair is not linked", () => {
	const none: Direction = { ...direction(0, null), tx: null };
	it("is blocked where a body is in the way", () => {
		const out: LinkOutcome = { connected: false, occluded: true, forward: none, reverse: none };
		expect(raLinkAnswer(out).reason).toBe("blocked");
	});

	it("is range where the pair is clear and a direction found a pairing that does not close", () => {
		const weak = direction(0, antenna(1));
		expect(raLinkAnswer({ connected: false, forward: weak, reverse: weak }).reason).toBe("range");
	});

	it("is not stated where no antennas pair at all, and null for a linked pair", () => {
		expect(raLinkAnswer({ connected: false, forward: none, reverse: none }).reason).toBeNull();
		const up = direction(1e4, antenna(1));
		expect(raLinkAnswer({ connected: true, forward: up, reverse: up }).reason).toBeNull();
	});
});
