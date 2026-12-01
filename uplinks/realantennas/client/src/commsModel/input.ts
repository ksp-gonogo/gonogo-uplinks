import type { TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import type {
	RaBodyThermalFigures,
	RaCommsModelData,
	RaNodeData,
	RaOccluderData,
	RaPlannedAntennaFigures,
} from "../raCommsModel.js";

type Wire = TopicPayload<"realantennas.commsModel">;
type WireAntenna = Wire["nodes"][number]["antennas"][number];
type EditorFigures = TopicPayload<"realantennas.editor.antennaFigures">;
type EditorAntenna = NonNullable<EditorFigures["antennas"]>[number];

/** The id the prediction names the craft in the vehicle editor by. */
export const EDITOR_CRAFT_ID = "craft";

/** A figure as a plain number, or null where it is absent: the worker receives a structured copy that has no unit methods, and an absent figure is never zero. */
const plain = (v: unknown): number | null => (v == null ? null : Number(v));

const antennaOf = (a: WireAntenna): RaPlannedAntennaFigures => ({
	id: a.id,
	steerable: a.steerable,
	beamwidthDegrees: plain(a.beamwidthDegrees),
	beamwidthRadians: plain(a.beamwidthRadians),
	band: a.band ?? null,
	txPowerDbm: plain(a.txPowerDbm),
	gainDbi: plain(a.gainDbi),
	frequencyHz: plain(a.frequencyHz),
	symbolRateHz: plain(a.symbolRateHz),
	noiseTemperatureKelvin: plain(a.noiseTemperatureKelvin),
	requiredEbN0Db: plain(a.requiredEbN0Db),
	minSymbolRateHz: plain(a.minSymbolRateHz),
	modulationBits: plain(a.modulationBits),
	techLevel: plain(a.techLevel),
	encoderTechLevel: plain(a.encoderTechLevel),
	codingRate: plain(a.codingRate),
	encoderRequiredEbN0Db: plain(a.encoderRequiredEbN0Db),
	aim: a.aim,
	aimNodeId: a.aimNodeId ?? null,
	aimBodyIndex: plain(a.aimBodyIndex),
	groundBodyIndex: plain(a.groundBodyIndex),
	aimLatitude: plain(a.aimLatitude),
	aimLongitude: plain(a.aimLongitude),
	aimAltitude: plain(a.aimAltitude),
	aimAzimuth: plain(a.aimAzimuth),
	aimElevation: plain(a.aimElevation),
	aimForward: plain(a.aimForward),
});

const thermalOf = (
	t: NonNullable<Wire["occluders"][number]["thermal"]>,
): RaBodyThermalFigures => ({
	isSun: t.isSun,
	hasAtmosphere: t.hasAtmosphere,
	atmosphereTemperature: Number(t.atmosphereTemperature),
	albedo: Number(t.albedo),
	coreTemperatureOffset: Number(t.coreTemperatureOffset),
	solarLuminosity: Number(t.solarLuminosity),
	stefanBoltzmann: Number(t.stefanBoltzmann),
});

const bodyOf = (b: Wire["occluders"][number]): RaOccluderData => ({
	bodyIndex: Number(b.bodyIndex),
	radiusMeters: Number(b.radiusMeters),
	temperatureKelvin: Number(b.temperatureKelvin),
	isStar: b.isStar,
	temperatureInQuestion: b.temperatureInQuestion,
	thermal: b.thermal ? thermalOf(b.thermal) : null,
});

/**
 * An antenna of the craft in the vehicle editor as the link model reads it. The editor
 * rows carry no aim, so a steerable dish has none and is pointed at whatever it is
 * paired with, as RealAntennas turns a dish with no target.
 */
const editorAntennaOf = (a: EditorAntenna): RaPlannedAntennaFigures => ({
	id: a.antennaId,
	steerable: a.steerable ?? false,
	beamwidthDegrees: plain(a.beamwidth),
	band: a.band ?? null,
	txPowerDbm: plain(a.txPowerDbm),
	gainDbi: plain(a.gain),
	frequencyHz: plain(a.frequency),
	symbolRateHz: plain(a.symbolRate),
	noiseTemperatureKelvin: plain(a.microwaveTemperature),
	minSymbolRateHz: plain(a.minSymbolRate),
	modulationBits: plain(a.modulationBits),
	techLevel: plain(a.techLevel),
	encoderTechLevel: plain(a.encoderTechLevel),
	codingRate: plain(a.codingRate),
	encoderRequiredEbN0Db: plain(a.encoderRequiredEbN0),
	aim: "Untargeted",
});

/**
 * The plain input the comms model links by, from what `realantennas.commsModel` last
 * said, or `null` while it has said nothing. The nodes arrive as a list and the model
 * reads them by id; `minRelayTechLevel` is the Topic's own figure, absent or 0 for no gate.
 * Given the editor's antenna figures, the craft in the vehicle editor is one more node,
 * named {@link EDITOR_CRAFT_ID}, so a prediction can ask for its links to the stations.
 */
export function raCommsInputFrom(
	payload: Wire | null | undefined,
	editor?: EditorFigures | null,
): { value: RaCommsModelData } | null {
	if (!payload) return null;
	const craft: Record<string, RaNodeData> = editor?.antennas
		? {
				[EDITOR_CRAFT_ID]: {
					antennas: editor.antennas.map(editorAntennaOf),
					bodyIndex: null,
				},
			}
		: {};
	return {
		value: {
			minRelayTechLevel: plain(payload.minRelayTechLevel),
			nodes: {
				...Object.fromEntries(
					payload.nodes.map((n) => [
						n.id,
						{
							antennas: n.antennas.map(antennaOf),
							bodyIndex: plain(n.bodyIndex),
						},
					]),
				),
				...craft,
			},
			occluders: payload.occluders.map(bodyOf),
		},
	};
}
