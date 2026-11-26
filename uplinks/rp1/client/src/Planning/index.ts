import { registerPredictionModel } from "@ksp-gonogo/sitrep-sdk";
import { buildAvionicsModel, RP1_AVIONICS_MODEL } from "./model.js";

registerPredictionModel({
  id: RP1_AVIONICS_MODEL,
  requires: "rp1",
  deps: ["rp1.editorAvionics"],
  build: buildAvionicsModel,
});
