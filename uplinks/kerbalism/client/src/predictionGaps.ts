import {
  type PredictionModelDefinition,
  registerPredictionModel,
} from "@ksp-gonogo/sitrep-sdk";
import { KERBALISM } from "./uplink.js";

/*
 * `kerbalism.reliability` is published only while Kerbalism is breaking parts
 * in this save, so its absence is the normal state and not missing data. The
 * model is then an empty one rather than null, which the prediction would
 * name as an Uplink with nothing to read.
 */
export const kerbalismFailures: PredictionModelDefinition<
  readonly ["kerbalism.reliability"]
> = {
  id: "kerbalism.failures",
  requires: "kerbalism",
  owner: KERBALISM,
  deps: ["kerbalism.reliability"],
  build: ({ "kerbalism.reliability": reliability }) =>
    reliability
      ? {
          id: "kerbalism.failures",
          gaps: [
            {
              id: "random-failures",
              label: "Random failures are not modelled",
            },
          ],
        }
      : { id: "kerbalism.failures" },
};

registerPredictionModel(kerbalismFailures);
