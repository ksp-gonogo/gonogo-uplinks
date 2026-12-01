import { registerCommsModel } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import { REALANTENNAS_COMMS_MODEL } from "./definition.js";

describe("the RealAntennas comms model", () => {
	it("is gated on the Domain and reads the capture and the editor figures", () => {
		expect(REALANTENNAS_COMMS_MODEL.id).toBe("realantennas");
		expect(REALANTENNAS_COMMS_MODEL.requires).toBe("realantennas");
		expect(REALANTENNAS_COMMS_MODEL.module.export).toBe("raCommsModel");
		expect([...REALANTENNAS_COMMS_MODEL.deps]).toEqual([
			"realantennas.commsModel",
			"realantennas.editor.antennaFigures",
		]);
	});

	it("gives no input until the capture has arrived", () => {
		expect(REALANTENNAS_COMMS_MODEL.data({
				"realantennas.commsModel": undefined,
				"realantennas.editor.antennaFigures": undefined,
			})).toBeNull();
	});

	it("is registered by importing the client, once", async () => {
		await import("./register.js");
		expect(() => registerCommsModel({ ...REALANTENNAS_COMMS_MODEL })).toThrow(
			/already registered/,
		);
	});
});
