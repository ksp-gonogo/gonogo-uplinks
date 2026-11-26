import {
  magnitudeOf,
  type PlanningSlotProps,
  type Reading,
  registerAugment,
  useTelemetry,
} from "@ksp-gonogo/sitrep-sdk";
import { Badge } from "@ksp-gonogo/ui-kit";
import { useSyncExternalStore } from "react";
import "../topics.js";
import {
  craftOfScene,
  type HeldCraft,
  onCraftChange,
  rememberedCraft,
} from "../Planning/scanners.js";
import { scannerDevices } from "../Planning/deviceId.js";
import { deviceStateAt, scanSpanAt, scanSpansOf } from "../Planning/scanSpans.js";
import { inLight } from "../PredictedCoverage/accumulate.js";
import { SCANSAT } from "../uplink.js";
import { type BadgeScanner, lightFor, positionAt, scanBadge } from "./rule.js";

/** The value of a reading that has one: observed or held, nothing otherwise. */
const valueOf = <T,>(reading: { state: string; value?: unknown } | undefined): T | undefined =>
  reading?.state === "observed" || reading?.state === "held"
    ? (reading.value as T)
    : undefined;

/** The scene a `spaceCenter.scene` reading names, if it has a value. */
const sceneName = (reading: { state: string; value?: unknown } | undefined) =>
  valueOf<{ scene?: unknown }>(reading)?.scene;

/** What the badge reads: the craft's scanners, and whether the craft is in the light. */
function useScanBadgeInputs(): {
  craft: HeldCraft | undefined;
  /** The craft the Topics name, and nothing a plan remembered. */
  liveCraft: HeldCraft | undefined;
  live: boolean;
  altitude: number | undefined;
  flight: ReturnType<typeof useTelemetry<"vessel.flight">>;
  held: Reading<unknown> | undefined;
} {
  const scene = useTelemetry("spaceCenter.scene");
  const editor = useTelemetry("scansat.editor.scanners");
  const vessel = useTelemetry("scansat.vessel.scanners");
  const flight = useTelemetry("vessel.flight");
  /* A planning screen answers no Topic about the game's own craft, so the plan reads the scanners itself and the Planning badge takes them from there. */
  const planned = useSyncExternalStore(onCraftChange, rememberedCraft);
  const live = craftOfScene({
    "spaceCenter.scene": valueOf(scene),
    "scansat.editor.scanners": valueOf(editor),
    "scansat.vessel.scanners": valueOf(vessel),
  });
  const reading = flight.altitudeAsl;
  /* The verdict is about now: the modelled height where one is on offer, else a current observation. */
  const altitude =
    magnitudeOf(
      reading.reckoning.status === "available"
        ? reading.reckoning.modelled
        : reading.state === "observed"
          ? reading.value
          : undefined,
    ) ?? undefined;
  /* The verdict rests on the scanners' reading and on the height; either one held makes it held. */
  const scanners = scene.state === "held" ? scene : sceneName(scene) === "Editor" ? editor : vessel;
  const held = [scanners, flight.altitudeAsl].find((r) => r.state === "held");
  return { craft: live ?? planned, liveCraft: live, live: live !== undefined, altitude, flight, held };
}

/** The badge for a craft's scanners, drawn from a verdict. */
function show(
  craft: HeldCraft | undefined,
  live: boolean,
  altitude: number | undefined,
  litNow: boolean | undefined,
  scanType?: number,
  /** What the plan says of each scanner's device at the cursor, in the craft's order of scanners. Absent outside Planning. */
  states?: readonly (ReturnType<typeof deviceStateAt>)[],
  held?: Reading<unknown>,
) {
  const daylightCheck = craft?.daylightCheck ?? true;
  const scanners: BadgeScanner[] = (craft?.scanners ?? [])
    .map((s, i) => ({ s, state: states?.[i] }))
    .filter(({ s }) => scanType === undefined || (s.types & scanType) !== 0)
    .map(({ s, state }) => {
    const lit = lightFor(s.requireLight, daylightCheck, litNow ?? (live ? s.lit : undefined));
    return {
      minAlt: s.minAlt,
      maxAlt: s.maxAlt,
      ...(live && s.scanning !== undefined ? { scanning: s.scanning } : {}),
      ...(state === "off" ? { scanning: false } : {}),
      ...(state === "unknown" ? { unknown: true as const } : {}),
      ...(lit !== undefined ? { lit } : {}),
    };
  });
  const verdict = scanBadge(scanners, altitude);
  if (!verdict) return null;
  return (
    <Badge size="sm" tone={verdict.tone} held={held}>
      {verdict.label}
    </Badge>
  );
}

/**
 * What the craft's scanners can do at the height it is at, as a badge in the
 * Ground Track's panel header: IMAGING, TOO LOW, TOO HIGH, NO LIGHT and the cases
 * for several scanners. Drawn only for a craft that has scanners. The light is
 * what the mod reports for a craft in flight, by SCANsat's own darkness rule.
 */
export function ScanBadge() {
  const { liveCraft, live, altitude, held } = useScanBadgeInputs();
  return show(liveCraft, live, altitude, undefined, undefined, undefined, held);
}

/**
 * The same badge in Planning: the height is the plan's at the Timeline's
 * cursor, the scanners are the ones a scan step has on at that instant, and the
 * light is worked out from where the plan puts the craft and the sun then.
 * Outside a scan step the plan has no scanner on, so the badge says nothing.
 */
export function ScanBadgePlanning({ plan }: PlanningSlotProps<"ground-track.actions">) {
  const { craft, live, altitude, flight, held } = useScanBadgeInputs();
  /* The instant the modelled height is for is the Timeline's cursor. The craft is where the plan's main run has it then, and the sun is where the plan has it. */
  const reading = flight.altitudeAsl.reckoning;
  let litNow: boolean | undefined;
  let scanning: ReturnType<typeof scanSpanAt>;
  let states: (ReturnType<typeof deviceStateAt>)[] | undefined;
  if (reading.status === "available") {
    const ut = Number(magnitudeOf(reading.atUt) ?? Number.NaN);
    scanning = scanSpanAt(scanSpansOf(plan.steps), ut);
    /* The plan's heaviest run has each scanner on, off or not known at the cursor. */
    const main = plan.runs.reduce<(typeof plan.runs)[number] | undefined>(
      (best, run) => (!best || run.weight > best.weight ? run : best),
      undefined,
    );
    const ids = scannerDevices(craft?.scanners ?? []);
    states = ids.map((id) => deviceStateAt(main?.devices, id, ut));
    const there = positionAt(plan.runs, ut);
    const sun = plan.subsolarAt(ut);
    if (there && sun) litNow = inLight(there.latitude, there.longitude, sun);
  }
  if (!scanning) return null;
  return show(craft, live, altitude, litNow, scanning.bit, states, held);
}

registerAugment({
  id: "scansat-scan-badge",
  augments: "ground-track.actions",
  requires: "scansat",
  component: ScanBadge,
  planning: ScanBadgePlanning,
  owner: SCANSAT,
});
