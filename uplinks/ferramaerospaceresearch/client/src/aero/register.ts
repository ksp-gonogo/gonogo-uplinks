import { registerAeroModel, type TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import { FAR_AERO_ID, farInputFrom } from "./input.js";

/*
 * Gated on its own availability topic, not the Uplink's: a FAR whose editor
 * simulator cannot build the tables (0.16.1.2) still gives the flight readings
 * but gives Planning nothing to fly by, so Planning says there is no model for
 * the craft instead of waiting for tables that cannot come.
 */
registerAeroModel({
  id: FAR_AERO_ID,
  requires: "aero.tables",
  module: { export: "far" },
  deps: ["aero.editorTables", "editor.parts"],
  data: (topics) =>
    farInputFrom(
      topics["aero.editorTables"] as TopicPayload<"aero.editorTables"> | undefined,
      topics["editor.parts"] as TopicPayload<"editor.parts"> | undefined,
    ),
});
