/**
 * The unit this Uplink brings with it, declared to the type system and registered
 * with the runtime. The catalog has no symbol for the Stefan-Boltzmann constant, so
 * without the registration its figure would arrive as a bare number.
 */
import { registerUnit } from "@ksp-gonogo/sitrep-sdk";

declare module "@ksp-gonogo/sitrep-sdk" {
  interface UnitDeclarations {
    "W/m²/K⁴": {
      kind: "radiantExitancePerTemperature";
      dim: { readonly kg: 1; readonly s: -3; readonly K: -4 };
      ratio: 1;
    };
  }
}

/** Every unit symbol this Uplink declares. */
export const REALANTENNAS_UNIT_SYMBOLS = ["W/m²/K⁴"] as const;

registerUnit({
  symbol: "W/m²/K⁴",
  kind: "radiantExitancePerTemperature",
  dimension: { kg: 1, s: -3, K: -4 },
  ratio: 1,
});
