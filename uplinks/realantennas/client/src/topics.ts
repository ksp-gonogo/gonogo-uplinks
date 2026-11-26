// GonogoRealAntennasUplink client-owned Topic registration: every Topic only
// this Uplink can source, and both halves of their unit registry.
//
// The payload types behind `comms.dataRate` / `comms.linkMargin` live in THIS Uplink's own contract slice
// (GonogoRealAntennasUplink.Contract), not Sitrep.Contract's Comms.cs, so the
// SDK generates nothing for them and they are registered here:
//
//   • TYPE: a `declare module "@ksp-gonogo/sitrep-sdk"` augmentation adds them to
//     `TopicPayloadMap`, so `useTelemetry("comms.linkMargin")` resolves to
//     `CommsLinkMargin` in any program that statically imports this module.
//   • RUNTIME: `registerUplinkTopic(...)` at module load feeds the SDK's
//     runtime registry, so `isTopicId` / `getAllKnownTopicIds` enumerate them
//     without the SDK ever naming the strings.
//
// `index.ts` RE-EXPORTS this module (rather than importing it for side effect
// alone) so the augmentation reaches the emitted `dist/index.d.ts`: see that
// file's own comment.
//
// ## Why these and not the rest of comms.*
//
// The comms family has two kinds of channel. Most of it is a SHARED shape that
// whichever backend wins the "comms" capability election fills: stock CommNet, or
// this Uplink's RaCommsBackend when RealAntennas is installed. Those stay in the
// SDK, generated from core, because they exist with or without this mod. These
// are the ones no election can produce: they are declared in this Uplink's
// OWN manifest and published by it directly, and without RealAntennas installed
// they simply never emit. That is the line the relocation drew, and it is why
// this was a partial extract rather than a file move.
import {
  type TopicPayload,
  registerUplinkTopic,
  registerEnumMembers,
  registerTopicUnits,
  registerTypeUnits,
} from "@ksp-gonogo/sitrep-sdk";
import "./units.js";
import type {
  CommsDataRate,
  CommsLinkMargin,
  RealAntennasAntennaChain,
  RealAntennasAntennaState,
  RealAntennasCommsModel,
  RealAntennasEditorAntennaFigures,
  RealAntennasEditorPower,
  RealAntennasFleetRow,
  RealAntennasHopRate,
  RealAntennasVesselRetargeting,
} from "./__generated__/contract.js";
import {
  GENERATED_ENUM_MEMBERS,
  GENERATED_TOPIC_ENUMS,
  GENERATED_TOPIC_SHAPES,
  GENERATED_TOPIC_STATICS,
  GENERATED_TOPIC_UNITS,
  GENERATED_TYPE_ENUMS,
  GENERATED_TYPE_SHAPES,
  GENERATED_TYPE_STATICS,
  GENERATED_TYPE_UNITS,
} from "./__generated__/units.js";

/**
 * The Domain presence gate: a bare JSON boolean the RA uplink emits (TrueNow)
 * while RealAntennas is loaded. Its value must match
 * `RealAntennasUplink.AvailableTopic` in ../../RealAntennasUplink.cs. The RA
 * augments bind `requires: "realantennas"`, which resolves to this Topic, so
 * their detail composes into CommSignal only when RA is actually running.
 */
export const REALANTENNAS_AVAILABLE_TOPIC = "realantennas.available";

/** Bidirectional throughput, read live off the RA CommNet graph. */
export const COMMS_DATA_RATE_TOPIC = "comms.dataRate";

/**
 * Re-derived link budget: decibel margin, whether the link closes, and the
 * margin normalised to a 0..1 quality.
 */
export const COMMS_LINK_MARGIN_TOPIC = "comms.linkMargin";

/**
 * Per-hop forward band rate: a bare array of {@link RealAntennasHopRate}, one
 * entry per hop that has a readable rate, keyed by the same node ids
 * `comms.path` carries. Its value must match `RealAntennasUplink.HopRatesTopic`
 * in ../../RealAntennasUplink.cs. The `comm-signal.hop-rates` contribution (see
 * ./CommSignal/hopRates.ts) reads it and joins each rate onto the route the core
 * CommSignal schedule already renders, so CommSignal never names RealAntennas.
 */
export const REALANTENNAS_HOP_RATES_TOPIC = "realantennas.hopRates";

/**
 * Per-antenna targeting state: a bare array of {@link RealAntennasAntennaState},
 * one entry per antenna on the scoped craft, carrying what each antenna is, which
 * target modes its tech level has earned, and where it is currently pointed. Its
 * value must match `RealAntennasUplink.AntennasTopic` in
 * ../../RealAntennasUplink.cs.
 *
 * Delayed, like every reading of the craft or its link here: it describes the
 * craft, and the two commands that write to it are delayed too.
 */
export const REALANTENNAS_ANTENNAS_TOPIC = "realantennas.antennas";

/**
 * The idle draw of each antenna on the craft in the vehicle editor, as
 * {@link RealAntennasEditorPower}. Its value must match
 * `RealAntennasUplink.EditorPowerTopic` in ../../RealAntennasUplink.cs. The
 * list is null outside the editor.
 */
export const REALANTENNAS_EDITOR_POWER_TOPIC = "realantennas.editor.power";

/**
 * Per-antenna fallback chains: a bare array of
 * {@link RealAntennasAntennaChain}, one entry per antenna of the scoped craft
 * that is holding a chain, so an empty array means it holds none. Its value must
 * match `RealAntennasUplink.ChainsTopic` in ../../RealAntennasUplink.cs.
 *
 * Delayed like `realantennas.antennas`, and for the same reason: it is state
 * held on the craft. The walk that moves it happens there too, which is the
 * whole point of the feature, a ground-side evaluator could not act at the
 * moment a fallback is needed because its command would have nowhere to arrive.
 */
export const REALANTENNAS_CHAINS_TOPIC = "realantennas.antennaChains";

/**
 * Dish turning, per craft: a bare array of {@link RealAntennasVesselRetargeting},
 * one entry for every craft that is opted out of it, has a dish on loan, or has
 * had one. A craft that may turn its idle dishes, and has not, has no entry. Its
 * value must match `RealAntennasUplink.RetargetingTopic` in
 * ../../RealAntennasUplink.cs.
 *
 * Delayed, and fleet-wide: it carries every craft, so an entry for another craft
 * is delivered by the reported craft's delay and not its own.
 */
export const REALANTENNAS_RETARGETING_TOPIC = "realantennas.retargeting";

/**
 * One comms summary per craft: a bare array of {@link RealAntennasFleetRow}, one
 * entry for every craft that carries a RealAntennas antenna. Its value must match
 * `RealAntennasUplink.FleetTopic` in ../../RealAntennasUplink.cs.
 *
 * Delayed, and fleet-wide like `realantennas.retargeting`: an entry for another
 * craft is delivered by the reported craft's delay and not its own.
 */
export const REALANTENNAS_FLEET_TOPIC = "realantennas.fleet";

/**
 * The whole input of RealAntennas' link model for a prediction: every node's
 * antennas and aims, every body, and the lowest antenna tech level a craft relays
 * with, as {@link RealAntennasCommsModel}. Its value must match
 * `RealAntennasUplink.CommsModelTopic` in ../../RealAntennasUplink.cs.
 *
 * Delayed and held at home: it is the craft's and the stations' own record.
 */
export const REALANTENNAS_COMMS_MODEL_TOPIC = "realantennas.commsModel";

/**
 * The link figures of each antenna on the craft in the vehicle editor, as
 * {@link RealAntennasEditorAntennaFigures}. Its value must match
 * `RealAntennasUplink.EditorFiguresTopic` in ../../RealAntennasUplink.cs. The list
 * is null outside the editor.
 */
export const REALANTENNAS_EDITOR_FIGURES_TOPIC =
  "realantennas.editor.antennaFigures";

declare module "@ksp-gonogo/sitrep-sdk" {
  interface TopicPayloadMap {
    "realantennas.available": boolean;
    "comms.dataRate": CommsDataRate;
    "comms.linkMargin": CommsLinkMargin;
    "realantennas.hopRates": RealAntennasHopRate[];
    "realantennas.antennas": RealAntennasAntennaState[];
    "realantennas.editor.power": RealAntennasEditorPower;
    "realantennas.antennaChains": RealAntennasAntennaChain[];
    "realantennas.retargeting": RealAntennasVesselRetargeting[];
    "realantennas.fleet": RealAntennasFleetRow[];
    "realantennas.commsModel": RealAntennasCommsModel;
    "realantennas.editor.antennaFigures": RealAntennasEditorAntennaFigures;
  }
}

registerUplinkTopic(REALANTENNAS_AVAILABLE_TOPIC);
registerUplinkTopic(COMMS_DATA_RATE_TOPIC);
registerUplinkTopic(COMMS_LINK_MARGIN_TOPIC);
registerUplinkTopic(REALANTENNAS_HOP_RATES_TOPIC);
registerUplinkTopic(REALANTENNAS_ANTENNAS_TOPIC);
registerUplinkTopic(REALANTENNAS_EDITOR_POWER_TOPIC);
registerUplinkTopic(REALANTENNAS_CHAINS_TOPIC);
registerUplinkTopic(REALANTENNAS_RETARGETING_TOPIC);
registerUplinkTopic(REALANTENNAS_FLEET_TOPIC);
registerUplinkTopic(REALANTENNAS_COMMS_MODEL_TOPIC);
registerUplinkTopic(REALANTENNAS_EDITOR_FIGURES_TOPIC);

// The runtime half of the relocation. Both registries are fed, by looping over
// the generated maps rather than naming entries, so a Topic or type added to
// this Uplink's contract later needs no new call site here.
//
// Unlike the slice before it, this one has real quantities to carry: a ratio, two
// bit rates and a decibel margin, four of the five declared units. So
// `registerTopicUnits` is not merely restoring a LOOKUP here, it is restoring
// HYDRATION: without it `wrapTopicPayload` hands back bare numbers while the
// generated types still say `Value<"dB">`, and a margin renders as "3.5" next to
// a ratio that also renders as "0.9". `topics.test.ts` proves that by decoding a
// real frame, which is the check the previous slice could not make.
//
// `registerTypeUnits` is the type-keyed half, and it is now load-bearing rather
// than provisional: the fallback chain nests `RealAntennasTargetStep[]` inside
// both the chain channel and the chain command, so `GENERATED_*_SHAPES` carry a
// real entry each. It was wired before anything in the slice nested, on the
// grounds that the loop form would need no edit when something did, and that is
// what happened.
for (const topic of new Set([
  ...Object.keys(GENERATED_TOPIC_UNITS),
  ...Object.keys(GENERATED_TOPIC_SHAPES),
])) {
  registerTopicUnits(
    topic,
    GENERATED_TOPIC_UNITS[topic] ?? {},
    GENERATED_TOPIC_SHAPES[topic] ?? {},
    GENERATED_TOPIC_STATICS[topic] ?? [],
    GENERATED_TOPIC_ENUMS[topic] ?? {},
  );
}
for (const [typeName, units] of Object.entries(GENERATED_TYPE_UNITS)) {
  registerTypeUnits(
    typeName,
    units,
    GENERATED_TYPE_SHAPES[typeName] ?? {},
    GENERATED_TYPE_STATICS[typeName] ?? [],
    GENERATED_TYPE_ENUMS[typeName] ?? {},
  );
}

for (const [enumName, members] of Object.entries(GENERATED_ENUM_MEMBERS)) {
  registerEnumMembers(enumName, members);
}

/**
 * A compile-time invariant, checked by `pnpm build` and `pnpm typecheck`: it
 * proves the augmentation above is in-program and resolves each Topic to its
 * real payload type, rather than the `unknown` a missing augmentation would
 * leave behind.
 *
 * This is the per-Uplink half of the SDK's `_AssertNoTopicResolvesToUnknown`,
 * devolved here because the SDK leaf cannot see this augmenting module. It stays
 * inline, being type-only and erased at runtime, rather than moving to a
 * `.test-d.ts`: the client's build tsconfig does not exclude `*.test-d.ts`, so
 * a separate file would be emitted into `dist`.
 */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;
export type _ResolvesRealAntennasAvailable = Expect<
  Equal<TopicPayload<"realantennas.available">, boolean>
>;
export type _ResolvesDataRate = Expect<
  Equal<TopicPayload<"comms.dataRate">, CommsDataRate>
>;
export type _ResolvesLinkMargin = Expect<
  Equal<TopicPayload<"comms.linkMargin">, CommsLinkMargin>
>;
export type _ResolvesHopRates = Expect<
  Equal<TopicPayload<"realantennas.hopRates">, RealAntennasHopRate[]>
>;
export type _ResolvesAntennas = Expect<
  Equal<TopicPayload<"realantennas.antennas">, RealAntennasAntennaState[]>
>;
export type _ResolvesEditorPower = Expect<
  Equal<TopicPayload<"realantennas.editor.power">, RealAntennasEditorPower>
>;
export type _ResolvesChains = Expect<
  Equal<TopicPayload<"realantennas.antennaChains">, RealAntennasAntennaChain[]>
>;
export type _ResolvesRetargeting = Expect<
  Equal<
    TopicPayload<"realantennas.retargeting">,
    RealAntennasVesselRetargeting[]
  >
>;
export type _ResolvesCommsModel = Expect<
  Equal<TopicPayload<"realantennas.commsModel">, RealAntennasCommsModel>
>;
export type _ResolvesEditorFigures = Expect<
  Equal<
    TopicPayload<"realantennas.editor.antennaFigures">,
    RealAntennasEditorAntennaFigures
  >
>;
