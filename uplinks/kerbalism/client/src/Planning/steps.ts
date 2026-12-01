import type { PlanStepKind } from "@ksp-gonogo/sitrep-sdk";
import { KERBALISM } from "../uplink.js";

/** A Flight Plan step that reminds the operator to switch one of the craft's devices, such as a scanner Kerbalism has stopped. */
export const DEVICE_KIND: PlanStepKind = {
	id: "kerbalism.device",
	name: "Switch a device",
	group: "Kerbalism",
	inputs: {
		device: { label: "Device", default: "", optionsFromDevices: true },
		state: { label: "State", default: "Off", options: ["On", "Off"] },
	},
	setsDevice: true,
	target: (inputs) =>
		inputs.device === undefined || inputs.device === ""
			? undefined
			: `${inputs.device}: ${inputs.state}`,
};

KERBALISM.registerContribution({
	id: "kerbalism-plan-steps",
	contributes: "flight-plan.steps",
	requires: "kerbalism",
	compute: () => [DEVICE_KIND],
});
