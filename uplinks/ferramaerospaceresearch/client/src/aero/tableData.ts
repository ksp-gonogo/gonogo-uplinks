/**
 * The sampled aerodynamics of one configuration of the craft, as the mod
 * publishes them on `aero.editorTables` and `aero.flightTables`, with the three
 * packed blocks decoded to numbers.
 */
export interface FarTableWire {
  partIds: readonly string[];
  referencePoint: Vec;
  noseAxis: Vec;
  rightAxis: Vec;
  upAxis: Vec;
  machAxis: readonly number[];
  angleOfAttackAxis: readonly number[];
  sideslipAxis: readonly number[];
  commandAxis: readonly number[];
  densityAxis: readonly number[];
  base: string;
  pitch: string;
  densityIncrement: string;
  holdOutError: number;
}

export interface Vec {
  x: number;
  y: number;
  z: number;
}

/** One parachute the table's craft carries. Absent figures are not guessed. */
export interface FarChuteWire {
  partId: string;
  /** Atmospheres. */
  minPressure: number | null;
  /** Metres above the ground. */
  deployAltitude: number | null;
  /** Square metres under the canopy once semi-deployed. */
  semiDeployedArea?: number | null;
  /** Square metres under the canopy once deployed. */
  deployedArea?: number | null;
}

export interface FarTablesWire {
  /** The craft the tables are for, in the form {@link craftKeyOf} builds from its parts. */
  craftKey: string;
  farVersion: string;
  adiabaticIndex: number;
  tables: readonly FarTableWire[];
  parachutes?: readonly FarChuteWire[];
  /** True for a flying vessel's tables, which are for the craft as it is arranged now and no later stage of it. */
  flying?: boolean;
}

/** Each entry is six numbers: force over dynamic pressure in m², then moment over dynamic pressure in m³. */
export const ENTRY = 6;

export interface FarTable {
  wire: FarTableWire;
  /** `[alpha][beta][mach][6]` */
  base: Float32Array;
  /** `[command][alpha][mach][6]`, an increment over `base` at beta 0. */
  pitch: Float32Array;
  /** `[extraDensity][alpha][mach][6]`, an increment over `base` at beta 0. */
  density: Float32Array;
  /** True when a pitch command changes any entry. */
  pitchMatters: boolean;
}

function floats(packed: string): Float32Array {
  const text = atob(packed);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  const out = new Float32Array(bytes.length >> 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true);
  return out;
}

/*
 * A configuration with no control surface gets a pitch block of single-precision
 * round-off, about 1e-8 of the base block's largest value (7.5e-6 against 219 in
 * the recorded Kerbal X table, the same in two builds), where one with surfaces
 * gets about a third of it. A pitch block counts as an effect when it is larger
 * than a million-th of the base block, which is ten times the round-off and far
 * under the smallest real authority.
 */
const ROUND_OFF = 1e-6;

const largest = (values: Float32Array): number => {
  let top = 0;
  for (const v of values) top = Math.max(top, Math.abs(v));
  return top;
};

/** The three blocks of a table, with every size checked against its axes. */
export function decodeTable(wire: FarTableWire): FarTable {
  const a = wire.angleOfAttackAxis.length;
  const b = wire.sideslipAxis.length;
  const m = wire.machAxis.length;
  const base = floats(wire.base);
  const pitch = floats(wire.pitch);
  const density = floats(wire.densityIncrement);
  const want = {
    base: a * b * m * ENTRY,
    pitch: wire.commandAxis.length * a * m * ENTRY,
    density: (wire.densityAxis.length - 1) * a * m * ENTRY,
  };
  if (
    base.length !== want.base ||
    pitch.length !== want.pitch ||
    density.length !== want.density
  )
    throw new Error("a FAR aero table's blocks do not match its axes");
  return {
    wire,
    base,
    pitch,
    density,
    pitchMatters: largest(pitch) > ROUND_OFF * largest(base),
  };
}

const decoded = new WeakMap<FarTablesWire, readonly FarTable[]>();

/** Every table of the payload, decoded once per payload. */
export function tablesOf(data: FarTablesWire): readonly FarTable[] {
  let tables = decoded.get(data);
  if (!tables) {
    tables = data.tables.map(decodeTable);
    decoded.set(data, tables);
  }
  return tables;
}

/** The key two lists of part ids share when they name the same parts. */
export const partSetKey = (ids: readonly string[]): string =>
  [...ids].sort().join(",");

/**
 * The table for the parts attached now: the one naming exactly them, else the
 * smallest that holds every one of them, else the one sharing the most.
 */
export function tableFor(
  tables: readonly FarTable[],
  ids: readonly string[],
): FarTable | undefined {
  const key = partSetKey(ids);
  const attached = new Set(ids);
  let superset: FarTable | undefined;
  let nearest: { table: FarTable; shared: number } | undefined;
  for (const table of tables) {
    if (partSetKey(table.wire.partIds) === key) return table;
    const shared = table.wire.partIds.filter((id) => attached.has(id)).length;
    if (
      shared === attached.size &&
      (!superset || table.wire.partIds.length < superset.wire.partIds.length)
    )
      superset = table;
    if (!nearest || shared > nearest.shared) nearest = { table, shared };
  }
  return superset ?? nearest?.table;
}
