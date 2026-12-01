import { registerAugment, registerPredictionModel } from "@ksp-gonogo/sitrep-sdk";
import { KERBALISM } from "../uplink.js";
import { buildSuppliesModel, KERBALISM_PLAN_MODEL, SCANSAT_AVAILABLE } from "./model.js";
import { SuppliesSection } from "./section.js";
import "./steps";

registerPredictionModel({
  id: KERBALISM_PLAN_MODEL,
  requires: "kerbalism",
  owner: KERBALISM,
  deps: [
    "kerbalism.profile",
    "editor.parts",
    "kerbalism.editorPlan",
    "editor.physics",
    "vessel.parts",
    "kerbalism.crew",
    "kerbalism.transmission",
    /* Another Uplink's Topic, which this one's types do not name. */
    SCANSAT_AVAILABLE as "kerbalism.transmission",
  ],
  build: buildSuppliesModel,
});

registerAugment({
  id: "kerbalism.pane.planning.supplies",
  augments: "mode-sections.planning",
  label: "Supplies",
  component: SuppliesSection,
});
