import {
  registerAugment,
  useProcessor,
  useTelemetry,
} from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf, Stack, Text, useWidgetScope } from "@ksp-gonogo/ui-kit";
import { useMemo } from "react";
import { buildLedger, type LedgerPart } from "../ecosystem.js";
import { LedgerBody, LedgerReadingContext } from "../ShipSystems/index.js";
import { SHIP_SYSTEMS } from "../processor.js";
import { KERBALISM } from "../uplink.js";

const ELECTRIC_CHARGE = "ElectricCharge";

/**
 * Kerbalism's own electric-charge ledger under Power Systems: the processes,
 * crew rules and parts producing or drawing it, the net rate Kerbalism
 * reports, and what is left over. Drawn only while Power Systems is showing electric charge, and
 * only once Kerbalism has reported either a rate or a process for the craft.
 * Used by the Power Systems widget.
 */
function PowerFeed() {
  const scope = useWidgetScope("power-systems");
  const shipReading = useProcessor(SHIP_SYSTEMS);
  const ship =
    shipReading?.state === "observed" || shipReading?.state === "held"
      ? shipReading.value
      : undefined;
  const partsReading = useTelemetry("vessel.parts");
  const parts =
    partsReading.state === "observed" || partsReading.state === "held"
      ? partsReading.value.parts
      : undefined;
  const ledgerParts = useMemo<LedgerPart[]>(() => {
    const out: LedgerPart[] = [];
    for (const part of parts ?? []) {
      const rate = magnitudeOf(part.resources[ELECTRIC_CHARGE]?.flow) ?? 0;
      const flightId = Number(part.id);
      if (rate !== 0 && Number.isFinite(flightId)) {
        out.push({
          flightId,
          title: part.title ?? part.name,
          ratePerSecond: rate,
        });
      }
    }
    return out;
  }, [parts]);
  const ledger = useMemo(
    () =>
      ship
        ? buildLedger({
            resource: ELECTRIC_CHARGE,
            profile: ship.profile,
            lifeSupport: ship.lifeSupport,
            crew: ship.crew,
            parts: ledgerParts,
          })
        : undefined,
    [ship, ledgerParts],
  );
  if (scope?.resource !== ELECTRIC_CHARGE || !ledger) return null;
  if (ledger.terms.length === 0 && ledger.reportedNet === undefined) {
    return null;
  }
  return (
    <LedgerReadingContext.Provider value={shipReading}>
      <Stack>
        <Text level="muted" size="xs">
          KERBALISM
        </Text>
        <LedgerBody ledger={ledger} />
      </Stack>
    </LedgerReadingContext.Provider>
  );
}

registerAugment({
  id: "power-systems-kerbalism",
  augments: "power-systems.sections",
  component: PowerFeed,
  owner: KERBALISM,
});

export { PowerFeed };
