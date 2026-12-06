// The aero.* Topic registrations, both halves.
//
//   TYPE: a `declare module "@ksp-gonogo/sitrep-sdk"` augmentation adds each
//   Topic to `TopicPayloadMap`, so `useTelemetry("aero.state")` resolves to
//   `AeroState` in any program that statically imports this module.
//
//   RUNTIME: `registerUplinkTopic` feeds the SDK's runtime registry, so
//   `isTopicId` and the replay recorder know these strings without the SDK ever
//   naming one, and `registerTopicUnits` feeds the decode-time unit lookup that
//   turns a bare number on the wire into the `Value<>` the type promises.
//
// `aero.available` is a bare JSON boolean with no payload type, so it never
// flows through codegen and is declared by hand here, same as every other
// Domain presence gate.
import {
  type TopicPayload,
  registerUplinkTopic,
  registerEnumMembers,
  registerTopicUnits,
  registerTypeUnits,
} from "@ksp-gonogo/sitrep-sdk";
import type {
  AeroEditorTables,
  AeroFlightTables,
  AeroState,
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
// Side-effect import, and load-bearing rather than tidiness: the unit maps below
// name `kg/m²` and `W/kg`, and `wrapTopicPayload` skips a field whose token has
// no model entry. Without this a widget imported on its own decodes those two
// fields as bare numbers and renders them as absent.
import "./units.js";

/**
 * A full-fidelity aerodynamics model is installed and readable. Its value must
 * match `FerramAerospaceResearchUplink.AvailableTopic`.
 */
export const AERO_AVAILABLE_TOPIC = "aero.available";

/**
 * FAR's editor simulator can build the tables Planning flies a craft by. False
 * under a FAR whose simulator lacks the members the build drives, such as 0.16.1.2.
 * Its value must match `FerramAerospaceResearchUplink.TablesAvailableTopic`.
 */
export const AERO_TABLES_AVAILABLE_TOPIC = "aero.tables.available";

/**
 * The active vessel's aerodynamic state. Absent rather than zeroed on a vessel
 * the model holds no reading for, which is every craft in a scene it does not
 * run in.
 */
export const AERO_STATE_TOPIC = "aero.state";

/** FAR's sampled aerodynamics for the craft open in the editor, per arrangement of parts. */
export const AERO_EDITOR_TABLES_TOPIC = "aero.editorTables";

/** FAR's sampled aerodynamics for the flying vessel, as it is arranged now. */
export const AERO_FLIGHT_TABLES_TOPIC = "aero.flightTables";

declare module "@ksp-gonogo/sitrep-sdk" {
  interface TopicPayloadMap {
    "aero.available": boolean;
    "aero.tables.available": boolean;
    "aero.state": AeroState;
    "aero.editorTables": AeroEditorTables;
    "aero.flightTables": AeroFlightTables;
  }
}

registerUplinkTopic(AERO_AVAILABLE_TOPIC);
registerUplinkTopic(AERO_TABLES_AVAILABLE_TOPIC);
registerUplinkTopic(AERO_STATE_TOPIC);
registerUplinkTopic(AERO_EDITOR_TABLES_TOPIC);
registerUplinkTopic(AERO_FLIGHT_TABLES_TOPIC);

// Driven by looping the generated maps rather than naming each entry, so a
// Topic added to this Uplink's contract later needs no new call site. Both
// registries: the topic-keyed one covers a payload's own fields, and the
// type-keyed one is what a nested shape resolves through.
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
 * A compile-time invariant checked by `pnpm build` and `pnpm typecheck`: it
 * proves the augmentation above is in-program and resolves each Topic to its
 * real payload type rather than the `unknown` a missing augmentation leaves
 * behind. The per-Uplink half of the SDK's own assertion, devolved here because
 * the SDK cannot see this augmenting module.
 */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;
export type _ResolvesAeroAvailable = Expect<
  Equal<TopicPayload<"aero.available">, boolean>
>;
export type _ResolvesAeroTablesAvailable = Expect<
  Equal<TopicPayload<"aero.tables.available">, boolean>
>;
export type _ResolvesAeroState = Expect<
  Equal<TopicPayload<"aero.state">, AeroState>
>;
