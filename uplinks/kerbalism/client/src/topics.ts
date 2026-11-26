// KerbalismUplink client-owned Topic registration: the bare presence gate and
// the five relocated structured payload Topics.
//
// `kerbalism.available` is a bare JSON boolean the KerbalismUplink emits
// (DelayRole.TrueNow) as the Domain presence gate: it has no [SitrepTopic]
// payload POCO, so it never flows through codegen.
//
// The payload types behind `kerbalism.spaceweather` / `.profile` /
// `.lifesupport` / `.crew` / `.features` live in THIS Uplink's own contract
// slice (GonogoKerbalismUplink.Contract), not Sitrep.Contract, so the SDK
// generates nothing for them. They register here in the same two halves
// `kerbalism.available` uses, just with real generated payload types behind
// them rather than `boolean`:
//
//   • TYPE: a `declare module "@ksp-gonogo/sitrep-sdk"` augmentation adds each
//     Topic to `TopicPayloadMap`, so `useTelemetry("kerbalism.crew")` resolves to
//     `KerbalismCrewEntry[]` in any program that statically imports this module.
//   • RUNTIME: `registerUplinkTopic(...)` at module load feeds the SDK's
//     runtime registry, so `isTopicId` / `getAllKnownTopicIds` enumerate them
//     without the SDK ever naming the string.
//
// `index.ts` imports this module for its side effect (the registrations + the
// ambient augmentation), so importing the package wires every half.
import {
  type TopicPayload,
  registerUplinkTopic,
  registerCollectionTopic,
  registerEnumMembers,
  registerTopicUnits,
  registerTypeUnits,
} from "@ksp-gonogo/sitrep-sdk";
import type {
  KerbalismCrewEntry,
  KerbalismDiagnostics,
  KerbalismEditorPlan,
  KerbalismEva,
  KerbalismFeatures,
  KerbalismLifeSupport,
  KerbalismProfile,
  KerbalismReliabilityPart,
  KerbalismReliabilitySummary,
  KerbalismSpaceWeather,
  KerbalismTransmission,
} from "./__generated__/contract.js";
import { GENERATED_COLLECTION_TOPIC_IDS } from "./__generated__/topic-map.js";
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
 * The bare-boolean presence-gate Topic. Its value must match
 * `KerbalismUplink.AvailableTopic` in ../KerbalismUplink.cs: `topics.test.ts`
 * asserts that, and so does the same file for each of the five below.
 */
export const KERBALISM_AVAILABLE_TOPIC = "kerbalism.available";

/** The vessel radiation/magnetosphere/storm situation Topic. */
export const KERBALISM_SPACEWEATHER_TOPIC = "kerbalism.spaceweather";

/** The loaded profile's own static definitions Topic. */
export const KERBALISM_PROFILE_TOPIC = "kerbalism.profile";

/** The vessel life-support ledger Topic. */
export const KERBALISM_LIFESUPPORT_TOPIC = "kerbalism.lifesupport";

/** The per-kerbal survival Topic (an array channel). */
export const KERBALISM_CREW_TOPIC = "kerbalism.crew";

/** What Kerbalism reports about the craft's transmission to the command centre. */
export const KERBALISM_TRANSMISSION_TOPIC = "kerbalism.transmission";
/** The suit of a kerbal who is outside: supplies, radiation and survival rules. */
export const KERBALISM_EVA_TOPIC = "kerbalism.eva";

/** The crew of the craft in the vehicle editor. */
export const KERBALISM_EDITOR_PLAN_TOPIC = "kerbalism.editorPlan";

/** The Kerbalism feature-toggle Topic. */
export const KERBALISM_FEATURES_TOPIC = "kerbalism.features";

/** Whether Kerbalism is breaking parts, and the craft's reliability rollup. Unpublished while failures are switched off. */
export const KERBALISM_RELIABILITY_TOPIC = "kerbalism.reliability";

/** One entry per Kerbalism reliability module aboard (an array channel). */
export const KERBALISM_RELIABILITY_PARTS_TOPIC = "kerbalism.reliabilityParts";

/** Kerbalism's automation devices and scripts, and its message log. */
export const KERBALISM_DIAGNOSTICS_TOPIC = "kerbalism.diagnostics";

declare module "@ksp-gonogo/sitrep-sdk" {
  interface TopicPayloadMap {
    "kerbalism.available": boolean;
    "kerbalism.spaceweather": KerbalismSpaceWeather;
    "kerbalism.profile": KerbalismProfile;
    "kerbalism.lifesupport": KerbalismLifeSupport;
    "kerbalism.crew": KerbalismCrewEntry[];
    "kerbalism.eva": KerbalismEva;
    "kerbalism.editorPlan": KerbalismEditorPlan;
    "kerbalism.features": KerbalismFeatures;
    "kerbalism.transmission": KerbalismTransmission;
    "kerbalism.reliability": KerbalismReliabilitySummary;
    "kerbalism.reliabilityParts": KerbalismReliabilityPart[];
    "kerbalism.diagnostics": KerbalismDiagnostics;
  }
}

registerUplinkTopic(KERBALISM_AVAILABLE_TOPIC);
registerUplinkTopic(KERBALISM_SPACEWEATHER_TOPIC);
registerUplinkTopic(KERBALISM_PROFILE_TOPIC);
registerUplinkTopic(KERBALISM_LIFESUPPORT_TOPIC);
registerUplinkTopic(KERBALISM_CREW_TOPIC);
registerUplinkTopic(KERBALISM_EVA_TOPIC);
registerUplinkTopic(KERBALISM_EDITOR_PLAN_TOPIC);
registerUplinkTopic(KERBALISM_FEATURES_TOPIC);
registerUplinkTopic(KERBALISM_TRANSMISSION_TOPIC);
registerUplinkTopic(KERBALISM_RELIABILITY_TOPIC);
registerUplinkTopic(KERBALISM_RELIABILITY_PARTS_TOPIC);
registerUplinkTopic(KERBALISM_DIAGNOSTICS_TOPIC);

// `kerbalism.crew`'s and `kerbalism.reliabilityParts`' unit maps describe one
// element, not the list, so a field path under either names no value of the
// Topic's own.
for (const topic of GENERATED_COLLECTION_TOPIC_IDS) {
  registerCollectionTopic(topic);
}

// The runtime half of the relocation, and this Domain needs BOTH registries
// more than any relocated slice before it.
//
// `registerTopicUnits` covers a Topic's OWN fields. That is the whole job for a
// flat payload, and none of these five is flat:
//
//   kerbalism.spaceweather  stars: KerbalismStarInfo[], storms: KerbalismStormEntry[]
//   kerbalism.crew          rules: KerbalismCrewRule[]  (the per-kerbal dose lives HERE)
//   kerbalism.lifesupport   habitat, processes[], greenhouses[]
//   kerbalism.profile       resources{}, rules[], processes[]
//
// `wrapTopicPayload` learns from `shapesForTopic` that a field holds another
// shape, then recurses through `wrapTypePayload`, which resolves that shape BY
// TYPE NAME via `unitsForType`/`shapesForType`. Those read the SDK's TYPE-keyed
// generated maps, which no longer carry a single Kerbalism entry. So without the
// `registerTypeUnits` loop below, every per-kerbal rule dose, every per-star
// distance, every process capacity and every greenhouse flux would arrive as a
// BARE NUMBER while ../__generated__/contract.ts still types it Value<...>.
// `topics.test.ts` pins exactly that, at decode time through a real
// TelemetryClient, and asserts the two halves separately so neither can stand in
// for the other.
//
// KerbalismStarInfo.direction makes the type registry load-bearing one step
// further than the topic registry could ever reach: it is a Vec3 whose unit is
// declared on the FIELD and emitted as three dotted leaf keys
// ("direction.x"/".y"/".z"), on a type that is only ever reached through
// spaceweather's `stars` array. Two hops of shape resolution, then a fan-out to
// three leaves.
//
// Driven by looping over the generated maps rather than naming each entry, so a
// type or Topic added to this Uplink's contract later needs no new call site.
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
export type _ResolvesKerbalismAvailable = Expect<
  Equal<TopicPayload<"kerbalism.available">, boolean>
>;
export type _ResolvesKerbalismSpaceWeather = Expect<
  Equal<TopicPayload<"kerbalism.spaceweather">, KerbalismSpaceWeather>
>;
export type _ResolvesKerbalismProfile = Expect<
  Equal<TopicPayload<"kerbalism.profile">, KerbalismProfile>
>;
export type _ResolvesKerbalismLifeSupport = Expect<
  Equal<TopicPayload<"kerbalism.lifesupport">, KerbalismLifeSupport>
>;
export type _ResolvesKerbalismCrew = Expect<
  Equal<TopicPayload<"kerbalism.crew">, KerbalismCrewEntry[]>
>;
export type _ResolvesKerbalismEva = Expect<
  Equal<TopicPayload<"kerbalism.eva">, KerbalismEva>
>;
export type _ResolvesKerbalismEditorPlan = Expect<
  Equal<TopicPayload<"kerbalism.editorPlan">, KerbalismEditorPlan>
>;
export type _ResolvesKerbalismFeatures = Expect<
  Equal<TopicPayload<"kerbalism.features">, KerbalismFeatures>
>;
export type _ResolvesKerbalismTransmission = Expect<
  Equal<TopicPayload<"kerbalism.transmission">, KerbalismTransmission>
>;
export type _ResolvesKerbalismReliability = Expect<
  Equal<TopicPayload<"kerbalism.reliability">, KerbalismReliabilitySummary>
>;
export type _ResolvesKerbalismReliabilityParts = Expect<
  Equal<TopicPayload<"kerbalism.reliabilityParts">, KerbalismReliabilityPart[]>
>;
export type _ResolvesKerbalismDiagnostics = Expect<
  Equal<TopicPayload<"kerbalism.diagnostics">, KerbalismDiagnostics>
>;
