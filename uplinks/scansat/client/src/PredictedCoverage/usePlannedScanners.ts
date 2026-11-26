import { getActiveTelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  type HeldCraft,
  onCraftChange,
  rememberedCraft,
} from "../Planning/scanners.js";
import { scannerDevices } from "../Planning/deviceId.js";
import { GRID_HEIGHT, GRID_WIDTH } from "../Planning/scanModel.js";
import {
  type HeatScanner,
  PUBLISHED_SCAN_TYPES,
  type SaveCoverage,
} from "./accumulate.js";

/** Every scan type's bit, which the save's coverage is read for one at a time. The mod publishes a mask for six of the nine, none for the visual types or anomaly detail. */
const TYPES = PUBLISHED_SCAN_TYPES;

/** What the plan's heat needs of the craft and of the save, read from the game. */
export interface PlannedScanners {
  /** The craft's scanners, or `undefined` before the game has stated them. */
  craft: HeldCraft | undefined;
  scanners: HeatScanner[];
  /** What the save holds of each scan type: one with no entry is not known. */
  coverage: SaveCoverage;
}

/**
 * What the save holds of `bodyName` by scan type, one byte a cell. Read off the
 * stream client itself, as the planner reads it, because a screen that is
 * planning answers a Topic about the game only for what the plan models.
 */
function useSavedCoverage(bodyName: string | undefined): SaveCoverage {
  const [held, setHeld] = useState<SaveCoverage>({});
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setHeld({});
    if (!bodyName) return;
    const client = getActiveTelemetryClient();
    if (!client) {
      /* The stream client is mounted by the app after its first paint, so ask again shortly. */
      const again = setTimeout(() => setRetry((n) => n + 1), 250);
      return () => clearTimeout(again);
    }
    /* The save's own plane answers where SCANsat has no controller, such as the editor, and the live mask elsewhere. */
    const stops = TYPES.flatMap((type) =>
      ["saved", "mask"].map((family) =>
        client.subscribe(`scansat.${family}.${bodyName}.${type}`, (payload) => {
          const bits = (payload as { bits?: unknown } | null)?.bits;
          if (typeof bits !== "string") return;
          const text = atob(bits);
          const bytes = new Uint8Array(text.length);
          for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
          const cells = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
          for (let c = 0; c < cells.length; c++)
            cells[c] = ((bytes[c >> 3] ?? 0) >> (7 - (c & 7))) & 1;
          setHeld((was) => ({ ...was, [type]: cells }));
        }),
      ),
    );
    return () => {
      for (const stop of stops) stop();
    };
  }, [bodyName, retry]);
  return held;
}

/**
 * The craft's scanners as the scene gives them, and the save's coverage by
 * scan type for `bodyName`. A type the save has not published, or one the game
 * reports as having no SCANsat, is left out of `coverage` so it reads as not
 * known.
 */
export function usePlannedScanners(bodyName: string | undefined): PlannedScanners {
  /* The planner reads the craft's scanners from the game, and the game answers a Topic about a craft to the plan alone while planning, so the craft is the one the planner last read. */
  const craft = useSyncExternalStore(onCraftChange, rememberedCraft);
  const coverage = useSavedCoverage(bodyName);
  const scanners = useMemo<HeatScanner[]>(
    () => {
      const devices = scannerDevices(craft?.scanners ?? []);
      return (craft?.scanners ?? []).map((s, i) => ({
        id: s.partId,
        device: devices[i],
        types: s.types,
        fov: s.fov,
        minAlt: s.minAlt,
        maxAlt: s.maxAlt,
        bestAlt: s.bestAlt,
        requireLight: s.requireLight,
        partTitle: s.partTitle,
      }));
    },
    [craft],
  );
  return { craft, scanners, coverage };
}
