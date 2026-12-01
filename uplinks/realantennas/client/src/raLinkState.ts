import { type Direction, type LinkOutcome, linkStrength } from "./raPrecompute.js";

/**
 * What RealAntennas' link computation answers for one ordered pair of ends, in the
 * shape of a comms model's link answer. Nothing here is invented: the rate is the
 * direction's data rate, the strength is the metric the game stores, and the route
 * cost is what RealAntennas' own router adds for crossing the link in that
 * direction.
 */
export interface RaLinkAnswer {
	/** False where the link could not be worked out; the rest then say nothing. */
	known: boolean;
	connected: boolean;
	/** Why the pair is not linked: a body in the way, or too far or too weak to close. Null where it is linked or the pair could not be paired at all. */
	reason: "range" | "blocked" | null;
	/** The data rate from the first end to the second, in bits per second; 0 where it does not connect. */
	rateBitsPerSecond: number;
	/** The lesser of the two directions' rate-ladder metrics, 0 where the pair does not link. Null where not known. */
	strength: number | null;
	/** `(100000 / rate)²` for the direction crossed, as `RACommLink.CostFunc` has it. Null where the direction carries nothing or is not known. */
	routeCost: number | null;
	/** The tech level of the antenna that receives in that direction. Null where it was not read or not known. */
	receiverTechLevel: number | null;
}

/** `RACommLink.CostFunc`: the cost of crossing a link at `bitsPerSecond`, null where it carries nothing. */
export function routeCost(bitsPerSecond: number): number | null {
	return bitsPerSecond > 0 ? (100_000 / bitsPerSecond) ** 2 : null;
}

const none: RaLinkAnswer = {
	known: false,
	connected: false,
	reason: null,
	rateBitsPerSecond: 0,
	strength: null,
	routeCost: null,
	receiverTechLevel: null,
};

/** The answer for the direction from the first end of `outcome` to the second, or an unknown one for no outcome. */
export function raLinkAnswer(outcome: LinkOutcome | null): RaLinkAnswer {
	if (outcome === null) return none;
	const crossed: Direction = outcome.forward;
	return {
		known: true,
		connected: outcome.connected,
		reason: outcome.connected
			? null
			: outcome.occluded
				? "blocked"
				: outcome.forward.tx === null && outcome.reverse.tx === null
					? null
					: "range",
		rateBitsPerSecond: outcome.connected ? crossed.dataRate : 0,
		strength: linkStrength(outcome),
		routeCost: outcome.connected ? routeCost(crossed.dataRate) : null,
		receiverTechLevel: crossed.rx?.techLevel ?? null,
	};
}
