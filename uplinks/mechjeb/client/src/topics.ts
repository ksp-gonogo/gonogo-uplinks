// The MechJeb Uplink's Topics, registered in both halves: a `declare module`
// augmentation so `useTelemetry("mechjeb.editorAscent")` resolves its payload
// type, and the runtime registry plus this slice's unit and shape maps so the
// quantities decode as `Value`s. `index.ts` re-exports this module so the
// augmentation reaches the emitted `dist/index.d.ts`.
import {
  registerEnumMembers,
  registerTopicUnits,
  registerTypeUnits,
  registerUplinkTopic,
  type TopicPayload,
} from "@ksp-gonogo/sitrep-sdk";
import type { MechJebEditorAscent } from "./__generated__/contract.js";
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

/** MechJeb's ascent settings for the craft in the vehicle editor. Must match `MechJebChannels.EditorAscentTopic`. */
export const MECHJEB_EDITOR_ASCENT_TOPIC = "mechjeb.editorAscent";

declare module "@ksp-gonogo/sitrep-sdk" {
  interface TopicPayloadMap {
    "mechjeb.editorAscent": MechJebEditorAscent;
  }
}

registerUplinkTopic(MECHJEB_EDITOR_ASCENT_TOPIC);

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
 * A compile-time invariant: the augmentation above is in-program and resolves
 * the Topic to its real payload type rather than `unknown`. Type-only, so it is
 * erased at runtime.
 */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;
export type _ResolvesMechJebEditorAscent = Expect<
  Equal<TopicPayload<"mechjeb.editorAscent">, MechJebEditorAscent>
>;
