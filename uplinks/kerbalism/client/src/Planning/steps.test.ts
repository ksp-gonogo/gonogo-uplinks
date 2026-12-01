import { describe, expect, it } from "vitest";
import { DEVICE_KIND } from "./steps.js";

describe("the Flight Plan step that switches a device", () => {
	it("names the device by its name and the state as On or Off, and reminds rather than flies", () => {
		expect(DEVICE_KIND.id).toBe("kerbalism.device");
		expect(DEVICE_KIND.name).toBe("Switch a device");
		expect(DEVICE_KIND.group).toBe("Kerbalism");
		expect(DEVICE_KIND.setsDevice).toBe(true);
		expect(DEVICE_KIND.inputs.device).toMatchObject({
			label: "Device",
			optionsFromDevices: true,
		});
		expect(DEVICE_KIND.inputs.state).toMatchObject({
			label: "State",
			default: "Off",
			options: ["On", "Off"],
		});
	});

	it("is drawn beside its name as the device and the state", () => {
		expect(
			DEVICE_KIND.target?.({ device: "Radar scanner", state: "Off" }),
		).toBe("Radar scanner: Off");
	});

	it("draws no target before a device is chosen", () => {
		expect(DEVICE_KIND.target?.({ device: "", state: "Off" })).toBeUndefined();
	});
});
