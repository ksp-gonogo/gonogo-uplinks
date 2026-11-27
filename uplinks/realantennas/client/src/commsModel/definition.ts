import type { CommsModelDefinition, TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import { raCommsInputFrom } from "./input.js";

/*
 * The comms model for RealAntennas' own link computation, so a prediction of a flight (and
 * Planning's contact bands for the craft in the vehicle editor) works a link the way the
 * game will. Gated on the Domain, so it is elected only while RealAntennas runs. The
 * editor craft's antennas are one of its inputs, which is how the model answers for a craft
 * that is not in the network.
 */
export const REALANTENNAS_COMMS_MODEL = {
	id: "realantennas",
	requires: "realantennas",
	module: { export: "raCommsModel" },
	deps: ["realantennas.commsModel", "realantennas.editor.antennaFigures"],
	data: (topics) =>
		raCommsInputFrom(
			topics["realantennas.commsModel"] as
				| TopicPayload<"realantennas.commsModel">
				| undefined,
			topics["realantennas.editor.antennaFigures"] as
				| TopicPayload<"realantennas.editor.antennaFigures">
				| undefined,
		),
} as const satisfies CommsModelDefinition<
	readonly ["realantennas.commsModel", "realantennas.editor.antennaFigures"]
>;
