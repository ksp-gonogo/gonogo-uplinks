import { type Screen, useTelemetryClientOptional } from "@ksp-gonogo/sitrep-sdk";
import { type ReactNode, useEffect } from "react";
import { KOS } from "../uplink.js";
import { holdEditorLoadout } from "./optionSources.js";

/** Holds the craft's CPUs on the screen's stream while the game is in the VAB or SPH, for the kOS script step's card. */
function KosPlanLoadout({ children }: { screen: Screen; children: ReactNode }) {
  const client = useTelemetryClientOptional();
  useEffect(() => (client ? holdEditorLoadout(client) : undefined), [client]);
  return children;
}

KOS.registerRootProvider({
  id: "plan-loadout",
  Provider: KosPlanLoadout,
});
