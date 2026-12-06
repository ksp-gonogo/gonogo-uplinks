import {
  registerAugment,
  type TopicPayload,
  useTelemetry,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import {
  type ChartSeries,
  DataLine,
  DataLineGroup,
  EmptyState,
  Stack,
  Text,
  UnframedGraph,
  Unit,
} from "@ksp-gonogo/ui-kit";
/* Registers this Uplink's Topics and their units with the SDK, so the section can read them whichever entry point loaded it. */
import "../topics.js";
import { far } from "../aero/farModel.js";
import { farInputFrom, farInputWithin } from "../aero/input.js";
import { type FarTable, tablesOf } from "../aero/tableData.js";
import { lastValue } from "../lastValue.js";
import { againstAngle, againstMach, type Curve } from "./curves.js";

/** The angles of attack the curves are drawn over, in degrees: past stall on the high side, a little inverted on the low. */
const ANGLE_FROM = -30;
const ANGLE_TO = 60;
/** The highest Mach number the curves are drawn to. */
const MACH_TO = 5;
const CHART_HEIGHT_PX = 130;
const GUTTER_PX = 56;

const LIFT_COLOUR = "var(--color-data-1, #4aa3ff)";
const DRAG_COLOUR = "var(--color-data-4, #ff9f4a)";
const MOMENT_COLOUR = "var(--color-data-2, #8ae68a)";
const MARK_COLOUR = "var(--color-text-muted, #9a9a9a)";

/** Degrees from a field that arrives as a quantity once this client's SDK knows its unit, and as a bare number before. */
function degreesOf(reading: unknown): number | undefined {
  if (typeof reading === "number") return reading;
  if (reading !== null && typeof reading === "object" && "magnitude" in reading)
    return Number((reading as { magnitude: unknown }).magnitude);
  return undefined;
}

const line = (
  id: string,
  label: string,
  color: string,
  x: number[],
  y: number[],
): ChartSeries => ({
  id,
  label,
  axis: "primary",
  color,
  data: { x, y },
});

/** A vertical line at the cursor's own place on the axis, from the least to the greatest of what is drawn. */
function mark(at: number, lows: number[], highs: number[]): ChartSeries {
  const lo = Math.min(...lows);
  const hi = Math.max(...highs);
  return {
    id: "cursor",
    label: "Timeline cursor",
    axis: "primary",
    color: MARK_COLOUR,
    dashed: true,
    data: { x: [at, at], y: [lo, hi] },
  };
}

function Chart({
  caption,
  curve,
  keys,
  at,
  yUnit,
  xUnit,
  label,
}: {
  caption: string;
  curve: Curve;
  keys: { key: "lift" | "drag" | "moment"; label: string; color: string }[];
  /** Where the Timeline cursor sits on the axis, or `undefined` when the flight gives no place. */
  at: number | undefined;
  yUnit: string;
  /** The unit the x ticks are in, or `undefined` for Mach number, which has none. */
  xUnit: string | undefined;
  label: string;
}) {
  const lines = keys.map((k) =>
    line(k.key, k.label, k.color, curve.x, curve[k.key]),
  );
  const all = keys.flatMap((k) => curve[k.key]);
  const lo = Math.min(0, ...all);
  const hi = Math.max(0, ...all);
  const pad = (hi - lo) * 0.08 || 1;
  const series =
    at !== undefined && at >= curve.x[0] && at <= curve.x[curve.x.length - 1]
      ? [
          ...lines,
          mark(
            at,
            keys.map(() => lo - pad),
            keys.map(() => hi + pad),
          ),
        ]
      : lines;
  return (
    <Stack gap="related-dense">
      <Text size="sm" level="muted">
        {caption}
      </Text>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {keys.map((k) => (
          <span key={k.key} style={{ color: k.color, fontSize: 12 }}>
            {"\u2014 "}
            {k.label}
          </span>
        ))}
        {at !== undefined ? (
          <span style={{ color: MARK_COLOUR, fontSize: 12 }}>
            {"- - Timeline cursor"}
          </span>
        ) : null}
      </div>
      <div style={{ height: CHART_HEIGHT_PX, width: "100%" }}>
        <UnframedGraph
          series={series}
          xKind="value"
          xDomain={[curve.x[0], curve.x[curve.x.length - 1]]}
          xUnit={xUnit}
          xTickFormat={xUnit === undefined ? (v: number) => String(v) : undefined}
          yDomainPrimary={[lo - pad, hi + pad]}
          yUnit={yUnit}
          yAxisLabel={yUnit}
          chrome="bare"
          legend="none"
          crosshair={false}
          yGutter={GUTTER_PX}
          height={CHART_HEIGHT_PX}
          aria-label={label}
        />
      </div>
    </Stack>
  );
}

const LIFT_DRAG = [
  { key: "lift" as const, label: "Lift", color: LIFT_COLOUR },
  { key: "drag" as const, label: "Drag", color: DRAG_COLOUR },
];
const MOMENT = [
  { key: "moment" as const, label: "Pitching moment", color: MOMENT_COLOUR },
];

/** The table for the stage configuration the Timeline cursor is in, found by how many parts the craft has there. */
export function tableAt(
  tables: readonly FarTable[],
  partCount: number | undefined,
): FarTable | undefined {
  if (partCount === undefined) return tables[0];
  return tables.find((t) => t.wire.partIds.length === partCount);
}

/** The air the craft is in at the cursor: its density and the speed of sound, with sea-level figures where the flight gives none. */
export interface Air {
  density: number;
  soundSpeed: number;
}

/** The dynamic pressure of the air at `mach`, in kPa. */
export const pressureAt = (air: Air, mach: number): number =>
  (0.5 * air.density * (mach * air.soundSpeed) ** 2) / 1000;

/**
 * A curve scaled from per-unit-of-dynamic-pressure figures to forces in kN and a
 * moment in kN·m, at the dynamic pressure `q` gives for each point of the axis.
 */
export function inKilonewtons(curve: Curve, q: (x: number) => number): Curve {
  const at = (v: number[]) => v.map((y, i) => y * q(curve.x[i]));
  return {
    x: curve.x,
    lift: at(curve.lift),
    drag: at(curve.drag),
    moment: at(curve.moment),
  };
}

/**
 * Lift, drag and moment against angle of attack at the cursor's Mach number, in
 * kN and kN·m in `air` or over dynamic pressure without it. Below the table's
 * lowest Mach number the coefficients are read at that lowest one, and the
 * pressure is still the cursor's own.
 */
export function forcesAgainstAngle(
  table: FarTable,
  mach: number | undefined,
  air: Air | undefined,
): Curve {
  const readAt = Math.max(mach ?? 0, table.wire.machAxis[0] as number);
  const raw = againstAngle(table, readAt, ANGLE_FROM, ANGLE_TO);
  return air ? inKilonewtons(raw, () => pressureAt(air, mach ?? readAt)) : raw;
}

/**
 * The Aerodynamics section of the Planning pane for a craft FAR flies: the model
 * and its limits, and the craft's lift, drag and pitching moment against angle of
 * attack and against Mach number, from the table FAR gave, in the editor or in
 * flight, for the stage the Timeline cursor is in, with the cursor's own place marked on each.
 * The forces are in kN and the moment in kN·m about the table's reference point,
 * in the air the craft is in at the cursor. Useful for reading why a predicted
 * flight pitches or slows as it does. Shown in the Planning pane beside the Flight
 * Plan section, only while FAR is running.
 */
export function PlanningAerodynamics() {
  const editorTables = lastValue(useTelemetry("aero.editorTables"));
  const editorParts = lastValue(useTelemetry("editor.parts"));
  const flightTables = lastValue(useTelemetry("aero.flightTables"));
  const vesselParts = lastValue(useTelemetry("vessel.parts"));
  const structure = lastValue(useTelemetry("vessel.structure"));
  const flight = lastValue(useTelemetry("vessel.flight"));
  const attitude = lastValue(useTelemetry("vessel.attitude"));

  /* False under a FAR whose editor simulator cannot build the tables: nothing will come. */
  const canBuild = useTelemetry("aero.tables.available");
  if (canBuild.state === "observed" && canBuild.value === false)
    return <EmptyState>No aero model for this craft</EmptyState>;

  const parts = editorParts ?? vesselParts;
  const input = editorParts
    ? farInputFrom(
        editorTables as TopicPayload<"aero.editorTables"> | undefined,
        editorParts as TopicPayload<"editor.parts">,
      )
    : farInputWithin(
        flightTables as TopicPayload<"aero.flightTables"> | undefined,
        vesselParts as TopicPayload<"vessel.parts"> | undefined,
      );
  if (!input) return <EmptyState>Waiting for aero data</EmptyState>;
  const table = tableAt(tablesOf(input.value), structure?.partCount?.magnitude);
  if (!table) return <EmptyState>No table for this configuration</EmptyState>;

  const mach = flight?.mach.magnitude;
  /* The angle in the plane of the nose and the craft's up, nose-up positive, which a predicted flight carries from the simulation's own sample and a live vessel from the game; absent at rest. */
  const angle = degreesOf(
    (attitude as { angleOfAttack?: unknown } | undefined)?.angleOfAttack,
  );
  const speed = flight?.surfaceSpeed.magnitude;
  const density = flight?.atmDensity?.magnitude;
  /*
   * The cursor's air, when the craft is flying in some: a density, and a speed of sound
   * from its speed and Mach number. Dynamic pressure is half the density times the speed
   * squared, so each point of a chart is drawn flying at its own Mach number in that air.
   * Where the craft is at rest or the flight gives no air, the forces are left over
   * dynamic pressure, in the table's own m² and m³, rather than under an invented pressure.
   */
  const air: Air | undefined =
    density !== undefined &&
    density > 0 &&
    mach !== undefined &&
    mach > 0.05 &&
    speed !== undefined &&
    speed > 1
      ? { density, soundSpeed: speed / mach }
      : undefined;
  const byAngle = forcesAgainstAngle(table, mach, air);
  const rawByMach = againstMach(table, angle ?? 0, MACH_TO);
  const byMach = air
    ? inKilonewtons(rawByMach, (m) => pressureAt(air, m))
    : rawByMach;
  const force = air ? "kN" : "m²";
  const moment = air ? "kN·m" : "m³";
  const over = air ? "" : " over dynamic pressure";
  const atAir = air ? " at the cursor's altitude" : "";
  const caveats = far.gaps?.(
    (parts?.parts ?? []).map((p) => ({ id: p.id })) as never,
    input.value,
  );
  return (
    <Stack gap="related-compact">
      <DataLineGroup>
        <DataLine label="Model" aligned>
          FAR {input.value.farVersion}
        </DataLine>
        <DataLine label="Parts in this stage" aligned>
          {table.wire.partIds.length}
        </DataLine>
        {angle !== undefined ? (
          <DataLine label="Angle of attack at the cursor" aligned>
            <Unit value={value("°", angle)} decimals={1} />
          </DataLine>
        ) : null}
        {mach !== undefined ? (
          <DataLine label="Mach at the cursor" aligned>
            {mach.toFixed(2)}
          </DataLine>
        ) : null}
      </DataLineGroup>
      {caveats && caveats.length > 0 ? (
        <Stack gap="related-dense">
          {caveats.map((gap) => (
            <Text key={gap.id} size="sm" tone="caution">
              {gap.label}
            </Text>
          ))}
        </Stack>
      ) : null}
      <Chart
        caption={`Lift and drag${over} (${force}) against angle of attack (°)${air ? " at the cursor's Mach number and altitude" : ""}`}
        curve={byAngle}
        keys={LIFT_DRAG}
        at={angle}
        yUnit={force}
        xUnit="°"
        label="Lift and drag against angle of attack"
      />
      <Chart
        caption={`Pitching moment${over} (${moment}) against angle of attack (°)${air ? " at the cursor's Mach number and altitude" : ""}`}
        curve={byAngle}
        keys={MOMENT}
        at={angle}
        yUnit={moment}
        xUnit="°"
        label="Pitching moment against angle of attack"
      />
      <Chart
        caption={`Lift and drag${over} (${force}) against Mach number${atAir}`}
        curve={byMach}
        keys={LIFT_DRAG}
        at={mach}
        yUnit={force}
        xUnit={undefined}
        label="Lift and drag against Mach number"
      />
      <Chart
        caption={`Pitching moment${over} (${moment}) against Mach number${atAir}`}
        curve={byMach}
        keys={MOMENT}
        at={mach}
        yUnit={moment}
        xUnit={undefined}
        label="Pitching moment against Mach number"
      />
    </Stack>
  );
}

registerAugment({
  id: "aero.pane.planning.aerodynamics",
  augments: "mode-sections.planning",
  label: "Aerodynamics",
  requires: "aero",
  component: PlanningAerodynamics,
});
