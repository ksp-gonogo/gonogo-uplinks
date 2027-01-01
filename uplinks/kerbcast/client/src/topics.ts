// kerbcast Uplink: bare-primitive Topic ownership.
//
// `kerbcast.available` is a bare JSON boolean (the Uplink's source is `_ => true` /
// `_ => false`, so the wire is a naked boolean, not an object; see ../KerbcastUplink.cs's
// `AvailableTopic`), so it has no named `Sitrep.Contract` payload type for codegen to
// reflect. It is ALSO owned solely by this Uplink. Rather than hand-declare the mod token
// in the shared, mod-agnostic `@ksp-gonogo/sitrep-sdk` facade (the exact "mod-specific line
// in a generic file" leak the Uplink decoupling exists to kill), this Uplink's own client
// package owns it, in two halves that mirror the `SlotRegistry` / `registerComponent` split:
//
//   • TYPE: a `declare module "@ksp-gonogo/sitrep-sdk"` augmentation adds the Topic to
//     `TopicPayloadMap`, so `useTelemetry("kerbcast.available")` resolves to `boolean` in
//     any program that statically imports this module (the accepted Option-A trade-off:
//     a dynamically-loaded Uplink never statically imported types it `unknown` until load).
//   • RUNTIME: `registerUplinkTopic(...)` at module load feeds the SDK's runtime
//     registry, so `isTopicId` / `getAllKnownTopicIds` enumerate it without the SDK ever
//     naming the string.
//
// kerbcast's camera CONTROL data rides `kerbcast.cameras`; its VIDEO does not
// ride the Topic stream at all, it stays on kerbcast's own WebRTC path.
//
// `KerbcastCameraEntry` lives in THIS Uplink's own contract slice
// (GonogoKerbcastUplink.Contract), not Sitrep.Contract, so the SDK generates
// nothing for `kerbcast.cameras` and it is bare-registered here alongside
// `kerbcast.available`, with a real generated payload type behind it rather
// than `boolean`.
//
// `index.ts` imports this module for its side effect (the registration + the ambient
// augmentation), so importing the package wires both halves.

import {
  type TopicPayload,
  registerDynamicTopicPrefix,
  registerUplinkTopic,
  registerEnumMembers,
  registerTopicUnits,
  registerTypeUnits,
} from "@ksp-gonogo/sitrep-sdk";
import type {
  KerbcastCameraEntry,
  KerbcastCraftKnowledgeEntry,
  KerbcastCameraSite,
  KerbcastFlownCraft,
  KerbcastNetworks,
  KerbcastRecordEnd,
} from "./__generated__/contract.js";
import {
  GENERATED_ENUM_MEMBERS,
  GENERATED_TOPIC_ENUMS,
  GENERATED_TOPIC_SHAPES,
  GENERATED_TOPIC_STATICS,
  GENERATED_TOPIC_UNITS,
  GENERATED_TYPE_SHAPES,
  GENERATED_TYPE_UNITS,
} from "./__generated__/units.js";

/**
 * The bare-boolean presence-gate Topic this Uplink publishes. Its value must match
 * `KerbcastUplink.AvailableTopic` in ../KerbcastUplink.cs: `topics.test.ts` asserts that.
 */
export const KERBCAST_AVAILABLE_TOPIC = "kerbcast.available";

/**
 * The camera control inventory Topic. Its value must match
 * `KerbcastUplink.CamerasTopic` in ../KerbcastUplink.cs: `topics.test.ts` asserts that.
 */
export const KERBCAST_CAMERAS_TOPIC = "kerbcast.cameras";

/**
 * How each command centre knows each craft it knows of. Its value must match
 * `KerbcastManifest.CraftKnowledgeTopic` in ../mod/KerbcastManifest.cs:
 * `topics.test.ts` asserts that.
 */
export const KERBCAST_CRAFT_KNOWLEDGE_TOPIC = "kerbcast.craftKnowledge";

/**
 * The craft being flown now and its camera ids, ahead of the signal delay. Its
 * value must match `KerbcastManifest.FlownCraftTopic` in
 * ../mod/KerbcastManifest.cs: `topics.test.ts` asserts that.
 */
export const KERBCAST_FLOWN_CRAFT_TOPIC = "kerbcast.flownCraft";

/**
 * The cameras whose record has nothing newer coming from its craft. Its value
 * must match `KerbcastManifest.RecordEndsTopic` in ../mod/KerbcastManifest.cs:
 * `topics.test.ts` asserts that.
 */
export const KERBCAST_RECORD_ENDS_TOPIC = "kerbcast.recordEnds";

/**
 * The prefix of the per-camera Topics, `kerbcast.lens.<flightId>`, which carry one
 * camera on another craft at the delay of the place it stands. Its value must
 * match `KerbcastLensSites.Prefix` in ../../mod/KerbcastLensSites.cs:
 * `topics.test.ts` asserts that.
 */
export const CAMERA_TOPIC_PREFIX = "kerbcast.lens.";

/**
 * The places command cameras can stand and how long their pictures take to
 * reach home. Its value must match `KerbcastManifest.CameraSitesTopic` in
 * ../mod/KerbcastManifest.cs: `topics.test.ts` asserts that.
 */
export const KERBCAST_CAMERA_SITES_TOPIC = "kerbcast.cameraSites";

/**
 * Each running camera network and the craft that could join one, as they
 * are now. Its value must match `KerbcastManifest.NetworksTopic` in
 * ../mod/KerbcastManifest.cs: `topics.test.ts` asserts that.
 */
export const KERBCAST_NETWORKS_TOPIC = "kerbcast.networks";

declare module "@ksp-gonogo/sitrep-sdk" {
  interface TopicPayloadMap {
    "kerbcast.available": boolean;
    "kerbcast.cameras": KerbcastCameraEntry[];
    "kerbcast.flownCraft": KerbcastFlownCraft;
    "kerbcast.craftKnowledge": KerbcastCraftKnowledgeEntry[];
    "kerbcast.networks": KerbcastNetworks;
    "kerbcast.recordEnds": KerbcastRecordEnd[];
    "kerbcast.cameraSites": KerbcastCameraSite[];
  }
}

registerUplinkTopic(KERBCAST_AVAILABLE_TOPIC);
registerUplinkTopic(KERBCAST_CAMERAS_TOPIC);
registerUplinkTopic(KERBCAST_CRAFT_KNOWLEDGE_TOPIC);
registerUplinkTopic(KERBCAST_FLOWN_CRAFT_TOPIC);
registerUplinkTopic(KERBCAST_NETWORKS_TOPIC);
registerUplinkTopic(KERBCAST_RECORD_ENDS_TOPIC);
registerUplinkTopic(KERBCAST_CAMERA_SITES_TOPIC);
registerDynamicTopicPrefix(CAMERA_TOPIC_PREFIX);

// The runtime half. The SDK's own generated unit map knows nothing about
// KerbcastCameraEntry, so it cannot hydrate kerbcast.cameras's nine
// Value<"deg"> fields (fieldOfView/panYaw/panPitch + their min/max pairs). This
// Uplink therefore feeds its own generated unit/shape entries into the SDK's
// runtime registry (see sitrep-sdk's units.ts doc comment on
// registerTopicUnits). Without it, every one of those nine fields arrives as a
// bare number at runtime while the TYPE still says Value<"deg">.
registerTopicUnits(
  KERBCAST_CAMERAS_TOPIC,
  GENERATED_TOPIC_UNITS[KERBCAST_CAMERAS_TOPIC] ?? {},
  GENERATED_TOPIC_SHAPES[KERBCAST_CAMERAS_TOPIC] ?? {},
  GENERATED_TOPIC_STATICS[KERBCAST_CAMERAS_TOPIC] ?? [],
  GENERATED_TOPIC_ENUMS[KERBCAST_CAMERAS_TOPIC] ?? {},
);

registerTopicUnits(
  KERBCAST_CRAFT_KNOWLEDGE_TOPIC,
  GENERATED_TOPIC_UNITS[KERBCAST_CRAFT_KNOWLEDGE_TOPIC] ?? {},
  GENERATED_TOPIC_SHAPES[KERBCAST_CRAFT_KNOWLEDGE_TOPIC] ?? {},
  GENERATED_TOPIC_STATICS[KERBCAST_CRAFT_KNOWLEDGE_TOPIC] ?? [],
  GENERATED_TOPIC_ENUMS[KERBCAST_CRAFT_KNOWLEDGE_TOPIC] ?? {},
);

registerTopicUnits(
  KERBCAST_FLOWN_CRAFT_TOPIC,
  GENERATED_TOPIC_UNITS[KERBCAST_FLOWN_CRAFT_TOPIC] ?? {},
  GENERATED_TOPIC_SHAPES[KERBCAST_FLOWN_CRAFT_TOPIC] ?? {},
  GENERATED_TOPIC_STATICS[KERBCAST_FLOWN_CRAFT_TOPIC] ?? [],
  GENERATED_TOPIC_ENUMS[KERBCAST_FLOWN_CRAFT_TOPIC] ?? {},
);

registerTopicUnits(
  KERBCAST_NETWORKS_TOPIC,
  GENERATED_TOPIC_UNITS[KERBCAST_NETWORKS_TOPIC] ?? {},
  GENERATED_TOPIC_SHAPES[KERBCAST_NETWORKS_TOPIC] ?? {},
  GENERATED_TOPIC_STATICS[KERBCAST_NETWORKS_TOPIC] ?? [],
  GENERATED_TOPIC_ENUMS[KERBCAST_NETWORKS_TOPIC] ?? {},
);

/* A network is a type of its own inside that payload, and its `behindSeconds` carries a unit only when the type is registered too. */
registerTypeUnits(
  "KerbcastNetwork",
  GENERATED_TYPE_UNITS.KerbcastNetwork ?? {},
  GENERATED_TYPE_SHAPES.KerbcastNetwork ?? {},
);

registerTopicUnits(
  KERBCAST_RECORD_ENDS_TOPIC,
  GENERATED_TOPIC_UNITS[KERBCAST_RECORD_ENDS_TOPIC] ?? {},
  GENERATED_TOPIC_SHAPES[KERBCAST_RECORD_ENDS_TOPIC] ?? {},
  GENERATED_TOPIC_STATICS[KERBCAST_RECORD_ENDS_TOPIC] ?? [],
  GENERATED_TOPIC_ENUMS[KERBCAST_RECORD_ENDS_TOPIC] ?? {},
);

registerTopicUnits(
  KERBCAST_CAMERA_SITES_TOPIC,
  GENERATED_TOPIC_UNITS[KERBCAST_CAMERA_SITES_TOPIC] ?? {},
  GENERATED_TOPIC_SHAPES[KERBCAST_CAMERA_SITES_TOPIC] ?? {},
  GENERATED_TOPIC_STATICS[KERBCAST_CAMERA_SITES_TOPIC] ?? [],
  GENERATED_TOPIC_ENUMS[KERBCAST_CAMERA_SITES_TOPIC] ?? {},
);

for (const [enumName, members] of Object.entries(GENERATED_ENUM_MEMBERS)) {
  registerEnumMembers(enumName, members);
}

/**
 * A compile-time invariant, checked by `pnpm build` and `pnpm typecheck`: it
 * proves the augmentation above is in-program and resolves the Topic to its real
 * payload type, rather than the `unknown` a missing augmentation would leave
 * behind.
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
export type _ResolvesKerbcastAvailable = Expect<
  Equal<TopicPayload<"kerbcast.available">, boolean>
>;
export type _ResolvesKerbcastCameras = Expect<
  Equal<TopicPayload<"kerbcast.cameras">, KerbcastCameraEntry[]>
>;
export type _ResolvesKerbcastCraftKnowledge = Expect<
  Equal<
    TopicPayload<"kerbcast.craftKnowledge">,
    KerbcastCraftKnowledgeEntry[]
  >
>;
export type _ResolvesKerbcastNetworks = Expect<
  Equal<TopicPayload<"kerbcast.networks">, KerbcastNetworks>
>;
export type _ResolvesKerbcastRecordEnds = Expect<
  Equal<TopicPayload<"kerbcast.recordEnds">, KerbcastRecordEnd[]>
>;
export type _ResolvesKerbcastCameraSites = Expect<
  Equal<TopicPayload<"kerbcast.cameraSites">, KerbcastCameraSite[]>
>;
