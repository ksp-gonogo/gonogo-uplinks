import { describe, expect, it } from "vitest";
import { EDITOR_CRAFT_ID, raCommsInputFrom } from "./input.js";

const antenna = {
	id: "1/0",
	dishId: null,
	steerable: true,
	beamwidthDegrees: 12 as never,
	beamwidthRadians: null,
	band: "S",
	txPowerDbm: 40 as never,
	gainDbi: 30 as never,
	frequencyHz: 2.2e9 as never,
	symbolRateHz: 1e6 as never,
	noiseTemperatureKelvin: 290 as never,
	requiredEbN0Db: null,
	minSymbolRateHz: 1e3 as never,
	modulationBits: 4 as never,
	techLevel: 3 as never,
	encoderName: null,
	encoderTechLevel: 2 as never,
	codingRate: 0.5 as never,
	encoderRequiredEbN0Db: 2.5 as never,
	powerDrawEc: null,
	aim: "Vessel",
	aimLabel: null,
	aimNodeId: "vessel:b",
	aimBodyIndex: null,
	groundBodyIndex: null,
	aimLatitude: null,
	aimLongitude: null,
	aimAltitude: null,
	aimAzimuth: null,
	aimElevation: null,
	aimForward: null,
};

const payload = (over: Record<string, unknown> = {}) =>
	({
		minRelayTechLevel: 3,
		nodes: [
			{ id: "vessel:a", bodyIndex: 1, isGroundStation: false, antennas: [antenna] },
			{ id: "ground:KSC", bodyIndex: 1, isGroundStation: true, antennas: [] },
		],
		occluders: [
			{
				bodyIndex: 1,
				radiusMeters: 600000,
				temperatureKelvin: 280,
				isStar: false,
				temperatureInQuestion: false,
				thermal: {
					isSun: false,
					hasAtmosphere: true,
					atmosphereTemperature: 280,
					albedo: 0.3,
					coreTemperatureOffset: 0,
					solarLuminosity: 3.1e26,
					stefanBoltzmann: 5.67e-8,
				},
			},
		],
		...over,
	}) as never;

describe("the RealAntennas comms model's input", () => {
	it("is null until the Topic has said something", () => {
		expect(raCommsInputFrom(undefined)).toBeNull();
		expect(raCommsInputFrom(null)).toBeNull();
	});

	it("reads the nodes by id with plain numbers and an absent figure as null", () => {
		const value = raCommsInputFrom(payload())?.value;
		expect(Object.keys(value?.nodes ?? {})).toEqual(["vessel:a", "ground:KSC"]);
		const a = value?.nodes["vessel:a"].antennas[0];
		expect(a?.gainDbi).toBe(30);
		expect(a?.aim).toBe("Vessel");
		expect(a?.aimNodeId).toBe("vessel:b");
		expect(a?.requiredEbN0Db).toBeNull();
		expect(a?.aimAzimuth).toBeNull();
		expect(value?.nodes["vessel:a"].bodyIndex).toBe(1);
	});

	it("carries the relay minimum, and null where the game states none", () => {
		expect(raCommsInputFrom(payload())?.value.minRelayTechLevel).toBe(3);
		expect(
			raCommsInputFrom(payload({ minRelayTechLevel: null }))?.value
				.minRelayTechLevel,
		).toBeNull();
	});

	it("carries each body with its thermal figures, null for a Sun with none", () => {
		const body = raCommsInputFrom(payload())?.value.occluders[0];
		expect(body?.thermal?.hasAtmosphere).toBe(true);
		expect(body?.thermal?.solarLuminosity).toBe(3.1e26);
		const sun = raCommsInputFrom(
			payload({
				occluders: [
					{
						bodyIndex: 0,
						radiusMeters: 2.6e8,
						temperatureKelvin: 5e6,
						isStar: true,
						temperatureInQuestion: false,
						thermal: null,
					},
				],
			}),
		)?.value.occluders[0];
		expect(sun?.thermal).toBeNull();
		expect(sun?.isStar).toBe(true);
	});

	it("adds the editor craft as a node of its own from the editor figures, with no aim", () => {
		const editor = {
			antennas: [
				{
					antennaId: "77/0",
					partId: "77",
					steerable: true,
					band: "S",
					frequency: 2.2e9,
					txPowerDbm: 40,
					gain: 20,
					beamwidth: 15,
					symbolRate: 1e6,
					minSymbolRate: 1e3,
					modulationBits: 4,
					techLevel: 2,
					encoderName: null,
					encoderTechLevel: 2,
					codingRate: 0.5,
					encoderRequiredEbN0: 2.5,
					microwaveTemperature: 290,
					powerDrawEc: null,
				},
			],
		} as never;
		const value = raCommsInputFrom(payload(), editor)?.value;
		const a = value?.nodes[EDITOR_CRAFT_ID].antennas[0];
		expect(a?.aim).toBe("Untargeted");
		expect(a?.steerable).toBe(true);
		expect(a?.gainDbi).toBe(20);
		expect(a?.noiseTemperatureKelvin).toBe(290);
		expect(a?.encoderRequiredEbN0Db).toBe(2.5);
		expect(Object.keys(value?.nodes ?? {})).toContain("vessel:a");
	});

	it("has no editor craft where the editor figures are withdrawn or absent", () => {
		expect(
			raCommsInputFrom(payload(), { antennas: null } as never)?.value.nodes[
				EDITOR_CRAFT_ID
			],
		).toBeUndefined();
		expect(
			raCommsInputFrom(payload())?.value.nodes[EDITOR_CRAFT_ID],
		).toBeUndefined();
	});
});
