globalThis.__GONOGO_PILOT_SOURCES__ = Object.assign(globalThis.__GONOGO_PILOT_SOURCES__ ?? {}, {"far":"// src/aero/tableData.ts\nvar ENTRY = 6;\nfunction floats(packed) {\n  const text = atob(packed);\n  const bytes = new Uint8Array(text.length);\n  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);\n  const out = new Float32Array(bytes.length >> 2);\n  const view = new DataView(bytes.buffer);\n  for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true);\n  return out;\n}\nvar ROUND_OFF = 1e-6;\nvar largest = (values) => {\n  let top = 0;\n  for (const v of values) top = Math.max(top, Math.abs(v));\n  return top;\n};\nfunction decodeTable(wire) {\n  const a = wire.angleOfAttackAxis.length;\n  const b = wire.sideslipAxis.length;\n  const m = wire.machAxis.length;\n  const base = floats(wire.base);\n  const pitch = floats(wire.pitch);\n  const density = floats(wire.densityIncrement);\n  const want = {\n    base: a * b * m * ENTRY,\n    pitch: wire.commandAxis.length * a * m * ENTRY,\n    density: (wire.densityAxis.length - 1) * a * m * ENTRY\n  };\n  if (base.length !== want.base || pitch.length !== want.pitch || density.length !== want.density)\n    throw new Error(\"a FAR aero table's blocks do not match its axes\");\n  return {\n    wire,\n    base,\n    pitch,\n    density,\n    pitchMatters: largest(pitch) > ROUND_OFF * largest(base)\n  };\n}\nvar decoded = /* @__PURE__ */ new WeakMap();\nfunction tablesOf(data) {\n  let tables = decoded.get(data);\n  if (!tables) {\n    tables = data.tables.map(decodeTable);\n    decoded.set(data, tables);\n  }\n  return tables;\n}\nvar partSetKey = (ids) => [...ids].sort().join(\",\");\nfunction tableFor(tables, ids) {\n  const key = partSetKey(ids);\n  const attached = new Set(ids);\n  let superset;\n  let nearest;\n  for (const table of tables) {\n    if (partSetKey(table.wire.partIds) === key) return table;\n    const shared = table.wire.partIds.filter((id) => attached.has(id)).length;\n    if (shared === attached.size && (!superset || table.wire.partIds.length < superset.wire.partIds.length))\n      superset = table;\n    if (!nearest || shared > nearest.shared) nearest = { table, shared };\n  }\n  return superset ?? nearest?.table;\n}\n\n// src/aero/farModel.ts\nvar DEG = Math.PI / 180;\nvar ZERO = [0, 0, 0];\nvar dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];\nvar cross = (a, b) => [\n  a[1] * b[2] - a[2] * b[1],\n  a[2] * b[0] - a[0] * b[2],\n  a[0] * b[1] - a[1] * b[0]\n];\nvar add = (a, b) => [\n  a[0] + b[0],\n  a[1] + b[1],\n  a[2] + b[2]\n];\nvar sub = (a, b) => [\n  a[0] - b[0],\n  a[1] - b[1],\n  a[2] - b[2]\n];\nvar scale = (a, k) => [\n  a[0] * k,\n  a[1] * k,\n  a[2] * k\n];\nvar length = (a) => Math.hypot(a[0], a[1], a[2]);\nvar vec = (v) => [v.x, v.y, v.z];\nfunction bracket(axis, x) {\n  const last = axis.length - 1;\n  if (last === 0 || x <= axis[0]) return { low: 0, high: 0, at: 0 };\n  if (x >= axis[last]) return { low: last, high: last, at: 0 };\n  let high = 1;\n  while (axis[high] < x) high++;\n  const low = high - 1;\n  return { low, high, at: (x - axis[low]) / (axis[high] - axis[low]) };\n}\nfunction bracketAround(axis, x, period) {\n  const first = axis[0];\n  const wrapped = ((x - first) % period + period) % period + first;\n  const last = axis.length - 1;\n  if (wrapped >= axis[last]) {\n    const span = first + period - axis[last];\n    return { low: last, high: 0, at: (wrapped - axis[last]) / span };\n  }\n  return bracket(axis, wrapped);\n}\nfunction blend(out, data, weights) {\n  for (const [offset, w] of weights) {\n    if (w === 0) continue;\n    for (let k = 0; k < ENTRY; k++) out[k] += data[offset + k] * w;\n  }\n}\nfunction coefficients(table, alphaDeg, betaDeg, mach, command, density) {\n  const w = table.wire;\n  const a = bracketAround(w.angleOfAttackAxis, alphaDeg, 360);\n  const b = bracket(w.sideslipAxis, betaDeg);\n  const m = bracket(w.machAxis, mach);\n  const nb = w.sideslipAxis.length;\n  const nm = w.machAxis.length;\n  const na = w.angleOfAttackAxis.length;\n  const out = new Array(ENTRY).fill(0);\n  const base = [];\n  for (const [ai, aw] of [\n    [a.low, 1 - a.at],\n    [a.high, a.at]\n  ])\n    for (const [bi, bw] of [\n      [b.low, 1 - b.at],\n      [b.high, b.at]\n    ])\n      for (const [mi, mw] of [\n        [m.low, 1 - m.at],\n        [m.high, m.at]\n      ])\n        base.push([((ai * nb + bi) * nm + mi) * ENTRY, aw * bw * mw]);\n  blend(out, table.base, base);\n  const slice = (block) => {\n    const items = [];\n    for (const [ai, aw] of [\n      [a.low, 1 - a.at],\n      [a.high, a.at]\n    ])\n      for (const [mi, mw] of [\n        [m.low, 1 - m.at],\n        [m.high, m.at]\n      ])\n        items.push([((block * na + ai) * nm + mi) * ENTRY, aw * mw]);\n    return items;\n  };\n  if (command !== 0 && table.pitchMatters) {\n    const side = command > 0 ? w.commandAxis.indexOf(1) : w.commandAxis.indexOf(-1);\n    if (side >= 0)\n      blend(\n        out,\n        table.pitch,\n        slice(side).map(([o, wt]) => [o, wt * Math.abs(Math.min(1, Math.max(-1, command)))])\n      );\n  }\n  const knots = w.densityAxis.map((d, i) => ({ at: Math.log(d), i }));\n  knots.sort((p, q) => p.at - q.at);\n  const here = Math.log(Math.max(density, 1e-12));\n  const lowKnot = [...knots].reverse().find((k) => k.at <= here) ?? knots[0];\n  const highKnot = knots.find((k) => k.at >= here) ?? knots[knots.length - 1];\n  const span = highKnot.at - lowKnot.at;\n  const t = span > 0 ? (here - lowKnot.at) / span : 0;\n  for (const [knot, weight] of [\n    [lowKnot, 1 - t],\n    [highKnot, t]\n  ]) {\n    if (knot.i === 0 || weight === 0) continue;\n    blend(\n      out,\n      table.density,\n      slice(knot.i - 1).map(([o, wt]) => [o, wt * weight])\n    );\n  }\n  return out;\n}\nfunction loadsAt(table, flow) {\n  const w = table.wire;\n  const speed = length(flow.velocity);\n  if (speed <= 0 || flow.density <= 0) return { force: ZERO, torque: ZERO };\n  const nose = vec(w.noseAxis);\n  const up = vec(w.upAxis);\n  const right = vec(w.rightAxis);\n  const down = scale(up, -1);\n  const u = dot(flow.velocity, nose);\n  const v = dot(flow.velocity, right);\n  const d = dot(flow.velocity, down);\n  const alpha = Math.atan2(d, u) / DEG;\n  const beta = Math.asin(Math.max(-1, Math.min(1, v / speed))) / DEG;\n  const pitchPlane = cross(nose, up);\n  const planeLength = length(pitchPlane);\n  const axisLength = flow.pitchAxis ? length(flow.pitchAxis) : 0;\n  const share = flow.pitchAxis && planeLength > 0 && axisLength > 0 ? dot(flow.pitchAxis, pitchPlane) / (axisLength * planeLength) : 1;\n  const c = coefficients(\n    table,\n    alpha,\n    beta,\n    flow.mach,\n    (flow.pitchControl ?? 0) * share,\n    flow.density\n  );\n  const q = 0.5 * flow.density * speed * speed / 1e3;\n  const force = [c[0] * q, c[1] * q, c[2] * q];\n  const moment = [c[3] * q, c[4] * q, c[5] * q];\n  const arm = sub(vec(w.referencePoint), flow.centreOfMass);\n  return { force, torque: add(moment, cross(arm, force)) };\n}\nfunction chuteDrag(chutes, states, flow) {\n  const speed = length(flow.velocity);\n  let force = ZERO;\n  let torque = ZERO;\n  if (speed <= 0) return { force, torque };\n  for (const { part, parachute } of states) {\n    if (parachute !== \"semi-deployed\" && parachute !== \"deployed\") continue;\n    const chute = chutes.get(part.id);\n    const area = parachute === \"deployed\" ? chute?.deployedArea : chute?.semiDeployedArea;\n    if (area === void 0 || area === null) continue;\n    const f = scale(flow.velocity, -0.5 * flow.density * speed * area / 1e3);\n    force = add(force, f);\n    torque = add(torque, cross(sub(part.position, flow.centreOfMass), f));\n  }\n  return { force, torque };\n}\nvar FarConfiguration = class {\n  constructor(table, states, chutes) {\n    this.table = table;\n    this.states = states;\n    this.chutes = chutes;\n    this.pitchControl = table?.pitchMatters ?? false;\n  }\n  table;\n  states;\n  chutes;\n  pitchControl;\n  loads(flow) {\n    if (!this.table) return void 0;\n    const body = loadsAt(this.table, flow);\n    const chute = chuteDrag(this.chutes, this.states, flow);\n    return {\n      force: add(body.force, chute.force),\n      torque: add(body.torque, chute.torque)\n    };\n  }\n  /**\n   * The point of the line the air's force acts along that lies nearest the\n   * table's reference point, which is where the force acts when the flow\n   * gives one.\n   */\n  centreOfLift(flow) {\n    if (!this.table) return void 0;\n    const speed = length(flow.velocity);\n    if (speed <= 0) return void 0;\n    const reference = vec(this.table.wire.referencePoint);\n    const at = loadsAt(this.table, { ...flow, centreOfMass: reference });\n    const along = scale(flow.velocity, 1 / speed);\n    const lift = sub(at.force, scale(along, dot(at.force, along)));\n    const size = dot(at.force, at.force);\n    if (length(lift) <= 0 || size <= 0) return void 0;\n    return add(reference, scale(cross(at.force, at.torque), 1 / size));\n  }\n};\nfunction chutesOf(data) {\n  return new Map((data.parachutes ?? []).map((c) => [c.partId, c]));\n}\nvar far = {\n  id: \"far\",\n  configure(parts, data) {\n    const wire = data;\n    const table = tableFor(\n      tablesOf(wire),\n      parts.map((s) => s.part.id)\n    );\n    return new FarConfiguration(table, parts, chutesOf(wire));\n  },\n  parachutes(data) {\n    return (data.parachutes ?? []).flatMap(\n      (c) => c.minPressure === null || c.minPressure === void 0 || c.deployAltitude === null || c.deployAltitude === void 0 ? [] : [\n        {\n          partId: c.partId,\n          minPressure: c.minPressure,\n          deployAltitude: c.deployAltitude\n        }\n      ]\n    );\n  },\n  gaps(parts, data) {\n    const wire = data;\n    const table = tableFor(\n      tablesOf(wire),\n      parts.map((p) => p.id)\n    );\n    const gaps = [\n      {\n        id: \"far-stall-memory\",\n        label: \"Stall is read from FAR's rising branch only\"\n      },\n      {\n        id: \"far-roll-yaw\",\n        label: \"FAR's roll and yaw control surfaces fly as fixed ones\"\n      },\n      { id: \"far-intake-drag\", label: \"Intake ram drag is left out\" },\n      {\n        id: \"far-chute-opening\",\n        label: \"Parachutes open at once, not over the time FAR ramps them\"\n      }\n    ];\n    if (wire.flying)\n      gaps.push({\n        id: \"far-flight-stages\",\n        label: \"Parts a planned stage drops still add to FAR's forces\"\n      });\n    if (table)\n      gaps.push({\n        id: \"far-table-error\",\n        label: `FAR's forces are interpolated from a sampled table, which misses by up to ${(table.wire.holdOutError * 100).toFixed(1)} percent of the force at the worst of its random check points`\n      });\n    if ((wire.parachutes ?? []).some(\n      (c) => c.semiDeployedArea == null || c.deployedArea == null\n    ))\n      gaps.push({\n        id: \"far-chute-drag\",\n        label: \"A parachute's canopy area is not known, so it adds no drag\"\n      });\n    return gaps;\n  }\n};\nexport {\n  far\n};\n"});
// src/uplink.ts
import { defineUplinkClient } from "@ksp-gonogo/sitrep-sdk";

// src/__generated__/units.ts
var GENERATED_TYPE_UNITS = {
  "AeroConfigTable": {
    angleOfAttackAxis: "\xB0",
    base: "text",
    commandAxis: "1",
    densityAxis: "kg/m\xB3",
    densityIncrement: "text",
    holdOutError: "ratio",
    machAxis: "1",
    "noseAxis.x": "1",
    "noseAxis.y": "1",
    "noseAxis.z": "1",
    partIds: "id",
    pitch: "text",
    "referencePoint.x": "m",
    "referencePoint.y": "m",
    "referencePoint.z": "m",
    "rightAxis.x": "1",
    "rightAxis.y": "1",
    "rightAxis.z": "1",
    sideslipAxis: "\xB0",
    "upAxis.x": "1",
    "upAxis.y": "1",
    "upAxis.z": "1"
  },
  "AeroEditorTables": {
    adiabaticIndex: "1",
    craftKey: "text",
    farVersion: "text"
  },
  "AeroFlightTables": {
    adiabaticIndex: "1",
    craftKey: "text",
    farVersion: "text"
  },
  "AeroParachuteSpec": {
    deployAltitude: "m",
    deployedArea: "m\xB2",
    minPressure: "kPa",
    partId: "id",
    preDeployedArea: "m\xB2"
  },
  "AeroState": {
    aeroModelValid: "flag",
    angleOfAttack: "\xB0",
    ballisticCoefficient: "kg/m\xB2",
    dragCoefficient: "1",
    dragForce: "kN",
    equivalentAirspeed: "m/s",
    indicatedAirspeed: "m/s",
    liftCoefficient: "1",
    liftForce: "kN",
    liftToDragRatio: "1",
    referenceArea: "m\xB2",
    sideslip: "\xB0",
    specificExcessPower: "W/kg",
    stallFraction: "ratio",
    terminalVelocity: "m/s"
  }
};
var GENERATED_TOPIC_UNITS = {
  "aero.editorTables": {
    adiabaticIndex: "1",
    craftKey: "text",
    farVersion: "text"
  },
  "aero.flightTables": {
    adiabaticIndex: "1",
    craftKey: "text",
    farVersion: "text"
  },
  "aero.state": {
    aeroModelValid: "flag",
    angleOfAttack: "\xB0",
    ballisticCoefficient: "kg/m\xB2",
    dragCoefficient: "1",
    dragForce: "kN",
    equivalentAirspeed: "m/s",
    indicatedAirspeed: "m/s",
    liftCoefficient: "1",
    liftForce: "kN",
    liftToDragRatio: "1",
    referenceArea: "m\xB2",
    sideslip: "\xB0",
    specificExcessPower: "W/kg",
    stallFraction: "ratio",
    terminalVelocity: "m/s"
  }
};
var GENERATED_TYPE_SHAPES = {
  "AeroEditorTables": {
    parachutes: "AeroParachuteSpec[]",
    tables: "AeroConfigTable[]"
  },
  "AeroFlightTables": {
    parachutes: "AeroParachuteSpec[]",
    tables: "AeroConfigTable[]"
  }
};
var GENERATED_TOPIC_SHAPES = {
  "aero.editorTables": {
    parachutes: "AeroParachuteSpec[]",
    tables: "AeroConfigTable[]"
  },
  "aero.flightTables": {
    parachutes: "AeroParachuteSpec[]",
    tables: "AeroConfigTable[]"
  }
};
var GENERATED_TYPE_ENUMS = {};
var GENERATED_TOPIC_ENUMS = {};
var GENERATED_TYPE_STATICS = {};
var GENERATED_TOPIC_STATICS = {};
var GENERATED_ENUM_MEMBERS = {};
var GENERATED_CONTRACT_TAGS = {
  topics: {},
  names: {},
  reckonable: []
};

// src/uplink.ts
var UPLINK_VERSION = "1.1.0-rc.3";
var AERO = defineUplinkClient({
  id: "aero",
  version: UPLINK_VERSION,
  name: "Ferram Aerospace Research",
  description: "Adds Ferram Aerospace Research's own aerodynamics data to the dashboard, including through its own Aerodynamics widget.",
  tags: GENERATED_CONTRACT_TAGS
});

// src/units.ts
import { registerUnit } from "@ksp-gonogo/sitrep-sdk";
registerUnit({
  symbol: "kg/m\xB2",
  kind: "arealDensity",
  dimension: { kg: 1, m: -2 },
  ratio: 1
});
registerUnit({
  symbol: "W/kg",
  kind: "specificPower",
  dimension: { m: 2, s: -3 },
  ratio: 1
});

// src/topics.ts
import {
  registerUplinkTopic,
  registerEnumMembers,
  registerTopicUnits,
  registerTypeUnits
} from "@ksp-gonogo/sitrep-sdk";
var AERO_AVAILABLE_TOPIC = "aero.available";
var AERO_TABLES_AVAILABLE_TOPIC = "aero.tables.available";
var AERO_STATE_TOPIC = "aero.state";
var AERO_EDITOR_TABLES_TOPIC = "aero.editorTables";
var AERO_FLIGHT_TABLES_TOPIC = "aero.flightTables";
registerUplinkTopic(AERO_AVAILABLE_TOPIC);
registerUplinkTopic(AERO_TABLES_AVAILABLE_TOPIC);
registerUplinkTopic(AERO_STATE_TOPIC);
registerUplinkTopic(AERO_EDITOR_TABLES_TOPIC);
registerUplinkTopic(AERO_FLIGHT_TABLES_TOPIC);
for (const topic of /* @__PURE__ */ new Set([
  ...Object.keys(GENERATED_TOPIC_UNITS),
  ...Object.keys(GENERATED_TOPIC_SHAPES)
])) {
  registerTopicUnits(
    topic,
    GENERATED_TOPIC_UNITS[topic] ?? {},
    GENERATED_TOPIC_SHAPES[topic] ?? {},
    GENERATED_TOPIC_STATICS[topic] ?? [],
    GENERATED_TOPIC_ENUMS[topic] ?? {}
  );
}
for (const [typeName, units] of Object.entries(GENERATED_TYPE_UNITS)) {
  registerTypeUnits(
    typeName,
    units,
    GENERATED_TYPE_SHAPES[typeName] ?? {},
    GENERATED_TYPE_STATICS[typeName] ?? [],
    GENERATED_TYPE_ENUMS[typeName] ?? {}
  );
}
for (const [enumName, members] of Object.entries(GENERATED_ENUM_MEMBERS)) {
  registerEnumMembers(enumName, members);
}

// src/aero/register.ts
import { registerAeroModel } from "@ksp-gonogo/sitrep-sdk";

// src/aero/input.ts
var FAR_AERO_ID = "far";
var KPA_PER_ATM = 101.325;
var mm = (metres) => String(Math.floor(metres * 1e3 + 0.5) || 0);
var entriesOf = (parts) => [...parts.parts].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(
  (p) => `${p.id}@${mm(Number(p.position.x))},${mm(Number(p.position.y))},${mm(Number(p.position.z))}`
);
function craftKeyOf(parts) {
  return entriesOf(parts).join(";");
}
function isPartOf(parts, craftKey) {
  const held = new Set(craftKey.split(";"));
  return parts.parts.length > 0 && entriesOf(parts).every((e) => held.has(e));
}
var vec = (v) => ({
  x: Number(v.x),
  y: Number(v.y),
  z: Number(v.z)
});
function farInputFrom(tables, parts) {
  if (!tables || !parts || tables.craftKey !== craftKeyOf(parts)) return null;
  return { value: plain(tables) };
}
function farInputFromTopics(topics) {
  const editor = topics["editor.parts"];
  return editor ? farInputFrom(topics["aero.editorTables"], editor) : flightInput(
    farInputFrom(
      topics["aero.flightTables"],
      topics["vessel.parts"]
    )
  );
}
var flightInput = (input) => input && { value: { ...input.value, flying: true } };
function farInputWithin(tables, parts) {
  if (!tables || !parts || !isPartOf(parts, tables.craftKey)) return null;
  return flightInput({ value: plain(tables) });
}
function plain(tables) {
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
      holdOutError: Number(t.holdOutError)
    })),
    parachutes: tables.parachutes.map((c) => ({
      partId: c.partId,
      minPressure: Number(c.minPressure) / KPA_PER_ATM,
      deployAltitude: Number(c.deployAltitude),
      semiDeployedArea: c.preDeployedArea == null ? null : Number(c.preDeployedArea),
      deployedArea: c.deployedArea == null ? null : Number(c.deployedArea)
    }))
  };
}

// src/aero/register.ts
registerAeroModel({
  id: FAR_AERO_ID,
  requires: "aero.tables",
  module: { export: "far" },
  deps: [
    "aero.editorTables",
    "editor.parts",
    "aero.flightTables",
    "vessel.parts"
  ],
  data: farInputFromTopics
});

// src/Aerodynamics/index.tsx
import { registerComponent, useTelemetry, value } from "@ksp-gonogo/sitrep-sdk";
import {
  Badge,
  Cluster,
  NULL_DISPLAY,
  Panel,
  Readout,
  ReadoutCaption,
  Row,
  RowName,
  Section,
  Unit
} from "@ksp-gonogo/ui-kit";
import { jsx, jsxs } from "react/jsx-runtime";
var ROW_LIST = { listStyle: "none", margin: 0, padding: 0 };
function Q({
  value: value4,
  decimals
}) {
  return value4 == null ? NULL_DISPLAY : (
    // biome-ignore lint/suspicious/noExplicitAny: one readout over fifteen unit tokens
    /* @__PURE__ */ jsx(Unit, { value: value4, decimals })
  );
}
var DEPARTING = value("ratio", 0.5);
var NOTICEABLE = value("ratio", 0.02);
function stallBand(fraction) {
  if (fraction.greaterThanOrEqual(DEPARTING)) {
    return { label: "STALLED", tone: "nogo" };
  }
  if (fraction.greaterThan(NOTICEABLE)) {
    return { label: "PARTIAL STALL", tone: "warn" };
  }
  return { label: "ATTACHED", tone: "go" };
}
function AerodynamicsComponent(_props) {
  const reading = useTelemetry("aero.state");
  const s = reading.state === "observed" ? reading.value : void 0;
  const stall = s?.stallFraction;
  const band = stall == null ? null : stallBand(stall);
  const modelStale = s?.aeroModelValid === false;
  return /* @__PURE__ */ jsx(
    Panel,
    {
      panelTitle: "Aerodynamics",
      compactTitle: ["AERO"],
      sections: [
        /* @__PURE__ */ jsxs(
          Section,
          {
            full: true,
            gap: "related-dense",
            role: "status",
            "aria-live": "polite",
            children: [
              /* @__PURE__ */ jsxs(Cluster, { wrap: true, children: [
                /* @__PURE__ */ jsx(Badge, { tone: band?.tone ?? "neutral", children: band?.label ?? "NO AERO DATA" }),
                modelStale && /* @__PURE__ */ jsx(Badge, { tone: "warn", children: "MODEL OUTDATED" })
              ] }),
              /* @__PURE__ */ jsxs(Cluster, { wrap: true, children: [
                /* @__PURE__ */ jsxs("div", { children: [
                  /* @__PURE__ */ jsx(Readout, { size: "hero", children: /* @__PURE__ */ jsx(Q, { value: s?.angleOfAttack, decimals: 1 }) }),
                  /* @__PURE__ */ jsx(ReadoutCaption, { children: "Angle of attack" })
                ] }),
                /* @__PURE__ */ jsxs("div", { children: [
                  /* @__PURE__ */ jsx(Readout, { size: "hero", tone: band?.tone, children: /* @__PURE__ */ jsx(Q, { value: stall, decimals: 0 }) }),
                  /* @__PURE__ */ jsx(ReadoutCaption, { children: "Stalled" })
                ] }),
                /* @__PURE__ */ jsxs("div", { children: [
                  /* @__PURE__ */ jsx(Readout, { size: "hero", children: /* @__PURE__ */ jsx(Q, { value: s?.liftToDragRatio, decimals: 2 }) }),
                  /* @__PURE__ */ jsx(ReadoutCaption, { children: "Lift / drag" })
                ] })
              ] })
            ]
          },
          "state"
        ),
        /* @__PURE__ */ jsxs(Section, { as: "ul", style: ROW_LIST, children: [
          /* @__PURE__ */ jsxs(Row, { children: [
            /* @__PURE__ */ jsx(RowName, { children: "Sideslip" }),
            /* @__PURE__ */ jsx(Q, { value: s?.sideslip, decimals: 1 })
          ] }),
          /* @__PURE__ */ jsxs(Row, { children: [
            /* @__PURE__ */ jsx(RowName, { children: "Indicated airspeed" }),
            /* @__PURE__ */ jsx(Q, { value: s?.indicatedAirspeed, decimals: 0 })
          ] }),
          /* @__PURE__ */ jsxs(Row, { children: [
            /* @__PURE__ */ jsx(RowName, { children: "Equivalent airspeed" }),
            /* @__PURE__ */ jsx(Q, { value: s?.equivalentAirspeed, decimals: 0 })
          ] }),
          /* @__PURE__ */ jsxs(Row, { children: [
            /* @__PURE__ */ jsx(RowName, { children: "Lift coefficient" }),
            /* @__PURE__ */ jsx(Q, { value: s?.liftCoefficient, decimals: 3 })
          ] }),
          /* @__PURE__ */ jsxs(Row, { children: [
            /* @__PURE__ */ jsx(RowName, { children: "Drag coefficient" }),
            /* @__PURE__ */ jsx(Q, { value: s?.dragCoefficient, decimals: 3 })
          ] }),
          /* @__PURE__ */ jsxs(Row, { children: [
            /* @__PURE__ */ jsx(RowName, { children: "Reference area" }),
            /* @__PURE__ */ jsx(Q, { value: s?.referenceArea, decimals: 2 })
          ] }),
          /* @__PURE__ */ jsxs(Row, { children: [
            /* @__PURE__ */ jsx(RowName, { children: "Lift" }),
            /* @__PURE__ */ jsx(Q, { value: s?.liftForce, decimals: 1 })
          ] }),
          /* @__PURE__ */ jsxs(Row, { children: [
            /* @__PURE__ */ jsx(RowName, { children: "Drag" }),
            /* @__PURE__ */ jsx(Q, { value: s?.dragForce, decimals: 1 })
          ] }),
          /* @__PURE__ */ jsxs(Row, { children: [
            /* @__PURE__ */ jsx(RowName, { children: "Terminal velocity" }),
            /* @__PURE__ */ jsx(Q, { value: s?.terminalVelocity, decimals: 0 })
          ] }),
          /* @__PURE__ */ jsxs(Row, { children: [
            /* @__PURE__ */ jsx(RowName, { children: "Ballistic coefficient" }),
            /* @__PURE__ */ jsx(Q, { value: s?.ballisticCoefficient, decimals: 0 })
          ] }),
          /* @__PURE__ */ jsxs(Row, { children: [
            /* @__PURE__ */ jsx(RowName, { children: "Specific excess power" }),
            /* @__PURE__ */ jsx(Q, { value: s?.specificExcessPower, decimals: 1 })
          ] })
        ] }, "rows")
      ]
    }
  );
}
registerComponent({
  id: "aerodynamics",
  name: "Aerodynamics",
  description: "Angle of attack, stall, lift and drag from FAR.",
  tags: ["flight", "ro"],
  defaultSize: { w: 4, h: 7 },
  minSize: { w: 4, h: 5 },
  component: AerodynamicsComponent,
  channels: ["aero.state"],
  defaultConfig: {},
  actions: [],
  owner: AERO
});

// src/DescentEnvelope/index.ts
import {
  getBody,
  projectDescent,
  relativeDensityCurve,
  terminalVelocityCurve,
  value as value2
} from "@ksp-gonogo/sitrep-sdk";
import { writeQuantity } from "@ksp-gonogo/ui-kit";

// src/drawnFrom.ts
import {
  datedFrom,
  observedAt
} from "@ksp-gonogo/sitrep-sdk";
function drawnFrom(readings) {
  return datedFrom(
    readings.map((reading) => ({
      state: reading.state,
      instant: observedAt(reading),
      grade: reading.state === "held" ? reading.grade : void 0
    })),
    void 0
  );
}

// src/lastValue.ts
function lastValue(reading) {
  return reading.state === "observed" || reading.state === "held" ? reading.value : void 0;
}

// src/DescentEnvelope/index.ts
var CURVE_DISAGREEMENT = 0.05;
var MODEL_CURVE_STEPS = 28;
var STALL_WARNING_FRACTION = 0.12;
var STALL_SEVERE_FRACTION = 0.35;
function fmtBeta(v) {
  return writeQuantity(value2("kg/m\xB2", v), { decimals: 0 });
}
function aeroDescentLayers(inputs) {
  const {
    stall,
    modelTerminal,
    ballistic,
    stale,
    held,
    noReading,
    plotTerminal,
    plotTouchdown,
    altitude,
    speed,
    surfaceGravity
  } = inputs;
  const layers = [];
  const emphasis = stale || held ? "faint" : "normal";
  if (noReading) {
    layers.push({
      kind: "caption",
      id: "no-reading",
      anchor: "left-edge",
      text: "NO AERO DATA",
      tone: "warn",
      description: "aerodynamics: no reading for this vessel"
    });
    return layers;
  }
  if (held) {
    layers.push({
      kind: "caption",
      id: "held",
      anchor: "left-edge",
      text: "HELD",
      tone: "warn",
      description: "aerodynamics held"
    });
  }
  if (stale) {
    layers.push({
      kind: "caption",
      id: "stale",
      anchor: "left-edge",
      text: "MODEL OUTDATED",
      tone: "warn",
      description: "aerodynamic model outdated, these marks describe the previous shape"
    });
  }
  if (stall != null && stall >= STALL_WARNING_FRACTION) {
    layers.push({
      kind: "caption",
      id: "stall",
      anchor: "left-edge",
      text: "STALL",
      tone: stall >= STALL_SEVERE_FRACTION ? "nogo" : "warn",
      description: `stall fraction ${writeQuantity(value2("ratio", stall), {
        decimals: 0
      })}`
    });
  }
  const usable = (v) => v != null && Number.isFinite(v) && v > 0;
  if (!usable(modelTerminal) || !usable(plotTerminal) || !usable(plotTouchdown) || !usable(altitude)) {
    return layers;
  }
  const anchors = {
    speedNow: plotTerminal,
    altitudeNow: altitude,
    groundSpeed: plotTouchdown
  };
  const density = relativeDensityCurve(anchors);
  const plotTerminalAt = terminalVelocityCurve(anchors);
  const densityHere = density(altitude);
  if (!(densityHere > 0)) return layers;
  const modelTerminalAt = (altitudeM) => {
    const rho = density(altitudeM);
    return rho > 0 ? modelTerminal * Math.sqrt(densityHere / rho) : modelTerminal;
  };
  const modelGround = modelTerminalAt(0);
  const plotGround = plotTerminalAt(0);
  const disagree = plotGround > 0 && Math.abs(modelGround - plotGround) / plotGround > CURVE_DISAGREEMENT;
  if (disagree) {
    layers.push({
      kind: "series",
      id: "reference-terminal",
      points: Array.from({ length: MODEL_CURVE_STEPS + 1 }, (_, i) => {
        const y = altitude * i / MODEL_CURVE_STEPS;
        return { x: plotTerminalAt(y), y };
      }),
      tone: "neutral",
      emphasis: "faint",
      description: "terminal velocity backed out of measured drag, for comparison"
    });
    layers.push({
      kind: "series",
      id: "model-terminal",
      points: Array.from({ length: MODEL_CURVE_STEPS + 1 }, (_, i) => {
        const y = altitude * i / MODEL_CURVE_STEPS;
        return { x: modelTerminalAt(y), y };
      }),
      tone: "info",
      emphasis,
      dashed: true,
      description: `modelled terminal velocity ${writeQuantity(
        value2("m/s", modelTerminal),
        { decimals: 0 }
      )}, parting from the plot's own back-out`
    });
  }
  if (!usable(surfaceGravity) || !usable(speed)) return layers;
  const modelDescent = projectDescent({
    startSpeed: speed,
    startAltitude: altitude,
    surfaceGravity,
    terminalVelocityAt: modelTerminalAt
  });
  const plotDescent = projectDescent({
    startSpeed: speed,
    startAltitude: altitude,
    surfaceGravity,
    terminalVelocityAt: plotTerminalAt
  });
  const settle = modelDescent.settleAltitude;
  if (settle == null || plotDescent.settleAltitude != null && Math.abs(settle - plotDescent.settleAltitude) <= altitude * CURVE_DISAGREEMENT) {
    return layers;
  }
  layers.push({
    kind: "annotation",
    id: "model-settle",
    at: { x: modelTerminalAt(settle), y: settle },
    across: "x",
    tone: "info",
    emphasis,
    label: ballistic != null ? `\u03B2 ${fmtBeta(ballistic)}` : void 0,
    description: `modelled descent settles at ${writeQuantity(
      value2("m", settle),
      { decimals: 1 }
    )}${ballistic != null ? `, ballistic coefficient ${fmtBeta(ballistic)}` : ""}`
  });
  return layers;
}
function aeroBadges(state, held = false) {
  if (!state) return null;
  const badges = [];
  const alpha = state.angleOfAttack?.magnitude;
  const stall = state.stallFraction?.magnitude;
  const stale = state.aeroModelValid === false;
  if (alpha != null && Number.isFinite(alpha)) {
    badges.push({
      id: "alpha",
      label: `\u03B1 ${writeQuantity(value2("\xB0", alpha), { decimals: 0 })}`,
      tone: stale || held ? "neutral" : "info"
    });
  }
  if (stall != null && Number.isFinite(stall)) {
    badges.push({
      id: "stall",
      label: `STALL ${writeQuantity(value2("ratio", stall), { decimals: 0 })}`,
      tone: stall >= STALL_SEVERE_FRACTION ? "nogo" : stall >= STALL_WARNING_FRACTION ? "warn" : "neutral"
    });
  }
  if (badges.length === 0) return null;
  if (held) badges.push({ id: "held", label: "HELD", tone: "warn" });
  return badges;
}
function heightAboveTerrain(surface, flight) {
  return surface?.heightFromTerrain?.magnitude ?? flight?.altitudeTerrain?.magnitude ?? null;
}
function surfaceGravityOf(identity, bodies) {
  const index = identity?.parentBodyIndex;
  if (index == null || !bodies) return null;
  const entry = bodies.bodies.find((b) => b.index === index);
  if (!entry) return null;
  const reported = entry.surfaceGravity?.in("m/s\xB2").magnitude;
  if (reported != null && Number.isFinite(reported) && reported > 0) {
    return reported;
  }
  const body = entry.name ? getBody(entry.name) : void 0;
  return body?.gm != null && body.radius > 0 ? body.gm / (body.radius * body.radius) : null;
}
AERO.registerContribution({
  id: "descent-envelope",
  contributes: "plots",
  requires: "aero",
  deps: [
    "aero.state",
    "vessel.landing",
    "vessel.flight",
    "vessel.surface",
    "vessel.identity",
    "trackingStation.bodies"
  ],
  compute: (topics) => {
    const reading = topics["aero.state"];
    const state = lastValue(reading);
    const landing = lastValue(topics["vessel.landing"]);
    const flight = lastValue(topics["vessel.flight"]);
    const alpha = state?.angleOfAttack?.magnitude ?? null;
    const stall = state?.stallFraction?.magnitude ?? null;
    const modelTerminal = state?.terminalVelocity?.magnitude ?? null;
    const inputs = {
      alpha,
      stall,
      modelTerminal,
      ballistic: state?.ballisticCoefficient?.magnitude ?? null,
      stale: state != null && state.aeroModelValid === false,
      held: reading?.state === "held",
      noReading: state == null || alpha == null && stall == null && modelTerminal == null,
      plotTerminal: landing?.terminalVelocity?.magnitude ?? null,
      plotTouchdown: landing?.projectedTouchdownSpeed?.magnitude ?? null,
      altitude: heightAboveTerrain(lastValue(topics["vessel.surface"]), flight),
      speed: flight?.surfaceSpeed?.magnitude ?? null,
      surfaceGravity: surfaceGravityOf(
        lastValue(topics["vessel.identity"]),
        lastValue(topics["trackingStation.bodies"])
      )
    };
    const layers = aeroDescentLayers(inputs);
    if (layers.length === 0) return null;
    return [
      {
        subject: "descent-profile",
        layers,
        held: drawnFrom([
          reading,
          topics["vessel.landing"],
          topics["vessel.flight"],
          topics["vessel.surface"]
        ])
      }
    ];
  }
});
AERO.registerContribution({
  id: "descent-envelope-badges",
  contributes: "landing-status.badges",
  requires: "aero",
  deps: ["aero.state"],
  compute: (topics) => {
    const reading = topics["aero.state"];
    return aeroBadges(lastValue(reading), reading.state === "held");
  }
});

// src/PlanningAerodynamics/index.tsx
import {
  registerAugment,
  useTelemetry as useTelemetry2,
  value as value3
} from "@ksp-gonogo/sitrep-sdk";
import {
  DataLine,
  DataLineGroup,
  EmptyState,
  Stack,
  Text,
  UnframedGraph,
  Unit as Unit2
} from "@ksp-gonogo/ui-kit";

// src/aero/tableData.ts
var ENTRY = 6;
function floats(packed) {
  const text = atob(packed);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  const out = new Float32Array(bytes.length >> 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true);
  return out;
}
var ROUND_OFF = 1e-6;
var largest = (values) => {
  let top = 0;
  for (const v of values) top = Math.max(top, Math.abs(v));
  return top;
};
function decodeTable(wire) {
  const a = wire.angleOfAttackAxis.length;
  const b = wire.sideslipAxis.length;
  const m = wire.machAxis.length;
  const base = floats(wire.base);
  const pitch = floats(wire.pitch);
  const density = floats(wire.densityIncrement);
  const want = {
    base: a * b * m * ENTRY,
    pitch: wire.commandAxis.length * a * m * ENTRY,
    density: (wire.densityAxis.length - 1) * a * m * ENTRY
  };
  if (base.length !== want.base || pitch.length !== want.pitch || density.length !== want.density)
    throw new Error("a FAR aero table's blocks do not match its axes");
  return {
    wire,
    base,
    pitch,
    density,
    pitchMatters: largest(pitch) > ROUND_OFF * largest(base)
  };
}
var decoded = /* @__PURE__ */ new WeakMap();
function tablesOf(data) {
  let tables = decoded.get(data);
  if (!tables) {
    tables = data.tables.map(decodeTable);
    decoded.set(data, tables);
  }
  return tables;
}
var partSetKey = (ids) => [...ids].sort().join(",");
function tableFor(tables, ids) {
  const key = partSetKey(ids);
  const attached = new Set(ids);
  let superset;
  let nearest;
  for (const table of tables) {
    if (partSetKey(table.wire.partIds) === key) return table;
    const shared = table.wire.partIds.filter((id) => attached.has(id)).length;
    if (shared === attached.size && (!superset || table.wire.partIds.length < superset.wire.partIds.length))
      superset = table;
    if (!nearest || shared > nearest.shared) nearest = { table, shared };
  }
  return superset ?? nearest?.table;
}

// src/aero/farModel.ts
var DEG = Math.PI / 180;
var ZERO = [0, 0, 0];
var dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
var cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
var add = (a, b) => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2]
];
var sub = (a, b) => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2]
];
var scale = (a, k) => [
  a[0] * k,
  a[1] * k,
  a[2] * k
];
var length = (a) => Math.hypot(a[0], a[1], a[2]);
var vec2 = (v) => [v.x, v.y, v.z];
function bracket(axis, x) {
  const last = axis.length - 1;
  if (last === 0 || x <= axis[0]) return { low: 0, high: 0, at: 0 };
  if (x >= axis[last]) return { low: last, high: last, at: 0 };
  let high = 1;
  while (axis[high] < x) high++;
  const low = high - 1;
  return { low, high, at: (x - axis[low]) / (axis[high] - axis[low]) };
}
function bracketAround(axis, x, period) {
  const first = axis[0];
  const wrapped = ((x - first) % period + period) % period + first;
  const last = axis.length - 1;
  if (wrapped >= axis[last]) {
    const span = first + period - axis[last];
    return { low: last, high: 0, at: (wrapped - axis[last]) / span };
  }
  return bracket(axis, wrapped);
}
function blend(out, data, weights) {
  for (const [offset, w] of weights) {
    if (w === 0) continue;
    for (let k = 0; k < ENTRY; k++) out[k] += data[offset + k] * w;
  }
}
function coefficients(table, alphaDeg, betaDeg, mach, command, density) {
  const w = table.wire;
  const a = bracketAround(w.angleOfAttackAxis, alphaDeg, 360);
  const b = bracket(w.sideslipAxis, betaDeg);
  const m = bracket(w.machAxis, mach);
  const nb = w.sideslipAxis.length;
  const nm = w.machAxis.length;
  const na = w.angleOfAttackAxis.length;
  const out = new Array(ENTRY).fill(0);
  const base = [];
  for (const [ai, aw] of [
    [a.low, 1 - a.at],
    [a.high, a.at]
  ])
    for (const [bi, bw] of [
      [b.low, 1 - b.at],
      [b.high, b.at]
    ])
      for (const [mi, mw] of [
        [m.low, 1 - m.at],
        [m.high, m.at]
      ])
        base.push([((ai * nb + bi) * nm + mi) * ENTRY, aw * bw * mw]);
  blend(out, table.base, base);
  const slice = (block) => {
    const items = [];
    for (const [ai, aw] of [
      [a.low, 1 - a.at],
      [a.high, a.at]
    ])
      for (const [mi, mw] of [
        [m.low, 1 - m.at],
        [m.high, m.at]
      ])
        items.push([((block * na + ai) * nm + mi) * ENTRY, aw * mw]);
    return items;
  };
  if (command !== 0 && table.pitchMatters) {
    const side = command > 0 ? w.commandAxis.indexOf(1) : w.commandAxis.indexOf(-1);
    if (side >= 0)
      blend(
        out,
        table.pitch,
        slice(side).map(([o, wt]) => [o, wt * Math.abs(Math.min(1, Math.max(-1, command)))])
      );
  }
  const knots = w.densityAxis.map((d, i) => ({ at: Math.log(d), i }));
  knots.sort((p, q) => p.at - q.at);
  const here = Math.log(Math.max(density, 1e-12));
  const lowKnot = [...knots].reverse().find((k) => k.at <= here) ?? knots[0];
  const highKnot = knots.find((k) => k.at >= here) ?? knots[knots.length - 1];
  const span = highKnot.at - lowKnot.at;
  const t = span > 0 ? (here - lowKnot.at) / span : 0;
  for (const [knot, weight] of [
    [lowKnot, 1 - t],
    [highKnot, t]
  ]) {
    if (knot.i === 0 || weight === 0) continue;
    blend(
      out,
      table.density,
      slice(knot.i - 1).map(([o, wt]) => [o, wt * weight])
    );
  }
  return out;
}
function loadsAt(table, flow) {
  const w = table.wire;
  const speed = length(flow.velocity);
  if (speed <= 0 || flow.density <= 0) return { force: ZERO, torque: ZERO };
  const nose = vec2(w.noseAxis);
  const up = vec2(w.upAxis);
  const right = vec2(w.rightAxis);
  const down = scale(up, -1);
  const u = dot(flow.velocity, nose);
  const v = dot(flow.velocity, right);
  const d = dot(flow.velocity, down);
  const alpha = Math.atan2(d, u) / DEG;
  const beta = Math.asin(Math.max(-1, Math.min(1, v / speed))) / DEG;
  const pitchPlane = cross(nose, up);
  const planeLength = length(pitchPlane);
  const axisLength = flow.pitchAxis ? length(flow.pitchAxis) : 0;
  const share = flow.pitchAxis && planeLength > 0 && axisLength > 0 ? dot(flow.pitchAxis, pitchPlane) / (axisLength * planeLength) : 1;
  const c = coefficients(
    table,
    alpha,
    beta,
    flow.mach,
    (flow.pitchControl ?? 0) * share,
    flow.density
  );
  const q = 0.5 * flow.density * speed * speed / 1e3;
  const force = [c[0] * q, c[1] * q, c[2] * q];
  const moment = [c[3] * q, c[4] * q, c[5] * q];
  const arm = sub(vec2(w.referencePoint), flow.centreOfMass);
  return { force, torque: add(moment, cross(arm, force)) };
}
function chuteDrag(chutes, states, flow) {
  const speed = length(flow.velocity);
  let force = ZERO;
  let torque = ZERO;
  if (speed <= 0) return { force, torque };
  for (const { part, parachute } of states) {
    if (parachute !== "semi-deployed" && parachute !== "deployed") continue;
    const chute = chutes.get(part.id);
    const area = parachute === "deployed" ? chute?.deployedArea : chute?.semiDeployedArea;
    if (area === void 0 || area === null) continue;
    const f = scale(flow.velocity, -0.5 * flow.density * speed * area / 1e3);
    force = add(force, f);
    torque = add(torque, cross(sub(part.position, flow.centreOfMass), f));
  }
  return { force, torque };
}
var FarConfiguration = class {
  constructor(table, states, chutes) {
    this.table = table;
    this.states = states;
    this.chutes = chutes;
    this.pitchControl = table?.pitchMatters ?? false;
  }
  table;
  states;
  chutes;
  pitchControl;
  loads(flow) {
    if (!this.table) return void 0;
    const body = loadsAt(this.table, flow);
    const chute = chuteDrag(this.chutes, this.states, flow);
    return {
      force: add(body.force, chute.force),
      torque: add(body.torque, chute.torque)
    };
  }
  /**
   * The point of the line the air's force acts along that lies nearest the
   * table's reference point, which is where the force acts when the flow
   * gives one.
   */
  centreOfLift(flow) {
    if (!this.table) return void 0;
    const speed = length(flow.velocity);
    if (speed <= 0) return void 0;
    const reference = vec2(this.table.wire.referencePoint);
    const at2 = loadsAt(this.table, { ...flow, centreOfMass: reference });
    const along = scale(flow.velocity, 1 / speed);
    const lift = sub(at2.force, scale(along, dot(at2.force, along)));
    const size = dot(at2.force, at2.force);
    if (length(lift) <= 0 || size <= 0) return void 0;
    return add(reference, scale(cross(at2.force, at2.torque), 1 / size));
  }
};
function chutesOf(data) {
  return new Map((data.parachutes ?? []).map((c) => [c.partId, c]));
}
var far = {
  id: "far",
  configure(parts, data) {
    const wire = data;
    const table = tableFor(
      tablesOf(wire),
      parts.map((s) => s.part.id)
    );
    return new FarConfiguration(table, parts, chutesOf(wire));
  },
  parachutes(data) {
    return (data.parachutes ?? []).flatMap(
      (c) => c.minPressure === null || c.minPressure === void 0 || c.deployAltitude === null || c.deployAltitude === void 0 ? [] : [
        {
          partId: c.partId,
          minPressure: c.minPressure,
          deployAltitude: c.deployAltitude
        }
      ]
    );
  },
  gaps(parts, data) {
    const wire = data;
    const table = tableFor(
      tablesOf(wire),
      parts.map((p) => p.id)
    );
    const gaps = [
      {
        id: "far-stall-memory",
        label: "Stall is read from FAR's rising branch only"
      },
      {
        id: "far-roll-yaw",
        label: "FAR's roll and yaw control surfaces fly as fixed ones"
      },
      { id: "far-intake-drag", label: "Intake ram drag is left out" },
      {
        id: "far-chute-opening",
        label: "Parachutes open at once, not over the time FAR ramps them"
      }
    ];
    if (wire.flying)
      gaps.push({
        id: "far-flight-stages",
        label: "Parts a planned stage drops still add to FAR's forces"
      });
    if (table)
      gaps.push({
        id: "far-table-error",
        label: `FAR's forces are interpolated from a sampled table, which misses by up to ${(table.wire.holdOutError * 100).toFixed(1)} percent of the force at the worst of its random check points`
      });
    if ((wire.parachutes ?? []).some(
      (c) => c.semiDeployedArea == null || c.deployedArea == null
    ))
      gaps.push({
        id: "far-chute-drag",
        label: "A parachute's canopy area is not known, so it adds no drag"
      });
    return gaps;
  }
};

// src/PlanningAerodynamics/curves.ts
var DEG2 = Math.PI / 180;
var vec3 = (v) => [v.x, v.y, v.z];
var dot2 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
var cross2 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
var unit = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : a;
};
function at(table, alpha, mach) {
  const w = table.wire;
  const c = coefficients(table, alpha, 0, mach, 0, w.densityAxis[0]);
  const nose = vec3(w.noseAxis);
  const up = vec3(w.upAxis);
  const down = [-up[0], -up[1], -up[2]];
  const a = alpha * DEG2;
  const along = [
    nose[0] * Math.cos(a) + down[0] * Math.sin(a),
    nose[1] * Math.cos(a) + down[1] * Math.sin(a),
    nose[2] * Math.cos(a) + down[2] * Math.sin(a)
  ];
  const across = [
    nose[0] * Math.sin(a) - down[0] * Math.cos(a),
    nose[1] * Math.sin(a) - down[1] * Math.cos(a),
    nose[2] * Math.sin(a) - down[2] * Math.cos(a)
  ];
  const force = [c[0], c[1], c[2]];
  const moment = [c[3], c[4], c[5]];
  return {
    lift: dot2(force, across),
    drag: -dot2(force, along),
    moment: dot2(moment, unit(cross2(nose, up)))
  };
}
function againstAngle(table, mach, from, to) {
  const x = table.wire.angleOfAttackAxis.filter((a) => a >= from && a <= to);
  const read = x.map((alpha) => at(table, alpha, mach));
  return {
    x,
    lift: read.map((r) => r.lift),
    drag: read.map((r) => r.drag),
    moment: read.map((r) => r.moment)
  };
}
function againstMach(table, alpha, to) {
  const x = table.wire.machAxis.filter((m) => m <= to);
  const read = x.map((mach) => at(table, alpha, mach));
  return {
    x,
    lift: read.map((r) => r.lift),
    drag: read.map((r) => r.drag),
    moment: read.map((r) => r.moment)
  };
}

// src/PlanningAerodynamics/index.tsx
import { jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
var ANGLE_FROM = -30;
var ANGLE_TO = 60;
var MACH_TO = 5;
var CHART_HEIGHT_PX = 130;
var GUTTER_PX = 56;
var LIFT_COLOUR = "var(--color-data-1, #4aa3ff)";
var DRAG_COLOUR = "var(--color-data-4, #ff9f4a)";
var MOMENT_COLOUR = "var(--color-data-2, #8ae68a)";
var MARK_COLOUR = "var(--color-text-muted, #9a9a9a)";
function degreesOf(reading) {
  if (typeof reading === "number") return reading;
  if (reading !== null && typeof reading === "object" && "magnitude" in reading)
    return Number(reading.magnitude);
  return void 0;
}
var line = (id, label, color, x, y) => ({
  id,
  label,
  axis: "primary",
  color,
  data: { x, y }
});
function mark(at2, lows, highs) {
  const lo = Math.min(...lows);
  const hi = Math.max(...highs);
  return {
    id: "cursor",
    label: "Timeline cursor",
    axis: "primary",
    color: MARK_COLOUR,
    dashed: true,
    data: { x: [at2, at2], y: [lo, hi] }
  };
}
function Chart({
  caption,
  curve,
  keys,
  at: at2,
  yUnit,
  xUnit,
  label
}) {
  const lines = keys.map(
    (k) => line(k.key, k.label, k.color, curve.x, curve[k.key])
  );
  const all = keys.flatMap((k) => curve[k.key]);
  const lo = Math.min(0, ...all);
  const hi = Math.max(0, ...all);
  const pad = (hi - lo) * 0.08 || 1;
  const series = at2 !== void 0 && at2 >= curve.x[0] && at2 <= curve.x[curve.x.length - 1] ? [
    ...lines,
    mark(
      at2,
      keys.map(() => lo - pad),
      keys.map(() => hi + pad)
    )
  ] : lines;
  return /* @__PURE__ */ jsxs2(Stack, { gap: "related-dense", children: [
    /* @__PURE__ */ jsx2(Text, { size: "sm", level: "muted", children: caption }),
    /* @__PURE__ */ jsxs2("div", { style: { display: "flex", gap: 12, flexWrap: "wrap" }, children: [
      keys.map((k) => /* @__PURE__ */ jsxs2("span", { style: { color: k.color, fontSize: 12 }, children: [
        "\u2014 ",
        k.label
      ] }, k.key)),
      at2 !== void 0 ? /* @__PURE__ */ jsx2("span", { style: { color: MARK_COLOUR, fontSize: 12 }, children: "- - Timeline cursor" }) : null
    ] }),
    /* @__PURE__ */ jsx2("div", { style: { height: CHART_HEIGHT_PX, width: "100%" }, children: /* @__PURE__ */ jsx2(
      UnframedGraph,
      {
        series,
        xKind: "value",
        xDomain: [curve.x[0], curve.x[curve.x.length - 1]],
        xUnit,
        xTickFormat: xUnit === void 0 ? (v) => String(v) : void 0,
        yDomainPrimary: [lo - pad, hi + pad],
        yUnit,
        yAxisLabel: yUnit,
        chrome: "bare",
        legend: "none",
        crosshair: false,
        yGutter: GUTTER_PX,
        height: CHART_HEIGHT_PX,
        "aria-label": label
      }
    ) })
  ] });
}
var LIFT_DRAG = [
  { key: "lift", label: "Lift", color: LIFT_COLOUR },
  { key: "drag", label: "Drag", color: DRAG_COLOUR }
];
var MOMENT = [
  { key: "moment", label: "Pitching moment", color: MOMENT_COLOUR }
];
function tableAt(tables, partCount) {
  if (partCount === void 0) return tables[0];
  return tables.find((t) => t.wire.partIds.length === partCount);
}
var pressureAt = (air, mach) => 0.5 * air.density * (mach * air.soundSpeed) ** 2 / 1e3;
function inKilonewtons(curve, q) {
  const at2 = (v) => v.map((y, i) => y * q(curve.x[i]));
  return {
    x: curve.x,
    lift: at2(curve.lift),
    drag: at2(curve.drag),
    moment: at2(curve.moment)
  };
}
function forcesAgainstAngle(table, mach, air) {
  const readAt = Math.max(mach ?? 0, table.wire.machAxis[0]);
  const raw = againstAngle(table, readAt, ANGLE_FROM, ANGLE_TO);
  return air ? inKilonewtons(raw, () => pressureAt(air, mach ?? readAt)) : raw;
}
function PlanningAerodynamics() {
  const editorTables = lastValue(useTelemetry2("aero.editorTables"));
  const editorParts = lastValue(useTelemetry2("editor.parts"));
  const flightTables = lastValue(useTelemetry2("aero.flightTables"));
  const vesselParts = lastValue(useTelemetry2("vessel.parts"));
  const structure = lastValue(useTelemetry2("vessel.structure"));
  const flight = lastValue(useTelemetry2("vessel.flight"));
  const attitude = lastValue(useTelemetry2("vessel.attitude"));
  const canBuild = useTelemetry2("aero.tables.available");
  if (canBuild.state === "observed" && canBuild.value === false)
    return /* @__PURE__ */ jsx2(EmptyState, { children: "No aero model for this craft" });
  const parts = editorParts ?? vesselParts;
  const input = editorParts ? farInputFrom(
    editorTables,
    editorParts
  ) : farInputWithin(
    flightTables,
    vesselParts
  );
  if (!input) return /* @__PURE__ */ jsx2(EmptyState, { children: "Waiting for aero data" });
  const table = tableAt(tablesOf(input.value), structure?.partCount?.magnitude);
  if (!table) return /* @__PURE__ */ jsx2(EmptyState, { children: "No table for this configuration" });
  const mach = flight?.mach.magnitude;
  const angle = degreesOf(
    attitude?.angleOfAttack
  );
  const speed = flight?.surfaceSpeed.magnitude;
  const density = flight?.atmDensity?.magnitude;
  const air = density !== void 0 && density > 0 && mach !== void 0 && mach > 0.05 && speed !== void 0 && speed > 1 ? { density, soundSpeed: speed / mach } : void 0;
  const byAngle = forcesAgainstAngle(table, mach, air);
  const rawByMach = againstMach(table, angle ?? 0, MACH_TO);
  const byMach = air ? inKilonewtons(rawByMach, (m) => pressureAt(air, m)) : rawByMach;
  const force = air ? "kN" : "m\xB2";
  const moment = air ? "kN\xB7m" : "m\xB3";
  const over = air ? "" : " over dynamic pressure";
  const atAir = air ? " at the cursor's altitude" : "";
  const caveats = far.gaps?.(
    (parts?.parts ?? []).map((p) => ({ id: p.id })),
    input.value
  );
  return /* @__PURE__ */ jsxs2(Stack, { gap: "related-compact", children: [
    /* @__PURE__ */ jsxs2(DataLineGroup, { children: [
      /* @__PURE__ */ jsxs2(DataLine, { label: "Model", aligned: true, children: [
        "FAR ",
        input.value.farVersion
      ] }),
      /* @__PURE__ */ jsx2(DataLine, { label: "Parts in this stage", aligned: true, children: table.wire.partIds.length }),
      angle !== void 0 ? /* @__PURE__ */ jsx2(DataLine, { label: "Angle of attack at the cursor", aligned: true, children: /* @__PURE__ */ jsx2(Unit2, { value: value3("\xB0", angle), decimals: 1 }) }) : null,
      mach !== void 0 ? /* @__PURE__ */ jsx2(DataLine, { label: "Mach at the cursor", aligned: true, children: mach.toFixed(2) }) : null
    ] }),
    caveats && caveats.length > 0 ? /* @__PURE__ */ jsx2(Stack, { gap: "related-dense", children: caveats.map((gap) => /* @__PURE__ */ jsx2(Text, { size: "sm", tone: "caution", children: gap.label }, gap.id)) }) : null,
    /* @__PURE__ */ jsx2(
      Chart,
      {
        caption: `Lift and drag${over} (${force}) against angle of attack (\xB0)${air ? " at the cursor's Mach number and altitude" : ""}`,
        curve: byAngle,
        keys: LIFT_DRAG,
        at: angle,
        yUnit: force,
        xUnit: "\xB0",
        label: "Lift and drag against angle of attack"
      }
    ),
    /* @__PURE__ */ jsx2(
      Chart,
      {
        caption: `Pitching moment${over} (${moment}) against angle of attack (\xB0)${air ? " at the cursor's Mach number and altitude" : ""}`,
        curve: byAngle,
        keys: MOMENT,
        at: angle,
        yUnit: moment,
        xUnit: "\xB0",
        label: "Pitching moment against angle of attack"
      }
    ),
    /* @__PURE__ */ jsx2(
      Chart,
      {
        caption: `Lift and drag${over} (${force}) against Mach number${atAir}`,
        curve: byMach,
        keys: LIFT_DRAG,
        at: mach,
        yUnit: force,
        xUnit: void 0,
        label: "Lift and drag against Mach number"
      }
    ),
    /* @__PURE__ */ jsx2(
      Chart,
      {
        caption: `Pitching moment${over} (${moment}) against Mach number${atAir}`,
        curve: byMach,
        keys: MOMENT,
        at: mach,
        yUnit: moment,
        xUnit: void 0,
        label: "Pitching moment against Mach number"
      }
    )
  ] });
}
registerAugment({
  id: "aero.pane.planning.aerodynamics",
  augments: "mode-sections.planning",
  label: "Aerodynamics",
  requires: "aero",
  component: PlanningAerodynamics
});
export {
  AERO,
  AERO_AVAILABLE_TOPIC,
  AERO_STATE_TOPIC,
  AerodynamicsComponent,
  aeroBadges,
  aeroDescentLayers
};
