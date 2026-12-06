import type { TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import type { FarTablesWire } from "./tableData.js";

/** The `aerodynamics` id the mod publishes while FAR flies the game. */
export const FAR_AERO_ID = "far";

const KPA_PER_ATM = 101.325;

/** Whole millimetres, rounded as the mod rounds them. */
const mm = (metres: number): string => String(Math.floor(metres * 1000 + 0.5) || 0);

/** A craft's parts as `editor.parts` and `vessel.parts` both list them. */
export type CraftParts = {
  parts: readonly Pick<
    TopicPayload<"vessel.parts">["parts"][number],
    "id" | "position"
  >[];
};

type Tables =
  | TopicPayload<"aero.editorTables">
  | TopicPayload<"aero.flightTables">;

const entriesOf = (parts: CraftParts): string[] =>
  [...parts.parts]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(
      (p) =>
        `${p.id}@${mm(Number(p.position.x))},${mm(Number(p.position.y))},${mm(Number(p.position.z))}`,
    );

/**
 * The key the mod builds for a craft from its parts: each part by id in ordinal
 * order, as `id@x,y,z` in whole millimetres, joined with `;`.
 */
export function craftKeyOf(parts: CraftParts): string {
  return entriesOf(parts).join(";");
}

/** Whether every one of these parts is on the craft the tables are for, where the tables have it. */
function isPartOf(parts: CraftParts, craftKey: string): boolean {
  const held = new Set(craftKey.split(";"));
  return parts.parts.length > 0 && entriesOf(parts).every((e) => held.has(e));
}

const vec = (v: { x: unknown; y: unknown; z: unknown }) => ({
  x: Number(v.x),
  y: Number(v.y),
  z: Number(v.z),
});

/**
 * The plain data the model flies a craft by, or `null` while the tables are
 * absent or are for another arrangement of the craft than these parts. Plain
 * numbers, because the worker that flies the craft receives a structured copy
 * that has no unit methods.
 */
export function farInputFrom(
  tables: Tables | null | undefined,
  parts: CraftParts | null | undefined,
): { value: FarTablesWire } | null {
  if (!tables || !parts || tables.craftKey !== craftKeyOf(parts)) return null;
  return { value: plain(tables) };
}

/**
 * The data for the craft being planned: the editor's tables against the
 * editor's parts while a craft is open there, and otherwise the flying vessel's
 * tables against its parts.
 */
export function farInputFromTopics(
  topics: Readonly<Record<string, unknown>>,
): { value: FarTablesWire } | null {
  const editor = topics["editor.parts"] as CraftParts | null | undefined;
  return editor
    ? farInputFrom(topics["aero.editorTables"] as Tables | undefined, editor)
    : flightInput(
        farInputFrom(
          topics["aero.flightTables"] as Tables | undefined,
          topics["vessel.parts"] as CraftParts | undefined,
        ),
      );
}

const flightInput = (input: { value: FarTablesWire } | null) =>
  input && { value: { ...input.value, flying: true } };

/**
 * The flying vessel's data for a craft made of some or all of the parts its
 * tables are for, as a vessel is partway through a plan that drops some of
 * them, or `null` when a part is not among them.
 */
export function farInputWithin(
  tables: Tables | null | undefined,
  parts: CraftParts | null | undefined,
): { value: FarTablesWire } | null {
  if (!tables || !parts || !isPartOf(parts, tables.craftKey)) return null;
  return flightInput({ value: plain(tables) });
}

/** The tables as plain numbers, with parachute pressures in atmospheres. */
function plain(tables: Tables): FarTablesWire {
  return {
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
  };
}
