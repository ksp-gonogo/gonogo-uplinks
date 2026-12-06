import type { TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import type { FarTablesWire } from "./tableData.js";

/** The `aerodynamics` id the mod publishes while FAR flies the game. */
export const FAR_AERO_ID = "far";

const KPA_PER_ATM = 101.325;

/** Whole millimetres, rounded as the mod rounds them. */
const mm = (metres: number): string => String(Math.floor(metres * 1000 + 0.5) || 0);

/**
 * The key the mod builds for a craft from `editor.parts`: each part by id in
 * ordinal order, as `id@x,y,z` in whole millimetres, joined with `;`.
 */
export function craftKeyOf(parts: TopicPayload<"editor.parts">): string {
  return [...parts.parts]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(
      (p) =>
        `${p.id}@${mm(Number(p.position.x))},${mm(Number(p.position.y))},${mm(Number(p.position.z))}`,
    )
    .join(";");
}

const vec = (v: { x: unknown; y: unknown; z: unknown }) => ({
  x: Number(v.x),
  y: Number(v.y),
  z: Number(v.z),
});

/**
 * The plain data the model flies a craft by, or `null` while the tables are
 * absent or are for another arrangement of the craft than the editor has now.
 * Plain numbers, because the worker that flies the craft receives a structured
 * copy that has no unit methods.
 */
export function farInputFrom(
  tables: TopicPayload<"aero.editorTables"> | null | undefined,
  parts: TopicPayload<"editor.parts"> | undefined,
): { value: FarTablesWire } | null {
  if (!tables || !parts || tables.craftKey !== craftKeyOf(parts)) return null;
  return {
    value: {
      craftKey: tables.craftKey,
      farVersion: tables.farVersion,
      adiabaticIndex: Number(tables.adiabaticIndex),
      tables: tables.tables.map((t) => ({
        partIds: [...t.partIds],
        referencePoint: vec(t.referencePoint),
        noseAxis: vec(t.noseAxis),
        rightAxis: vec(t.rightAxis),
        upAxis: vec(t.upAxis),
        machAxis: t.machAxis.map(Number),
        angleOfAttackAxis: t.angleOfAttackAxis.map(Number),
        sideslipAxis: t.sideslipAxis.map(Number),
        commandAxis: t.commandAxis.map(Number),
        densityAxis: t.densityAxis.map(Number),
        base: t.base,
        pitch: t.pitch,
        densityIncrement: t.densityIncrement,
        holdOutError: Number(t.holdOutError),
      })),
      parachutes: tables.parachutes.map((c) => ({
        partId: c.partId,
        minPressure: Number(c.minPressure) / KPA_PER_ATM,
        deployAltitude: Number(c.deployAltitude),
        semiDeployedArea:
          c.preDeployedArea == null ? null : Number(c.preDeployedArea),
        deployedArea: c.deployedArea == null ? null : Number(c.deployedArea),
      })),
    },
  };
}
