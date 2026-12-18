globalThis.__GONOGO_PILOT_SOURCES__ = Object.assign(globalThis.__GONOGO_PILOT_SOURCES__ ?? {}, {"scansat.scan":"// src/Planning/scanModel.ts\nvar GRID_WIDTH = 360;\nvar GRID_HEIGHT = 180;\nvar GRID_WEIGHT = 41251.914;\nvar READOUT_CAP = 99.9;\nvar FOV_CAP = 20;\nvar WIDTH_CAP = 120;\nvar SOI_MARGIN = 1e5;\nvar DEGREES_TO_RADIANS = 0.0174532924;\nvar ROW_WEIGHT = Array.from(\n  { length: GRID_HEIGHT },\n  (_, y) => Math.cos((y - 90) * DEGREES_TO_RADIANS)\n);\nfunction surfaceScaleOf(bodyRadius, homeRadius) {\n  return Math.sqrt(Math.max(1, homeRadius / bodyRadius));\n}\nfunction roundHalfEven(x) {\n  const floor = Math.floor(x);\n  const diff = x - floor;\n  if (diff < 0.5) return floor;\n  if (diff > 0.5) return floor + 1;\n  return floor % 2 === 0 ? floor : floor + 1;\n}\nvar lonCell = (lon) => Math.floor(((lon + 360 + 180) % 360 + 360) % 360);\nvar latCell = (lat) => Math.floor(((lat + 180 + 90) % 180 + 180) % 180);\nfunction footprintAt(scanner, body, alt, row) {\n  const lowest = Math.max(0, Math.min(scanner.minAlt, body.soiRadius - SOI_MARGIN));\n  if (alt < lowest) return void 0;\n  if (alt > Math.min(scanner.maxAlt, body.soiRadius)) return void 0;\n  let fov = scanner.fov;\n  const best = Math.min(scanner.bestAlt, body.soiRadius);\n  if (alt < best) fov = alt / best * fov;\n  fov *= body.surfaceScale;\n  if (fov > FOV_CAP) fov = FOV_CAP;\n  const f = Math.trunc(fov);\n  let fovWide = fov * (1 / ROW_WEIGHT[row]);\n  if (fovWide > WIDTH_CAP) fovWide = WIDTH_CAP;\n  const w = Math.trunc(fovWide);\n  return {\n    down: f,\n    up: f + roundHalfEven(fov - f),\n    west: w,\n    east: w + roundHalfEven(fovWide - w)\n  };\n}\nfunction readoutOf(uncovered) {\n  if (uncovered <= 0) return 100;\n  return Math.max(0, Math.min(READOUT_CAP, 100 - uncovered * 100 / GRID_WEIGHT));\n}\nfunction cellIndexOf(lon, lat) {\n  let x = lon;\n  let y = lat;\n  if (y > GRID_HEIGHT - 1) {\n    y = 359 - y;\n    x += 180;\n    y = (y + 180) % 180;\n  } else if (y < 0) {\n    y = -y;\n    x += 180;\n    y = (y + 180) % 180;\n  }\n  if (x > GRID_WIDTH - 1 || x < 0) x = (x + 360) % 360;\n  return x * GRID_HEIGHT + y;\n}\nfunction forEachFootprintCell(lon, row, box, visit) {\n  for (let x = -box.west; x <= box.east; x++) {\n    const clamp = lon + x;\n    const wrapped = clamp > GRID_WIDTH - 1 || clamp < 0 ? (clamp + 360) % 360 : clamp;\n    for (let y = -box.down; y <= box.up; y++) visit(cellIndexOf(wrapped, row + y));\n  }\n}\nvar CoverageGrid = class _CoverageGrid {\n  covered;\n  uncoveredWeight;\n  added = 0;\n  constructor(covered) {\n    this.covered = covered ? covered.slice() : new Uint8Array(GRID_WIDTH * GRID_HEIGHT);\n    let weight = 0;\n    for (let x = 0; x < GRID_WIDTH; x++)\n      for (let y = 0; y < GRID_HEIGHT; y++)\n        if (this.covered[x * GRID_HEIGHT + y] === 0) weight += ROW_WEIGHT[y];\n    this.uncoveredWeight = weight;\n  }\n  /** The grid a `scansat.mask` payload's packed bits describe: one bit a cell, most significant first. */\n  static fromBits(bits) {\n    const covered = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);\n    for (let i = 0; i < covered.length; i++)\n      covered[i] = bits[i >> 3] >> 7 - (i & 7) & 1;\n    return new _CoverageGrid(covered);\n  }\n  /** How many cells have been covered since this grid was made, which a clone starts at none. */\n  get gained() {\n    return this.added;\n  }\n  /** A grid with the same cells covered, which scanning changes without changing this one. */\n  clone() {\n    return new _CoverageGrid(this.covered);\n  }\n  /** The coverage SCANsat's readout would show, in %. */\n  percent() {\n    return readoutOf(this.uncoveredWeight);\n  }\n  /** How many cells are covered. */\n  count() {\n    let n = 0;\n    for (const c of this.covered) n += c;\n    return n;\n  }\n  /** Covers one cell, given as it is before it is wrapped over the date line and the poles. */\n  cover(lon, lat) {\n    const i = cellIndexOf(lon, lat);\n    if (this.covered[i] === 0) {\n      this.covered[i] = 1;\n      this.added += 1;\n      this.uncoveredWeight -= ROW_WEIGHT[i % GRID_HEIGHT] ?? 0;\n    }\n  }\n  /** Covers a footprint centred on a cell. */\n  mark(lon, row, box) {\n    forEachFootprintCell(lon, row, box, (i) => {\n      if (this.covered[i] === 0) {\n        this.covered[i] = 1;\n        this.added += 1;\n        this.uncoveredWeight -= ROW_WEIGHT[i % GRID_HEIGHT] ?? 0;\n      }\n    });\n  }\n};\n\n// src/Planning/scanTypes.ts\nvar SCAN_STEP_TYPES = [\n  {\n    kind: \"scansat.scan.altimetry-low\",\n    bit: 1,\n    name: \"Scan low-resolution altimetry\",\n    noun: \"low-resolution altimetry\"\n  },\n  {\n    kind: \"scansat.scan.altimetry-high\",\n    bit: 2,\n    name: \"Scan high-resolution altimetry\",\n    noun: \"high-resolution altimetry\"\n  },\n  {\n    kind: \"scansat.scan.biome\",\n    bit: 8,\n    name: \"Scan biomes\",\n    noun: \"biome\"\n  },\n  {\n    kind: \"scansat.scan.anomaly\",\n    bit: 16,\n    name: \"Scan anomalies\",\n    noun: \"anomaly\"\n  },\n  {\n    kind: \"scansat.scan.resource-low\",\n    bit: 128,\n    name: \"Scan low-resolution resources\",\n    noun: \"low-resolution resource\"\n  },\n  {\n    kind: \"scansat.scan.resource-high\",\n    bit: 256,\n    name: \"Scan high-resolution resources\",\n    noun: \"high-resolution resource\"\n  }\n];\nvar COVERAGE_TYPES = [\n  ...SCAN_STEP_TYPES.map(({ bit, noun }) => ({ bit, noun })),\n  { bit: 4, noun: \"low-resolution visual\" },\n  { bit: 32, noun: \"anomaly detail\" },\n  { bit: 64, noun: \"high-resolution visual\" }\n].sort((x, y) => x.bit - y.bit);\nvar SCAN_STEP_KINDS = SCAN_STEP_TYPES.map(\n  (t) => t.kind\n);\nvar scanTypeOfKind = (kind) => SCAN_STEP_TYPES.find((t) => t.kind === kind);\n\n// src/Planning/terrain.ts\nvar TerrainGrid = class _TerrainGrid {\n  constructor(width, height, metres) {\n    this.width = width;\n    this.height = height;\n    this.metres = metres;\n  }\n  width;\n  height;\n  metres;\n  /** The grid a `scansat.height` payload's heights describe. */\n  static fromAnswer(answer) {\n    const raw = atob(answer.heights);\n    const bytes = new Uint8Array(raw.length);\n    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);\n    return new _TerrainGrid(\n      answer.width,\n      answer.height,\n      new Int16Array(bytes.buffer, 0, answer.width * answer.height)\n    );\n  }\n  cell(i, j) {\n    const wrapped = (i % this.width + this.width) % this.width;\n    const clamped = Math.min(Math.max(j, 0), this.height - 1);\n    return this.metres[wrapped * this.height + clamped];\n  }\n  /** The height of the highest ground in the grid, in metres above the datum. */\n  highest() {\n    let most = Number.NEGATIVE_INFINITY;\n    for (const m of this.metres) if (m > most) most = m;\n    return most;\n  }\n  /** The terrain height at a latitude and longitude in degrees, in metres above the datum, joined between the four nearest cells. */\n  heightAt(lat, lon) {\n    const x = (lon + 180) * this.width / 360;\n    const y = (lat + 90) * this.height / 180;\n    const i = Math.floor(x);\n    const j = Math.floor(y);\n    const fx = x - i;\n    const fy = y - j;\n    const low = this.cell(i, j) * (1 - fx) + this.cell(i + 1, j) * fx;\n    const high = this.cell(i, j + 1) * (1 - fx) + this.cell(i + 1, j + 1) * fx;\n    return low * (1 - fy) + high * fy;\n  }\n};\n\n// src/Planning/scanEnd.ts\nfunction placeOn(points, t) {\n  let hi = points.findIndex((p) => p.t >= t);\n  if (hi < 0) hi = points.length - 1;\n  if (hi === 0) return points[0].position;\n  const a = points[hi - 1];\n  const b = points[hi];\n  const h = b.t - a.t;\n  const u = (t - a.t) / h;\n  const u2 = u * u;\n  const u3 = u2 * u;\n  const at = (i) => (2 * u3 - 3 * u2 + 1) * a.position[i] + (u3 - 2 * u2 + u) * h * a.velocity[i] + (-2 * u3 + 3 * u2) * b.position[i] + (u3 - u2) * h * b.velocity[i];\n  return [at(0), at(1), at(2)];\n}\nfunction velocityOn(points, t) {\n  let hi = points.findIndex((p) => p.t >= t);\n  if (hi < 0) hi = points.length - 1;\n  if (hi === 0) return points[0].velocity;\n  const a = points[hi - 1];\n  const b = points[hi];\n  const h = b.t - a.t;\n  const u = (t - a.t) / h;\n  const u2 = u * u;\n  const at = (i) => (6 * u2 - 6 * u) * a.position[i] / h + (3 * u2 - 4 * u + 1) * a.velocity[i] + (-6 * u2 + 6 * u) * b.position[i] / h + (3 * u2 - 2 * u) * b.velocity[i];\n  return [at(0), at(1), at(2)];\n}\nvar apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);\nvar FAR = 60;\nvar NEAR = 15;\nvar CLOSE = 5;\nvar NEAR_BELOW = 2;\nvar CLOSE_BELOW = 0.5;\nvar AHEAD = 3600;\nvar ON_PATH = 1;\nvar ON_PATH_SPEED = 0.1;\nvar SAMPLE_MOST = 20;\nvar SAMPLE_LEAST = 0.25;\nvar HALF_CELL = Math.PI / 360;\nvar MILESTONES = [25, 50, 75, 90];\nvar decode = (text) => {\n  const raw = atob(text);\n  const out = new Uint8Array(raw.length);\n  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);\n  return out;\n};\nvar planes = /* @__PURE__ */ new WeakMap();\nasync function savedCoverage(link, body, type) {\n  let cache = planes.get(link);\n  if (!cache) {\n    cache = /* @__PURE__ */ new Map();\n    planes.set(link, cache);\n  }\n  const key = `${body}|${type}`;\n  let held = cache.get(key);\n  if (!held) {\n    const request = { plane: { body, type } };\n    held = link.send(request).then((answer) => CoverageGrid.fromBits(decode(answer.bits)));\n    cache.set(key, held);\n  }\n  return held;\n}\nvar terrains = /* @__PURE__ */ new WeakMap();\nasync function savedTerrain(link, body) {\n  let cache = terrains.get(link);\n  if (!cache) {\n    cache = /* @__PURE__ */ new Map();\n    terrains.set(link, cache);\n  }\n  let held = cache.get(body);\n  if (!held) {\n    const request = { height: { body } };\n    held = link.send(request).then((answer) => TerrainGrid.fromAnswer(answer));\n    cache.set(body, held);\n  }\n  return held;\n}\nvar switchedOn = (scanners, s) => scanners.filter((x) => s.devices?.some((d) => d.id === x.device && d.on === true));\nvar dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];\nvar turnRate = (pos, vel) => {\n  const r2 = dot(pos, pos);\n  const cx = pos[1] * vel[2] - pos[2] * vel[1];\n  const cy = pos[2] * vel[0] - pos[0] * vel[2];\n  const cz = pos[0] * vel[1] - pos[1] * vel[0];\n  return Math.sqrt(cx * cx + cy * cy + cz * cz) / r2;\n};\nvar scanWaitEnd = {\n  begin(step, context, settings, link) {\n    const type = scanTypeOfKind(step.kind);\n    const asked = step.inputs.coverage;\n    const target = typeof asked === \"object\" ? asked.magnitude : Number(asked);\n    const body = typeof step.inputs.body === \"string\" ? step.inputs.body : \"\";\n    const given = settings;\n    const scanners = (given?.scanners ?? []).filter((x) => type !== void 0 && (x.types & type.bit) !== 0).map((x) => ({ ...x, requireLight: x.requireLight && given?.daylightCheck !== false }));\n    let grid;\n    let last;\n    let started = 0;\n    let marked = 0;\n    const lastBox = /* @__PURE__ */ new Map();\n    let terrain;\n    let ahead;\n    const coast = async (from, to, ask2) => {\n      const end = ahead?.at(-1)?.t;\n      if (ahead && end !== void 0 && ahead[0].t <= from.t && end >= to) {\n        const near = apart(placeOn(ahead, from.t), from.position) <= ON_PATH && apart(velocityOn(ahead, from.t), from.velocity) <= ON_PATH_SPEED;\n        if (near) return { kind: \"path\", points: ahead };\n      }\n      const until = Math.max(to, Math.min(from.t + AHEAD, context.horizon));\n      let path = await ask2(from, until);\n      if (path.kind === \"refused\" && until > to) path = await ask2(from, to);\n      ahead = path.kind === \"path\" && path.points.length > 0 ? path.points : void 0;\n      return path;\n    };\n    const scan = async (from, active, to, covered, notes) => {\n      if (!context.coast) return { refused: \"No propagation provider can say where the craft goes\" };\n      const path = await coast(from, to, context.coast);\n      if (path.kind === \"refused\") return { refused: path.refusal };\n      const reached = path.points.at(-1)?.t ?? from.t;\n      if (reached < to - 1e-6) return { refused: \"The propagation provider's path ends before the scan does\" };\n      const figures = {\n        soiRadius: context.soiRadius,\n        surfaceScale: surfaceScaleOf(context.radius, given?.homeRadius ?? 0)\n      };\n      const h = Math.min(\n        SAMPLE_MOST,\n        Math.max(SAMPLE_LEAST, HALF_CELL / Math.max(turnRate(from.position, from.velocity), 1e-9))\n      );\n      const start = Math.atan2(from.position[1], from.position[0]);\n      const needsLight = active.some((x) => x.requireLight);\n      for (let t = from.t; t < to; ) {\n        t = Math.min(to, t + h);\n        const pos = placeOn(path.points, t);\n        const r = Math.hypot(pos[0], pos[1], pos[2]);\n        const alt = Math.max(0, r - context.radius);\n        const lat = Math.asin(pos[2] / r) * 180 / Math.PI;\n        const turned = (Math.atan2(pos[1], pos[0]) - start) * 180 / Math.PI;\n        const spin = context.rotationPeriod ? 360 * (t - from.t) / context.rotationPeriod : 0;\n        const lon = from.longitude + turned - spin;\n        const row = latCell(lat);\n        const column = lonCell(lon);\n        const sun = needsLight ? context.sunDirection(t) : void 0;\n        if (needsLight && sun === void 0) return { unknown: \"The position of the star is not known\" };\n        const lit = sun !== void 0 && dot(pos, sun) >= 0;\n        scanners.forEach((scanner, i) => {\n          if (!active.includes(scanner)) return;\n          if (scanner.requireLight && !lit) return;\n          const ground = terrain ? Math.max(0, terrain.heightAt(lat, lon)) : 0;\n          const above = alt - ground;\n          const boxes = [footprintAt(scanner, figures, alt, row)];\n          if (ground > 0 && above >= 0)\n            boxes.push(footprintAt(scanner, figures, above, row));\n          const key = `${column}|${row}|${boxes.map((b) => b ? `${b.down}.${b.up}.${b.west}.${b.east}` : \"-\").join(\"|\")}`;\n          if (lastBox.get(i) === key) return;\n          lastBox.set(i, key);\n          for (const box of boxes) if (box) covered.mark(column, row, box);\n        });\n        const share = covered.percent();\n        while (marked < MILESTONES.length && share >= MILESTONES[marked]) {\n          const milestone = MILESTONES[marked];\n          if (milestone > started && milestone < target)\n            notes.push({\n              t,\n              text: `Scan reaches`,\n              quantity: { magnitude: milestone, unit: \"%\" }\n            });\n          marked++;\n        }\n      }\n      return void 0;\n    };\n    const ask = async (s) => {\n      if (!type) return { done: false, cannotEnd: \"This is not a scan step\" };\n      if (Number.isNaN(target))\n        return { done: false, cannotEnd: \"The scan has no coverage to reach\" };\n      if (!given || !(given.homeRadius > 0))\n        return { done: false, cannotEnd: \"The home body's radius is not known\", unknown: true };\n      if (target > READOUT_CAP)\n        return {\n          done: false,\n          cannotEnd: \"The target is above what SCANsat shows until every cell is covered\"\n        };\n      if (scanners.length === 0)\n        return { done: false, cannotEnd: `No ${type.noun} scanner on this craft` };\n      if (s.body !== body)\n        return { done: false, cannotEnd: `The craft is about ${s.body}, not ${body}` };\n      if (!Number.isFinite(s.apoapsis))\n        return { done: false, cannotEnd: `The orbit of ${body} is not closed` };\n      if (scanners.some((x) => x.requireLight) && context.sunDirection(s.t) === void 0)\n        return { done: false, cannotEnd: \"The position of the star is not known\", unknown: true };\n      const notes = [];\n      if (!grid) {\n        if (!link)\n          return { done: false, cannotEnd: `No coverage of ${body} to start from`, unknown: true };\n        try {\n          grid = (await savedCoverage(link, body, type.bit)).clone();\n        } catch (e) {\n          return {\n            done: false,\n            cannotEnd: e instanceof Error ? e.message : `No coverage of ${body} to start from`,\n            unknown: true\n          };\n        }\n        try {\n          terrain = await savedTerrain(link, body);\n        } catch {\n          terrain = void 0;\n          notes.push({\n            t: s.t,\n            text: \"Terrain not known, scanner heights are taken from the datum\"\n          });\n        }\n        const ground = terrain ? Math.max(0, terrain.highest()) : 0;\n        const reaches = scanners.some(\n          (x) => s.apoapsis >= Math.max(0, Math.min(x.minAlt, context.soiRadius - 1e5)) && s.periapsis - ground <= Math.min(x.maxAlt, context.soiRadius)\n        );\n        if (!reaches)\n          return {\n            done: false,\n            cannotEnd: `The orbit of ${body} stays outside the heights of every ${type.noun} scanner`\n          };\n        started = grid.percent();\n        marked = MILESTONES.findIndex((m) => m > started);\n        if (marked < 0) marked = MILESTONES.length;\n        last = s;\n      }\n      const active = last && !last.effects.includes(\"no-scan\") ? switchedOn(scanners, last) : [];\n      if (last && s.t > last.t && active.length > 0) {\n        const stopped = await scan(last, active, s.t, grid, notes);\n        if (stopped?.unknown !== void 0)\n          return { done: false, cannotEnd: stopped.unknown, unknown: true, notes };\n        const refused = stopped?.refused;\n        if (refused !== void 0) {\n          const answer = { done: false, refused, cannotEnd: refused, unknown: true, notes };\n          return answer;\n        }\n      }\n      const off = s.effects.includes(\"no-scan\");\n      if (last && off !== last.effects.includes(\"no-scan\"))\n        notes.push({\n          t: s.t,\n          text: off ? \"Scanners stop, no charge\" : \"Scanners restart\"\n        });\n      last = s;\n      if (target <= 0)\n        return grid.gained > 0 ? { done: true, notes } : { done: false, holdFor: NEAR, notes };\n      const share = grid.percent();\n      if (share >= target - 1e-9) return { done: true, notes };\n      const left = target - share;\n      return {\n        done: false,\n        holdFor: left < CLOSE_BELOW ? CLOSE : left < NEAR_BELOW ? NEAR : FAR,\n        notes\n      };\n    };\n    return { step: ask };\n  }\n};\n\n// src/Planning/coverageSource.ts\nvar COVERED = (bit) => `scansat.covered.${bit}`;\nvar HALF_CELL2 = 0.5;\nvar MOST_SAMPLES = 720;\nvar RAD = Math.PI / 180;\nvar onBody = (latitude, longitude) => [\n  Math.cos(latitude * RAD) * Math.cos(longitude * RAD),\n  Math.cos(latitude * RAD) * Math.sin(longitude * RAD),\n  Math.sin(latitude * RAD)\n];\nfunction bitsOf(types) {\n  const out = [];\n  for (let bit = 1; bit <= types; bit *= 2) if ((types & bit) !== 0) out.push(bit);\n  return out;\n}\nfunction coveredBits(scanners) {\n  const kept = new Set(COVERAGE_TYPES.map((t) => t.bit));\n  return [...new Set(scanners.flatMap((x) => bitsOf(x.types)))].filter((bit) => kept.has(bit)).sort((a, b) => a - b);\n}\nvar scanCoverageSource = {\n  begin(given, link) {\n    const settings = given;\n    const scanners = (settings?.scanners ?? []).map((x) => ({\n      ...x,\n      requireLight: x.requireLight && settings?.daylightCheck !== false\n    }));\n    const bits = coveredBits(scanners);\n    const grids = /* @__PURE__ */ new Map();\n    const terrains2 = /* @__PURE__ */ new Map();\n    let last;\n    const prepare = async (body) => {\n      if (!link) return;\n      const reach = link;\n      for (const bit of bits) {\n        if (grids.has(`${body}|${bit}`)) continue;\n        try {\n          grids.set(`${body}|${bit}`, (await savedCoverage(reach, body, bit)).clone());\n        } catch {\n        }\n      }\n      if (!terrains2.has(body)) {\n        try {\n          terrains2.set(body, await savedTerrain(reach, body));\n        } catch {\n        }\n      }\n    };\n    const step = (state, seconds) => {\n      const out = {};\n      const figures = settings?.bodies[state.body];\n      const lit = state.up && state.sunDirection ? state.up[0] * state.sunDirection[0] + state.up[1] * state.sunDirection[1] + state.up[2] * state.sunDirection[2] >= 0 : void 0;\n      const here = state.place ? onBody(state.place.latitude, state.place.longitude) : void 0;\n      const from = last && last.body === state.body ? last : void 0;\n      for (const bit of bits) {\n        const taking = scanners.filter((x) => (x.types & bit) !== 0);\n        const states = taking.map((x) => state.on(x.device));\n        const key = COVERED(bit);\n        if (states.some((s) => s === void 0)) {\n          out[key] = null;\n          continue;\n        }\n        const active = taking.filter((_, i) => states[i] === true);\n        if (active.length === 0) {\n          out[key] = 0;\n          continue;\n        }\n        const grid = grids.get(`${state.body}|${bit}`);\n        if (!here || !grid || !figures || !(settings && settings.homeRadius > 0)) {\n          out[key] = null;\n          continue;\n        }\n        if (active.some((x) => x.requireLight) && lit === void 0) {\n          out[key] = null;\n          continue;\n        }\n        if (!(seconds > 0)) {\n          out[key] = 0;\n          continue;\n        }\n        const body = {\n          soiRadius: figures.soiRadius,\n          surfaceScale: surfaceScaleOf(figures.radius, settings.homeRadius)\n        };\n        const terrain = terrains2.get(state.body);\n        const before = grid.percent();\n        const arc = from ? Math.acos(Math.max(-1, Math.min(1, from.at[0] * here[0] + from.at[1] * here[1] + from.at[2] * here[2]))) : 0;\n        const samples = from ? Math.min(MOST_SAMPLES, Math.max(1, Math.ceil(arc / RAD / HALF_CELL2))) : 1;\n        for (let n = 1; n <= samples; n++) {\n          const f = n / samples;\n          const a = from && arc > 1e-12 ? Math.sin((1 - f) * arc) / Math.sin(arc) : 0;\n          const b = from && arc > 1e-12 ? Math.sin(f * arc) / Math.sin(arc) : 1;\n          const p = from ? [a * from.at[0] + b * here[0], a * from.at[1] + b * here[1], a * from.at[2] + b * here[2]] : here;\n          const latitude = Math.asin(Math.max(-1, Math.min(1, p[2]))) / RAD;\n          const longitude = Math.atan2(p[1], p[0]) / RAD;\n          const altitude = from ? from.altitude + (state.altitude - from.altitude) * f : state.altitude;\n          const row = latCell(latitude);\n          const column = lonCell(longitude);\n          const ground = terrain ? Math.max(0, terrain.heightAt(latitude, longitude)) : 0;\n          for (const scanner of active) {\n            if (scanner.requireLight && lit !== true) continue;\n            const box = footprintAt(scanner, body, altitude, row);\n            if (box) grid.mark(column, row, box);\n            if (ground > 0 && altitude - ground >= 0) {\n              const lower = footprintAt(scanner, body, altitude - ground, row);\n              if (lower) grid.mark(column, row, lower);\n            }\n          }\n        }\n        const gained = grid.percent() - before;\n        out[key] = gained / seconds;\n      }\n      last = here ? { body: state.body, t: state.t, at: here, altitude: state.altitude } : void 0;\n      return out;\n    };\n    return { prepare, step };\n  }\n};\nexport {\n  scanCoverageSource,\n  scanWaitEnd\n};\n","scansat.coverage":"// src/Planning/scanModel.ts\nvar GRID_WIDTH = 360;\nvar GRID_HEIGHT = 180;\nvar GRID_WEIGHT = 41251.914;\nvar READOUT_CAP = 99.9;\nvar FOV_CAP = 20;\nvar WIDTH_CAP = 120;\nvar SOI_MARGIN = 1e5;\nvar DEGREES_TO_RADIANS = 0.0174532924;\nvar ROW_WEIGHT = Array.from(\n  { length: GRID_HEIGHT },\n  (_, y) => Math.cos((y - 90) * DEGREES_TO_RADIANS)\n);\nfunction surfaceScaleOf(bodyRadius, homeRadius) {\n  return Math.sqrt(Math.max(1, homeRadius / bodyRadius));\n}\nfunction roundHalfEven(x) {\n  const floor = Math.floor(x);\n  const diff = x - floor;\n  if (diff < 0.5) return floor;\n  if (diff > 0.5) return floor + 1;\n  return floor % 2 === 0 ? floor : floor + 1;\n}\nvar lonCell = (lon) => Math.floor(((lon + 360 + 180) % 360 + 360) % 360);\nvar latCell = (lat) => Math.floor(((lat + 180 + 90) % 180 + 180) % 180);\nfunction footprintAt(scanner, body, alt, row) {\n  const lowest = Math.max(0, Math.min(scanner.minAlt, body.soiRadius - SOI_MARGIN));\n  if (alt < lowest) return void 0;\n  if (alt > Math.min(scanner.maxAlt, body.soiRadius)) return void 0;\n  let fov = scanner.fov;\n  const best = Math.min(scanner.bestAlt, body.soiRadius);\n  if (alt < best) fov = alt / best * fov;\n  fov *= body.surfaceScale;\n  if (fov > FOV_CAP) fov = FOV_CAP;\n  const f = Math.trunc(fov);\n  let fovWide = fov * (1 / ROW_WEIGHT[row]);\n  if (fovWide > WIDTH_CAP) fovWide = WIDTH_CAP;\n  const w = Math.trunc(fovWide);\n  return {\n    down: f,\n    up: f + roundHalfEven(fov - f),\n    west: w,\n    east: w + roundHalfEven(fovWide - w)\n  };\n}\nfunction readoutOf(uncovered) {\n  if (uncovered <= 0) return 100;\n  return Math.max(0, Math.min(READOUT_CAP, 100 - uncovered * 100 / GRID_WEIGHT));\n}\nfunction cellIndexOf(lon, lat) {\n  let x = lon;\n  let y = lat;\n  if (y > GRID_HEIGHT - 1) {\n    y = 359 - y;\n    x += 180;\n    y = (y + 180) % 180;\n  } else if (y < 0) {\n    y = -y;\n    x += 180;\n    y = (y + 180) % 180;\n  }\n  if (x > GRID_WIDTH - 1 || x < 0) x = (x + 360) % 360;\n  return x * GRID_HEIGHT + y;\n}\nfunction forEachFootprintCell(lon, row, box, visit) {\n  for (let x = -box.west; x <= box.east; x++) {\n    const clamp = lon + x;\n    const wrapped = clamp > GRID_WIDTH - 1 || clamp < 0 ? (clamp + 360) % 360 : clamp;\n    for (let y = -box.down; y <= box.up; y++) visit(cellIndexOf(wrapped, row + y));\n  }\n}\nvar CoverageGrid = class _CoverageGrid {\n  covered;\n  uncoveredWeight;\n  added = 0;\n  constructor(covered) {\n    this.covered = covered ? covered.slice() : new Uint8Array(GRID_WIDTH * GRID_HEIGHT);\n    let weight = 0;\n    for (let x = 0; x < GRID_WIDTH; x++)\n      for (let y = 0; y < GRID_HEIGHT; y++)\n        if (this.covered[x * GRID_HEIGHT + y] === 0) weight += ROW_WEIGHT[y];\n    this.uncoveredWeight = weight;\n  }\n  /** The grid a `scansat.mask` payload's packed bits describe: one bit a cell, most significant first. */\n  static fromBits(bits) {\n    const covered = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);\n    for (let i = 0; i < covered.length; i++)\n      covered[i] = bits[i >> 3] >> 7 - (i & 7) & 1;\n    return new _CoverageGrid(covered);\n  }\n  /** How many cells have been covered since this grid was made, which a clone starts at none. */\n  get gained() {\n    return this.added;\n  }\n  /** A grid with the same cells covered, which scanning changes without changing this one. */\n  clone() {\n    return new _CoverageGrid(this.covered);\n  }\n  /** The coverage SCANsat's readout would show, in %. */\n  percent() {\n    return readoutOf(this.uncoveredWeight);\n  }\n  /** How many cells are covered. */\n  count() {\n    let n = 0;\n    for (const c of this.covered) n += c;\n    return n;\n  }\n  /** Covers one cell, given as it is before it is wrapped over the date line and the poles. */\n  cover(lon, lat) {\n    const i = cellIndexOf(lon, lat);\n    if (this.covered[i] === 0) {\n      this.covered[i] = 1;\n      this.added += 1;\n      this.uncoveredWeight -= ROW_WEIGHT[i % GRID_HEIGHT] ?? 0;\n    }\n  }\n  /** Covers a footprint centred on a cell. */\n  mark(lon, row, box) {\n    forEachFootprintCell(lon, row, box, (i) => {\n      if (this.covered[i] === 0) {\n        this.covered[i] = 1;\n        this.added += 1;\n        this.uncoveredWeight -= ROW_WEIGHT[i % GRID_HEIGHT] ?? 0;\n      }\n    });\n  }\n};\n\n// src/Planning/scanTypes.ts\nvar SCAN_STEP_TYPES = [\n  {\n    kind: \"scansat.scan.altimetry-low\",\n    bit: 1,\n    name: \"Scan low-resolution altimetry\",\n    noun: \"low-resolution altimetry\"\n  },\n  {\n    kind: \"scansat.scan.altimetry-high\",\n    bit: 2,\n    name: \"Scan high-resolution altimetry\",\n    noun: \"high-resolution altimetry\"\n  },\n  {\n    kind: \"scansat.scan.biome\",\n    bit: 8,\n    name: \"Scan biomes\",\n    noun: \"biome\"\n  },\n  {\n    kind: \"scansat.scan.anomaly\",\n    bit: 16,\n    name: \"Scan anomalies\",\n    noun: \"anomaly\"\n  },\n  {\n    kind: \"scansat.scan.resource-low\",\n    bit: 128,\n    name: \"Scan low-resolution resources\",\n    noun: \"low-resolution resource\"\n  },\n  {\n    kind: \"scansat.scan.resource-high\",\n    bit: 256,\n    name: \"Scan high-resolution resources\",\n    noun: \"high-resolution resource\"\n  }\n];\nvar COVERAGE_TYPES = [\n  ...SCAN_STEP_TYPES.map(({ bit, noun }) => ({ bit, noun })),\n  { bit: 4, noun: \"low-resolution visual\" },\n  { bit: 32, noun: \"anomaly detail\" },\n  { bit: 64, noun: \"high-resolution visual\" }\n].sort((x, y) => x.bit - y.bit);\nvar SCAN_STEP_KINDS = SCAN_STEP_TYPES.map(\n  (t) => t.kind\n);\nvar scanTypeOfKind = (kind) => SCAN_STEP_TYPES.find((t) => t.kind === kind);\n\n// src/Planning/terrain.ts\nvar TerrainGrid = class _TerrainGrid {\n  constructor(width, height, metres) {\n    this.width = width;\n    this.height = height;\n    this.metres = metres;\n  }\n  width;\n  height;\n  metres;\n  /** The grid a `scansat.height` payload's heights describe. */\n  static fromAnswer(answer) {\n    const raw = atob(answer.heights);\n    const bytes = new Uint8Array(raw.length);\n    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);\n    return new _TerrainGrid(\n      answer.width,\n      answer.height,\n      new Int16Array(bytes.buffer, 0, answer.width * answer.height)\n    );\n  }\n  cell(i, j) {\n    const wrapped = (i % this.width + this.width) % this.width;\n    const clamped = Math.min(Math.max(j, 0), this.height - 1);\n    return this.metres[wrapped * this.height + clamped];\n  }\n  /** The height of the highest ground in the grid, in metres above the datum. */\n  highest() {\n    let most = Number.NEGATIVE_INFINITY;\n    for (const m of this.metres) if (m > most) most = m;\n    return most;\n  }\n  /** The terrain height at a latitude and longitude in degrees, in metres above the datum, joined between the four nearest cells. */\n  heightAt(lat, lon) {\n    const x = (lon + 180) * this.width / 360;\n    const y = (lat + 90) * this.height / 180;\n    const i = Math.floor(x);\n    const j = Math.floor(y);\n    const fx = x - i;\n    const fy = y - j;\n    const low = this.cell(i, j) * (1 - fx) + this.cell(i + 1, j) * fx;\n    const high = this.cell(i, j + 1) * (1 - fx) + this.cell(i + 1, j + 1) * fx;\n    return low * (1 - fy) + high * fy;\n  }\n};\n\n// src/Planning/scanEnd.ts\nfunction placeOn(points, t) {\n  let hi = points.findIndex((p) => p.t >= t);\n  if (hi < 0) hi = points.length - 1;\n  if (hi === 0) return points[0].position;\n  const a = points[hi - 1];\n  const b = points[hi];\n  const h = b.t - a.t;\n  const u = (t - a.t) / h;\n  const u2 = u * u;\n  const u3 = u2 * u;\n  const at = (i) => (2 * u3 - 3 * u2 + 1) * a.position[i] + (u3 - 2 * u2 + u) * h * a.velocity[i] + (-2 * u3 + 3 * u2) * b.position[i] + (u3 - u2) * h * b.velocity[i];\n  return [at(0), at(1), at(2)];\n}\nfunction velocityOn(points, t) {\n  let hi = points.findIndex((p) => p.t >= t);\n  if (hi < 0) hi = points.length - 1;\n  if (hi === 0) return points[0].velocity;\n  const a = points[hi - 1];\n  const b = points[hi];\n  const h = b.t - a.t;\n  const u = (t - a.t) / h;\n  const u2 = u * u;\n  const at = (i) => (6 * u2 - 6 * u) * a.position[i] / h + (3 * u2 - 4 * u + 1) * a.velocity[i] + (-6 * u2 + 6 * u) * b.position[i] / h + (3 * u2 - 2 * u) * b.velocity[i];\n  return [at(0), at(1), at(2)];\n}\nvar apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);\nvar FAR = 60;\nvar NEAR = 15;\nvar CLOSE = 5;\nvar NEAR_BELOW = 2;\nvar CLOSE_BELOW = 0.5;\nvar AHEAD = 3600;\nvar ON_PATH = 1;\nvar ON_PATH_SPEED = 0.1;\nvar SAMPLE_MOST = 20;\nvar SAMPLE_LEAST = 0.25;\nvar HALF_CELL = Math.PI / 360;\nvar MILESTONES = [25, 50, 75, 90];\nvar decode = (text) => {\n  const raw = atob(text);\n  const out = new Uint8Array(raw.length);\n  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);\n  return out;\n};\nvar planes = /* @__PURE__ */ new WeakMap();\nasync function savedCoverage(link, body, type) {\n  let cache = planes.get(link);\n  if (!cache) {\n    cache = /* @__PURE__ */ new Map();\n    planes.set(link, cache);\n  }\n  const key = `${body}|${type}`;\n  let held = cache.get(key);\n  if (!held) {\n    const request = { plane: { body, type } };\n    held = link.send(request).then((answer) => CoverageGrid.fromBits(decode(answer.bits)));\n    cache.set(key, held);\n  }\n  return held;\n}\nvar terrains = /* @__PURE__ */ new WeakMap();\nasync function savedTerrain(link, body) {\n  let cache = terrains.get(link);\n  if (!cache) {\n    cache = /* @__PURE__ */ new Map();\n    terrains.set(link, cache);\n  }\n  let held = cache.get(body);\n  if (!held) {\n    const request = { height: { body } };\n    held = link.send(request).then((answer) => TerrainGrid.fromAnswer(answer));\n    cache.set(body, held);\n  }\n  return held;\n}\nvar switchedOn = (scanners, s) => scanners.filter((x) => s.devices?.some((d) => d.id === x.device && d.on === true));\nvar dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];\nvar turnRate = (pos, vel) => {\n  const r2 = dot(pos, pos);\n  const cx = pos[1] * vel[2] - pos[2] * vel[1];\n  const cy = pos[2] * vel[0] - pos[0] * vel[2];\n  const cz = pos[0] * vel[1] - pos[1] * vel[0];\n  return Math.sqrt(cx * cx + cy * cy + cz * cz) / r2;\n};\nvar scanWaitEnd = {\n  begin(step, context, settings, link) {\n    const type = scanTypeOfKind(step.kind);\n    const asked = step.inputs.coverage;\n    const target = typeof asked === \"object\" ? asked.magnitude : Number(asked);\n    const body = typeof step.inputs.body === \"string\" ? step.inputs.body : \"\";\n    const given = settings;\n    const scanners = (given?.scanners ?? []).filter((x) => type !== void 0 && (x.types & type.bit) !== 0).map((x) => ({ ...x, requireLight: x.requireLight && given?.daylightCheck !== false }));\n    let grid;\n    let last;\n    let started = 0;\n    let marked = 0;\n    const lastBox = /* @__PURE__ */ new Map();\n    let terrain;\n    let ahead;\n    const coast = async (from, to, ask2) => {\n      const end = ahead?.at(-1)?.t;\n      if (ahead && end !== void 0 && ahead[0].t <= from.t && end >= to) {\n        const near = apart(placeOn(ahead, from.t), from.position) <= ON_PATH && apart(velocityOn(ahead, from.t), from.velocity) <= ON_PATH_SPEED;\n        if (near) return { kind: \"path\", points: ahead };\n      }\n      const until = Math.max(to, Math.min(from.t + AHEAD, context.horizon));\n      let path = await ask2(from, until);\n      if (path.kind === \"refused\" && until > to) path = await ask2(from, to);\n      ahead = path.kind === \"path\" && path.points.length > 0 ? path.points : void 0;\n      return path;\n    };\n    const scan = async (from, active, to, covered, notes) => {\n      if (!context.coast) return { refused: \"No propagation provider can say where the craft goes\" };\n      const path = await coast(from, to, context.coast);\n      if (path.kind === \"refused\") return { refused: path.refusal };\n      const reached = path.points.at(-1)?.t ?? from.t;\n      if (reached < to - 1e-6) return { refused: \"The propagation provider's path ends before the scan does\" };\n      const figures = {\n        soiRadius: context.soiRadius,\n        surfaceScale: surfaceScaleOf(context.radius, given?.homeRadius ?? 0)\n      };\n      const h = Math.min(\n        SAMPLE_MOST,\n        Math.max(SAMPLE_LEAST, HALF_CELL / Math.max(turnRate(from.position, from.velocity), 1e-9))\n      );\n      const start = Math.atan2(from.position[1], from.position[0]);\n      const needsLight = active.some((x) => x.requireLight);\n      for (let t = from.t; t < to; ) {\n        t = Math.min(to, t + h);\n        const pos = placeOn(path.points, t);\n        const r = Math.hypot(pos[0], pos[1], pos[2]);\n        const alt = Math.max(0, r - context.radius);\n        const lat = Math.asin(pos[2] / r) * 180 / Math.PI;\n        const turned = (Math.atan2(pos[1], pos[0]) - start) * 180 / Math.PI;\n        const spin = context.rotationPeriod ? 360 * (t - from.t) / context.rotationPeriod : 0;\n        const lon = from.longitude + turned - spin;\n        const row = latCell(lat);\n        const column = lonCell(lon);\n        const sun = needsLight ? context.sunDirection(t) : void 0;\n        if (needsLight && sun === void 0) return { unknown: \"The position of the star is not known\" };\n        const lit = sun !== void 0 && dot(pos, sun) >= 0;\n        scanners.forEach((scanner, i) => {\n          if (!active.includes(scanner)) return;\n          if (scanner.requireLight && !lit) return;\n          const ground = terrain ? Math.max(0, terrain.heightAt(lat, lon)) : 0;\n          const above = alt - ground;\n          const boxes = [footprintAt(scanner, figures, alt, row)];\n          if (ground > 0 && above >= 0)\n            boxes.push(footprintAt(scanner, figures, above, row));\n          const key = `${column}|${row}|${boxes.map((b) => b ? `${b.down}.${b.up}.${b.west}.${b.east}` : \"-\").join(\"|\")}`;\n          if (lastBox.get(i) === key) return;\n          lastBox.set(i, key);\n          for (const box of boxes) if (box) covered.mark(column, row, box);\n        });\n        const share = covered.percent();\n        while (marked < MILESTONES.length && share >= MILESTONES[marked]) {\n          const milestone = MILESTONES[marked];\n          if (milestone > started && milestone < target)\n            notes.push({\n              t,\n              text: `Scan reaches`,\n              quantity: { magnitude: milestone, unit: \"%\" }\n            });\n          marked++;\n        }\n      }\n      return void 0;\n    };\n    const ask = async (s) => {\n      if (!type) return { done: false, cannotEnd: \"This is not a scan step\" };\n      if (Number.isNaN(target))\n        return { done: false, cannotEnd: \"The scan has no coverage to reach\" };\n      if (!given || !(given.homeRadius > 0))\n        return { done: false, cannotEnd: \"The home body's radius is not known\", unknown: true };\n      if (target > READOUT_CAP)\n        return {\n          done: false,\n          cannotEnd: \"The target is above what SCANsat shows until every cell is covered\"\n        };\n      if (scanners.length === 0)\n        return { done: false, cannotEnd: `No ${type.noun} scanner on this craft` };\n      if (s.body !== body)\n        return { done: false, cannotEnd: `The craft is about ${s.body}, not ${body}` };\n      if (!Number.isFinite(s.apoapsis))\n        return { done: false, cannotEnd: `The orbit of ${body} is not closed` };\n      if (scanners.some((x) => x.requireLight) && context.sunDirection(s.t) === void 0)\n        return { done: false, cannotEnd: \"The position of the star is not known\", unknown: true };\n      const notes = [];\n      if (!grid) {\n        if (!link)\n          return { done: false, cannotEnd: `No coverage of ${body} to start from`, unknown: true };\n        try {\n          grid = (await savedCoverage(link, body, type.bit)).clone();\n        } catch (e) {\n          return {\n            done: false,\n            cannotEnd: e instanceof Error ? e.message : `No coverage of ${body} to start from`,\n            unknown: true\n          };\n        }\n        try {\n          terrain = await savedTerrain(link, body);\n        } catch {\n          terrain = void 0;\n          notes.push({\n            t: s.t,\n            text: \"Terrain not known, scanner heights are taken from the datum\"\n          });\n        }\n        const ground = terrain ? Math.max(0, terrain.highest()) : 0;\n        const reaches = scanners.some(\n          (x) => s.apoapsis >= Math.max(0, Math.min(x.minAlt, context.soiRadius - 1e5)) && s.periapsis - ground <= Math.min(x.maxAlt, context.soiRadius)\n        );\n        if (!reaches)\n          return {\n            done: false,\n            cannotEnd: `The orbit of ${body} stays outside the heights of every ${type.noun} scanner`\n          };\n        started = grid.percent();\n        marked = MILESTONES.findIndex((m) => m > started);\n        if (marked < 0) marked = MILESTONES.length;\n        last = s;\n      }\n      const active = last && !last.effects.includes(\"no-scan\") ? switchedOn(scanners, last) : [];\n      if (last && s.t > last.t && active.length > 0) {\n        const stopped = await scan(last, active, s.t, grid, notes);\n        if (stopped?.unknown !== void 0)\n          return { done: false, cannotEnd: stopped.unknown, unknown: true, notes };\n        const refused = stopped?.refused;\n        if (refused !== void 0) {\n          const answer = { done: false, refused, cannotEnd: refused, unknown: true, notes };\n          return answer;\n        }\n      }\n      const off = s.effects.includes(\"no-scan\");\n      if (last && off !== last.effects.includes(\"no-scan\"))\n        notes.push({\n          t: s.t,\n          text: off ? \"Scanners stop, no charge\" : \"Scanners restart\"\n        });\n      last = s;\n      if (target <= 0)\n        return grid.gained > 0 ? { done: true, notes } : { done: false, holdFor: NEAR, notes };\n      const share = grid.percent();\n      if (share >= target - 1e-9) return { done: true, notes };\n      const left = target - share;\n      return {\n        done: false,\n        holdFor: left < CLOSE_BELOW ? CLOSE : left < NEAR_BELOW ? NEAR : FAR,\n        notes\n      };\n    };\n    return { step: ask };\n  }\n};\n\n// src/Planning/coverageSource.ts\nvar COVERED = (bit) => `scansat.covered.${bit}`;\nvar HALF_CELL2 = 0.5;\nvar MOST_SAMPLES = 720;\nvar RAD = Math.PI / 180;\nvar onBody = (latitude, longitude) => [\n  Math.cos(latitude * RAD) * Math.cos(longitude * RAD),\n  Math.cos(latitude * RAD) * Math.sin(longitude * RAD),\n  Math.sin(latitude * RAD)\n];\nfunction bitsOf(types) {\n  const out = [];\n  for (let bit = 1; bit <= types; bit *= 2) if ((types & bit) !== 0) out.push(bit);\n  return out;\n}\nfunction coveredBits(scanners) {\n  const kept = new Set(COVERAGE_TYPES.map((t) => t.bit));\n  return [...new Set(scanners.flatMap((x) => bitsOf(x.types)))].filter((bit) => kept.has(bit)).sort((a, b) => a - b);\n}\nvar scanCoverageSource = {\n  begin(given, link) {\n    const settings = given;\n    const scanners = (settings?.scanners ?? []).map((x) => ({\n      ...x,\n      requireLight: x.requireLight && settings?.daylightCheck !== false\n    }));\n    const bits = coveredBits(scanners);\n    const grids = /* @__PURE__ */ new Map();\n    const terrains2 = /* @__PURE__ */ new Map();\n    let last;\n    const prepare = async (body) => {\n      if (!link) return;\n      const reach = link;\n      for (const bit of bits) {\n        if (grids.has(`${body}|${bit}`)) continue;\n        try {\n          grids.set(`${body}|${bit}`, (await savedCoverage(reach, body, bit)).clone());\n        } catch {\n        }\n      }\n      if (!terrains2.has(body)) {\n        try {\n          terrains2.set(body, await savedTerrain(reach, body));\n        } catch {\n        }\n      }\n    };\n    const step = (state, seconds) => {\n      const out = {};\n      const figures = settings?.bodies[state.body];\n      const lit = state.up && state.sunDirection ? state.up[0] * state.sunDirection[0] + state.up[1] * state.sunDirection[1] + state.up[2] * state.sunDirection[2] >= 0 : void 0;\n      const here = state.place ? onBody(state.place.latitude, state.place.longitude) : void 0;\n      const from = last && last.body === state.body ? last : void 0;\n      for (const bit of bits) {\n        const taking = scanners.filter((x) => (x.types & bit) !== 0);\n        const states = taking.map((x) => state.on(x.device));\n        const key = COVERED(bit);\n        if (states.some((s) => s === void 0)) {\n          out[key] = null;\n          continue;\n        }\n        const active = taking.filter((_, i) => states[i] === true);\n        if (active.length === 0) {\n          out[key] = 0;\n          continue;\n        }\n        const grid = grids.get(`${state.body}|${bit}`);\n        if (!here || !grid || !figures || !(settings && settings.homeRadius > 0)) {\n          out[key] = null;\n          continue;\n        }\n        if (active.some((x) => x.requireLight) && lit === void 0) {\n          out[key] = null;\n          continue;\n        }\n        if (!(seconds > 0)) {\n          out[key] = 0;\n          continue;\n        }\n        const body = {\n          soiRadius: figures.soiRadius,\n          surfaceScale: surfaceScaleOf(figures.radius, settings.homeRadius)\n        };\n        const terrain = terrains2.get(state.body);\n        const before = grid.percent();\n        const arc = from ? Math.acos(Math.max(-1, Math.min(1, from.at[0] * here[0] + from.at[1] * here[1] + from.at[2] * here[2]))) : 0;\n        const samples = from ? Math.min(MOST_SAMPLES, Math.max(1, Math.ceil(arc / RAD / HALF_CELL2))) : 1;\n        for (let n = 1; n <= samples; n++) {\n          const f = n / samples;\n          const a = from && arc > 1e-12 ? Math.sin((1 - f) * arc) / Math.sin(arc) : 0;\n          const b = from && arc > 1e-12 ? Math.sin(f * arc) / Math.sin(arc) : 1;\n          const p = from ? [a * from.at[0] + b * here[0], a * from.at[1] + b * here[1], a * from.at[2] + b * here[2]] : here;\n          const latitude = Math.asin(Math.max(-1, Math.min(1, p[2]))) / RAD;\n          const longitude = Math.atan2(p[1], p[0]) / RAD;\n          const altitude = from ? from.altitude + (state.altitude - from.altitude) * f : state.altitude;\n          const row = latCell(latitude);\n          const column = lonCell(longitude);\n          const ground = terrain ? Math.max(0, terrain.heightAt(latitude, longitude)) : 0;\n          for (const scanner of active) {\n            if (scanner.requireLight && lit !== true) continue;\n            const box = footprintAt(scanner, body, altitude, row);\n            if (box) grid.mark(column, row, box);\n            if (ground > 0 && altitude - ground >= 0) {\n              const lower = footprintAt(scanner, body, altitude - ground, row);\n              if (lower) grid.mark(column, row, lower);\n            }\n          }\n        }\n        const gained = grid.percent() - before;\n        out[key] = gained / seconds;\n      }\n      last = here ? { body: state.body, t: state.t, at: here, altitude: state.altitude } : void 0;\n      return out;\n    };\n    return { prepare, step };\n  }\n};\nexport {\n  scanCoverageSource,\n  scanWaitEnd\n};\n"});
// src/ScanCoverage/coverageSources.ts
import { registerCoverageSource } from "@ksp-gonogo/sitrep-sdk";

// src/schema.ts
var SCAN_TYPE = {
  AltimetryLoRes: 1,
  AltimetryHiRes: 2,
  VisualLoRes: 4,
  Biome: 8,
  Anomaly: 16,
  AnomalyDetail: 32,
  VisualHiRes: 64,
  ResourceLoRes: 128,
  ResourceHiRes: 256
};

// src/ScanCoverage/coverageSources.ts
var COVERAGE_SCAN_TYPES = [
  {
    type: SCAN_TYPE.AltimetryLoRes,
    layerId: "scansat:AltimetryLoRes",
    weight: 192
  },
  {
    type: SCAN_TYPE.AltimetryHiRes,
    layerId: "scansat:AltimetryHiRes",
    weight: 255
  },
  { type: SCAN_TYPE.Biome, layerId: "scansat:Biome", weight: 255 },
  {
    type: SCAN_TYPE.ResourceLoRes,
    layerId: "scansat:ResourceLoRes",
    weight: 192
  },
  {
    type: SCAN_TYPE.ResourceHiRes,
    layerId: "scansat:ResourceHiRes",
    weight: 255
  }
];
function registerScanCoverageSources() {
  for (const { layerId, weight } of COVERAGE_SCAN_TYPES) {
    registerCoverageSource({ id: layerId, weight });
  }
}

// src/Scanning/index.tsx
import {
  getBody as getBody2,
  observedValue as observedValue2,
  registerComponent,
  useStream as useStream2,
  useTelemetry as useTelemetry4,
  value as value2
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge,
  Card,
  Cluster,
  EmptyState,
  Grid,
  LockScope,
  Meter,
  magnitudeOf as magnitudeOf2,
  NULL_DISPLAY,
  Panel,
  Section,
  Stack,
  Text,
  Unit as Unit2,
  WidgetScopeProvider
} from "@ksp-gonogo/ui-kit";
import { useMemo as useMemo2 } from "react";

// src/ScanCoverage/useSavedLayer.ts
import { getActiveTelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useState } from "react";
function useSavedLayer(topic) {
  const [payload, setPayload] = useState(void 0);
  const [retry, setRetry] = useState(0);
  const key = typeof topic === "string" ? topic : topic?.join("\n");
  useEffect(() => {
    setPayload(void 0);
    const topics = typeof topic === "string" ? [topic] : topic ?? [];
    if (topics.length === 0) return;
    const client = getActiveTelemetryClient();
    if (!client) {
      const again = setTimeout(() => setRetry((n) => n + 1), 250);
      return () => clearTimeout(again);
    }
    const offs = topics.map(
      (t) => client.subscribe(t, (value5) => {
        setPayload(value5 ?? void 0);
      })
    );
    return () => {
      for (const off of offs) off();
    };
  }, [key, retry]);
  return payload;
}

// src/ScanCoverage/useScanLayers.ts
import { useStream, useTelemetry } from "@ksp-gonogo/sitrep-sdk";
import { useMemo } from "react";

// src/ScanCoverage/scanDecode.ts
function decodeHeightGrid(grid) {
  if (typeof grid.heights !== "string") return null;
  const bytes = base64ToBytes(grid.heights);
  const expected = grid.width * grid.height * 2;
  if (bytes.length < expected) return null;
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + expected);
  return {
    width: grid.width,
    height: grid.height,
    minMetres: grid.minMetres,
    maxMetres: grid.maxMetres,
    metres: new Int16Array(buf)
  };
}
function decodeBiomeGrid(grid) {
  if (typeof grid.indices !== "string") return null;
  const indices = base64ToBytes(grid.indices);
  if (indices.length < grid.width * grid.height) return null;
  return {
    width: grid.width,
    height: grid.height,
    biomes: grid.biomes,
    indices
  };
}
function base64ToBytes(b64) {
  if (typeof atob !== "undefined") {
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  const g = globalThis;
  if (g.Buffer) {
    const buf = g.Buffer.from(b64, "base64");
    const out = new Uint8Array(buf.length);
    for (let i = 0; i < buf.length; i++) out[i] = buf[i];
    return out;
  }
  return new Uint8Array(0);
}

// src/topics.ts
import {
  registerUplinkTopic,
  registerDynamicTopicPrefix,
  registerEnumMembers,
  registerTopicUnits,
  registerTypeUnits
} from "@ksp-gonogo/sitrep-sdk";

// src/__generated__/units.ts
var GENERATED_TYPE_UNITS = {
  "ScanAnomalyEntry": {
    detail: "flag",
    known: "flag",
    latitude: "\xB0",
    longitude: "\xB0",
    name: "text"
  },
  "ScanScienceEntry": {
    deployed: "flag",
    expId: "id",
    hasData: "flag",
    inoperable: "flag",
    partId: "id",
    partTitle: "text",
    rerunnable: "flag",
    title: "text"
  },
  "ScanSensorEntry": {
    bestAlt: "m",
    bestRange: "flag",
    fov: "\xB0",
    inRange: "flag",
    maxAlt: "m",
    minAlt: "m",
    type: "id"
  },
  "ScanTrackColor": {
    a: "count",
    b: "count",
    g: "count",
    r: "count"
  },
  "ScanningVesselEntry": {
    altitude: "m",
    body: "text",
    groundTrackLonHalfDeg: "\xB0",
    groundTrackWidthDeg: "\xB0",
    subLatitude: "\xB0",
    subLongitude: "\xB0",
    vesselId: "id",
    vesselName: "text"
  },
  "ScansatEditorScanners": {
    daylightCheck: "flag",
    homeRadius: "m"
  },
  "ScansatScannerRow": {
    bestAlt: "m",
    fov: "\xB0",
    lit: "flag",
    maxAlt: "m",
    minAlt: "m",
    partId: "id",
    partTitle: "text",
    rate: "units/s",
    requireLight: "flag",
    scanning: "flag",
    startAction: "text",
    startEvent: "text",
    stopAction: "text",
    stopEvent: "text",
    toggleAction: "text",
    types: "id"
  },
  "ScansatVesselScanners": {
    daylightCheck: "flag",
    homeRadius: "m"
  }
};
var GENERATED_TOPIC_UNITS = {
  "scansat.editor.scanners": {
    daylightCheck: "flag",
    homeRadius: "m"
  },
  "scansat.scanningVessels": {
    altitude: "m",
    body: "text",
    groundTrackLonHalfDeg: "\xB0",
    groundTrackWidthDeg: "\xB0",
    subLatitude: "\xB0",
    subLongitude: "\xB0",
    vesselId: "id",
    vesselName: "text"
  },
  "scansat.science": {
    deployed: "flag",
    expId: "id",
    hasData: "flag",
    inoperable: "flag",
    partId: "id",
    partTitle: "text",
    rerunnable: "flag",
    title: "text"
  },
  "scansat.vessel.scanners": {
    daylightCheck: "flag",
    homeRadius: "m"
  }
};
var GENERATED_TYPE_SHAPES = {
  "ScanningVesselEntry": {
    sensors: "ScanSensorEntry[]",
    trackColor: "ScanTrackColor"
  },
  "ScansatEditorScanners": {
    scanners: "ScansatScannerRow[]"
  },
  "ScansatVesselScanners": {
    scanners: "ScansatScannerRow[]"
  }
};
var GENERATED_TOPIC_SHAPES = {
  "scansat.editor.scanners": {
    scanners: "ScansatScannerRow[]"
  },
  "scansat.scanningVessels": {
    sensors: "ScanSensorEntry[]",
    trackColor: "ScanTrackColor"
  },
  "scansat.vessel.scanners": {
    scanners: "ScansatScannerRow[]"
  }
};
var GENERATED_TYPE_ENUMS = {};
var GENERATED_TOPIC_ENUMS = {};
var GENERATED_TYPE_STATICS = {
  "ScanSensorEntry": ["bestAlt", "fov", "maxAlt", "minAlt"],
  "ScansatScannerRow": ["bestAlt", "fov", "maxAlt", "minAlt"]
};
var GENERATED_TOPIC_STATICS = {};
var GENERATED_ENUM_MEMBERS = {};
var GENERATED_CONTRACT_TAGS = {
  topics: {},
  names: {},
  reckonable: []
};

// src/topics.ts
var SCANSAT_AVAILABLE_TOPIC = "scansat.available";
var SCANSAT_SCANNING_VESSELS_TOPIC = "scansat.scanningVessels";
var SCANSAT_SCIENCE_TOPIC = "scansat.science";
var SCANSAT_EDITOR_SCANNERS_TOPIC = "scansat.editor.scanners";
var SCANSAT_VESSEL_SCANNERS_TOPIC = "scansat.vessel.scanners";
registerUplinkTopic(SCANSAT_AVAILABLE_TOPIC);
registerUplinkTopic(SCANSAT_SCANNING_VESSELS_TOPIC);
registerUplinkTopic(SCANSAT_SCIENCE_TOPIC);
registerUplinkTopic(SCANSAT_EDITOR_SCANNERS_TOPIC);
registerUplinkTopic(SCANSAT_VESSEL_SCANNERS_TOPIC);
registerDynamicTopicPrefix("scansat.coverage.");
registerDynamicTopicPrefix("scansat.mask.");
registerDynamicTopicPrefix("scansat.saved.");
registerDynamicTopicPrefix("scansat.height.");
registerDynamicTopicPrefix("scansat.biome.");
registerDynamicTopicPrefix("scansat.savedheight.");
registerDynamicTopicPrefix("scansat.savedbiome.");
registerDynamicTopicPrefix("scansat.anomalies.");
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

// src/ScanCoverage/useScanLayers.ts
function useBodyLayer(topic) {
  const reading = useStream(topic ?? SCANSAT_AVAILABLE_TOPIC);
  if (topic === void 0) return void 0;
  return reading.state === "observed" || reading.state === "held" ? reading.value : void 0;
}
function useScanHeightGrid(bodyName) {
  const raw = useBodyLayer(
    bodyName ? `scansat.height.${bodyName}` : void 0
  );
  return useMemo(() => {
    if (!bodyName) return void 0;
    if (raw == null) return raw;
    return decodeHeightGrid(raw);
  }, [raw, bodyName]);
}
function useScanBiomeGrid(bodyName) {
  const raw = useBodyLayer(
    bodyName ? `scansat.biome.${bodyName}` : void 0
  );
  return useMemo(() => {
    if (!bodyName) return void 0;
    if (raw == null) return raw;
    return decodeBiomeGrid(raw);
  }, [raw, bodyName]);
}
function useSavedHeightGrid(bodyName) {
  const raw = useSavedLayer(
    bodyName ? [`scansat.savedheight.${bodyName}`, `scansat.height.${bodyName}`] : void 0
  );
  return useMemo(() => {
    if (!bodyName) return void 0;
    if (raw == null) return raw;
    return decodeHeightGrid(raw);
  }, [raw, bodyName]);
}
function useSavedBiomeGrid(bodyName) {
  const raw = useSavedLayer(
    bodyName ? [`scansat.savedbiome.${bodyName}`, `scansat.biome.${bodyName}`] : void 0
  );
  return useMemo(() => {
    if (!bodyName) return void 0;
    if (raw == null) return raw;
    return decodeBiomeGrid(raw);
  }, [raw, bodyName]);
}
function useScanAnomalies(bodyName) {
  const raw = useBodyLayer(
    bodyName ? `scansat.anomalies.${bodyName}` : void 0
  );
  if (!bodyName) return void 0;
  if (raw == null) return raw;
  return raw;
}
function useScanningVessels() {
  const reading = useTelemetry("scansat.scanningVessels");
  if (reading.state === "observed" || reading.state === "held") {
    return reading.value;
  }
  return void 0;
}

// src/uplink.ts
import { defineUplinkClient } from "@ksp-gonogo/sitrep-sdk";
var UPLINK_VERSION = "1.1.0-rc.5";
var SCANSAT = defineUplinkClient({
  id: "scansat",
  version: UPLINK_VERSION,
  name: "SCANsat",
  description: "Integrates SCANsat's map data system into Gonogo. The Ground Track widget relies on scanning data from SCANsat to show any real map data.",
  tags: GENERATED_CONTRACT_TAGS
});

// src/Scanning/Minimap.tsx
import {
  observedValue,
  useTelemetry as useTelemetry3,
  value
} from "@ksp-gonogo/sitrep-sdk";
import {
  magnitudeOf,
  magnitudeOr,
  NullValue,
  Unit,
  useElementSize
} from "@ksp-gonogo/ui-kit";
import { useEffect as useEffect5, useRef } from "react";
import { styled } from "styled-components";

// src/ScanCoverage/useScanCoverageGate.ts
import {
  getCoverageSources,
  onCoverageSourcesChange,
  useCoverageMaskCache
} from "@ksp-gonogo/sitrep-sdk";
import { useEffect as useEffect2, useState as useState2, useSyncExternalStore } from "react";
var DEFAULT_WEIGHT = 255;
function compositeScanCoverage(sources, masksByLayer, augmentSettings, pixelIndex) {
  let reveal = 0;
  for (const source of sources) {
    if (augmentSettings?.[source.id]?.show === false) continue;
    const m = masksByLayer.get(source.id);
    if (!m) continue;
    const weight = source.weight ?? DEFAULT_WEIGHT;
    const v = Math.round(m.data[pixelIndex] * weight / 255);
    if (v > reveal) reveal = v;
  }
  return reveal;
}
var cachedSources = getCoverageSources();
onCoverageSourcesChange(() => {
  cachedSources = getCoverageSources();
});
function getSourcesSnapshot() {
  return cachedSources;
}
function useScanCoverageGate(bodyId, augmentSettings) {
  const sources = useSyncExternalStore(
    onCoverageSourcesChange,
    getSourcesSnapshot,
    getSourcesSnapshot
  );
  const cache = useCoverageMaskCache();
  const [gate, setGate] = useState2({
    data: null,
    version: 0,
    width: 0,
    height: 0,
    hasAnySource: cache != null && sources.length > 0
  });
  useEffect2(() => {
    if (!cache) {
      setGate((g) => ({ ...g, data: null, hasAnySource: false }));
      return;
    }
    if (!bodyId || sources.length === 0) {
      setGate((g) => ({ ...g, data: null, hasAnySource: sources.length > 0 }));
      return;
    }
    let cancelled = false;
    const masksByLayer = /* @__PURE__ */ new Map();
    const unsubs = [];
    let width = 0;
    let height = 0;
    function recompute() {
      if (cancelled || width === 0) return;
      const len = width * height;
      const out = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        out[i] = compositeScanCoverage(
          sources,
          masksByLayer,
          augmentSettings,
          i
        );
      }
      setGate((g) => ({
        data: out,
        version: g.version + 1,
        width,
        height,
        hasAnySource: true
      }));
    }
    for (const source of sources) {
      const m = cache.acquire(bodyId, source.id);
      width = m.width;
      height = m.height;
      masksByLayer.set(source.id, m);
      unsubs.push(cache.onChange(bodyId, source.id, recompute));
    }
    recompute();
    return () => {
      cancelled = true;
      for (const u of unsubs) u();
    };
  }, [bodyId, sources, augmentSettings, cache]);
  return gate;
}

// src/ScanCoverage/useScanCoverageSync.ts
import {
  stillTrue,
  useCoverageMaskCache as useCoverageMaskCache2,
  useLateTelemetrySubscribe,
  useTelemetry as useTelemetry2
} from "@ksp-gonogo/sitrep-sdk";
import { useEffect as useEffect3 } from "react";

// src/ScanCoverage/scanCoverageSync.ts
function wrapLon(lon) {
  const wrapped = ((lon + 180) % 360 + 360) % 360 - 180;
  return wrapped === 180 ? -180 : wrapped;
}
var SCAN_BITMAP_WIDTH = 360;
var SCAN_BITMAP_HEIGHT = 180;
var DEFAULT_SCAN_TYPE = SCAN_TYPE.AltimetryHiRes;
function applyScanCoverageToMask(bitmap, mask, body2) {
  if (bitmap.width !== SCAN_BITMAP_WIDTH || bitmap.height !== SCAN_BITMAP_HEIGHT) {
    return false;
  }
  const bits = base64ToBytes2(bitmap.bits);
  if (bits.length < bitmap.width * bitmap.height + 7 >> 3) return false;
  const lonOff = body2.longitudeOffset ?? 0;
  const latOff = body2.latitudeOffset ?? 0;
  const maskW = mask.width;
  const maskH = mask.height;
  let changed = false;
  for (let iLon = 0; iLon < bitmap.width; iLon++) {
    for (let iLat = 0; iLat < bitmap.height; iLat++) {
      const bitIdx = iLon * bitmap.height + iLat;
      const byte = bits[bitIdx >> 3];
      if ((byte & 128 >> (bitIdx & 7)) === 0) continue;
      const physLonLo = iLon - 180;
      const physLatLo = iLat - 90;
      const texLonLo = wrapLon(physLonLo + lonOff);
      const texLonHi = wrapLon(physLonLo + 1 + lonOff);
      const texLatLo = physLatLo + latOff;
      const texLatHi = physLatLo + 1 + latOff;
      const y0 = Math.max(0, Math.floor((90 - texLatHi) / 180 * maskH));
      const y1 = Math.min(maskH, Math.ceil((90 - texLatLo) / 180 * maskH));
      const xRanges = pixelXRanges(texLonLo, texLonHi, maskW);
      for (const [x0, x1] of xRanges) {
        for (let y = y0; y < y1; y++) {
          const rowOffset = y * maskW;
          for (let x = x0; x < x1; x++) {
            if (mask.data[rowOffset + x] < 255) {
              mask.data[rowOffset + x] = 255;
              changed = true;
            }
          }
        }
      }
    }
  }
  return changed;
}
function pixelXRanges(lonLo, lonHi, maskW) {
  const x0 = (lonLo + 180) / 360 * maskW;
  const x1 = (lonHi + 180) / 360 * maskW;
  if (x1 > x0) {
    return [[Math.floor(x0), Math.min(maskW, Math.ceil(x1))]];
  }
  return [
    [Math.floor(x0), maskW],
    [0, Math.min(maskW, Math.ceil(x1))]
  ];
}
function base64ToBytes2(b64) {
  if (typeof atob !== "undefined") {
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  const g = globalThis;
  if (g.Buffer) {
    const buf = g.Buffer.from(b64, "base64");
    const out = new Uint8Array(buf.length);
    for (let i = 0; i < buf.length; i++) out[i] = buf[i];
    return out;
  }
  return new Uint8Array(0);
}

// src/ScanCoverage/useScanCoverageSync.ts
function useScanCoverageSync(body2, assumeAvailable = false) {
  const reportedAvailable = stillTrue(useTelemetry2("scansat.available"), void 0) === true;
  const scanAvailable = assumeAvailable || reportedAvailable;
  const cache = useCoverageMaskCache2();
  const subscribe = useLateTelemetrySubscribe();
  useEffect3(() => {
    if (!scanAvailable) return;
    if (!body2 || !cache) return;
    const prefixes = assumeAvailable ? ["scansat.mask.", "scansat.saved."] : ["scansat.mask."];
    const unsubscribes = COVERAGE_SCAN_TYPES.flatMap(({ type: scanType, layerId }) => {
      const mask = cache.acquire(body2.id, layerId);
      return prefixes.map(
        (prefix) => subscribe(`${prefix}${body2.name}.${scanType}`, (value5) => {
          if (!value5 || typeof value5 !== "object") return;
          const bitmap = value5;
          if (typeof bitmap.width !== "number" || typeof bitmap.height !== "number" || typeof bitmap.bits !== "string") {
            return;
          }
          const changed = applyScanCoverageToMask(
            bitmap,
            mask,
            body2
          );
          if (changed) cache.markDirty(body2.id, layerId);
        })
      );
    });
    return () => {
      for (const unsubscribe of unsubscribes) unsubscribe();
    };
  }, [scanAvailable, body2, cache, subscribe]);
}

// src/TerrainBase/BiomeBase.tsx
import {
  getBody,
  registerAugment,
  SettingKind
} from "@ksp-gonogo/sitrep-sdk";
import { useEffect as useEffect4 } from "react";

// src/TerrainBase/paintTile.ts
var BASE_LAYER_CANVAS_W = 2048;
var BASE_LAYER_CANVAS_H = 1024;
function wrapLon2(lon) {
  const wrapped = ((lon + 180) % 360 + 360) % 360 - 180;
  return wrapped === 180 ? -180 : wrapped;
}
function tileToPixelRect(iLon, iLat, maskW, maskH, longitudeOffset = 0, latitudeOffset = 0, gridWidth = 360, gridHeight = 180) {
  const degLon = 360 / gridWidth;
  const degLat = 180 / gridHeight;
  const physLonLo = iLon * degLon - 180;
  const physLatLo = iLat * degLat - 90;
  const texLonLo = wrapLon2(physLonLo + longitudeOffset);
  const texLonHi = wrapLon2(physLonLo + degLon + longitudeOffset);
  const texLatLo = physLatLo + latitudeOffset;
  const texLatHi = physLatLo + degLat + latitudeOffset;
  const y0 = Math.max(0, Math.floor((90 - texLatHi) / 180 * maskH));
  const y1 = Math.min(maskH, Math.ceil((90 - texLatLo) / 180 * maskH));
  const x0raw = (texLonLo + 180) / 360 * maskW;
  const x1raw = (texLonHi + 180) / 360 * maskW;
  if (x1raw > x0raw) {
    return {
      x0: Math.floor(x0raw),
      x1: Math.min(maskW, Math.ceil(x1raw)),
      y0,
      y1
    };
  }
  return {
    x0: Math.floor(x0raw),
    x1: maskW,
    x2: 0,
    x3: Math.min(maskW, Math.ceil(x1raw)),
    y0,
    y1
  };
}
function coverageAlphaForTile(iLon, iLat, body2, gate, gridWidth = 360, gridHeight = 180) {
  if (!gate.hasAnySource) return 1;
  if (!gate.data || gate.width === 0 || gate.height === 0) return 1;
  const rect = tileToPixelRect(
    iLon,
    iLat,
    gate.width,
    gate.height,
    body2.longitudeOffset ?? 0,
    body2.latitudeOffset ?? 0,
    gridWidth,
    gridHeight
  );
  const x = Math.min(gate.width - 1, Math.max(0, rect.x0));
  const y = Math.min(gate.height - 1, Math.max(0, rect.y0));
  const byte = gate.data[y * gate.width + x] ?? 0;
  return byte / 255;
}
function closedWhereUnknown(gate) {
  if (gate.hasAnySource && gate.data && gate.width > 0 && gate.height > 0)
    return gate;
  return { data: new Uint8Array(1), hasAnySource: true, width: 1, height: 1 };
}
function withAlpha(rgbComponents, alpha) {
  return `rgba(${rgbComponents}, ${alpha})`;
}
function effectiveAlpha(coverageAlpha, layerOpacity) {
  return coverageAlpha * layerOpacity;
}
function paintTile(ctx, gridWidth, gridHeight, body2, gate, colourAt, canvasW = BASE_LAYER_CANVAS_W, canvasH = BASE_LAYER_CANVAS_H, layerOpacity = 1) {
  ctx.clearRect(0, 0, canvasW, canvasH);
  for (let iLon = 0; iLon < gridWidth; iLon++) {
    for (let iLat = 0; iLat < gridHeight; iLat++) {
      const colour = colourAt(iLon, iLat);
      if (!colour) continue;
      const alpha = effectiveAlpha(
        coverageAlphaForTile(iLon, iLat, body2, gate, gridWidth, gridHeight),
        layerOpacity
      );
      if (alpha <= 0) continue;
      const rect = tileToPixelRect(
        iLon,
        iLat,
        canvasW,
        canvasH,
        body2.longitudeOffset ?? 0,
        body2.latitudeOffset ?? 0,
        gridWidth,
        gridHeight
      );
      ctx.fillStyle = withAlpha(colour, alpha);
      ctx.fillRect(rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
      if (rect.x2 !== void 0 && rect.x3 !== void 0) {
        ctx.fillRect(rect.x2, rect.y0, rect.x3 - rect.x2, rect.y1 - rect.y0);
      }
    }
  }
}

// src/TerrainBase/BiomeBase.tsx
var BIOME_LAYER_ID = "scansat:biome";
function packedColourToComponents(packed) {
  const r = packed >> 16 & 255;
  const g = packed >> 8 & 255;
  const b = packed & 255;
  return `${r}, ${g}, ${b}`;
}
var BIOME_LAYER_OPACITY = 0.6;
function biomeLayer(ctx, useBiomes, closedWhereCoverageUnknown) {
  const body2 = ctx.bodyId ? getBody(ctx.bodyId) : void 0;
  const biomeGrid = useBiomes(body2?.name);
  const show2 = ctx.augmentSettings?.[BIOME_LAYER_ID]?.show !== false;
  useEffect4(() => {
    if (!show2) {
      ctx.onLayer(BIOME_LAYER_ID, null, 0);
      return;
    }
    if (!biomeGrid || !body2 || typeof document === "undefined") return;
    const canvas = document.createElement("canvas");
    canvas.width = BASE_LAYER_CANVAS_W;
    canvas.height = BASE_LAYER_CANVAS_H;
    const c2d = canvas.getContext("2d");
    if (!c2d) return;
    paintTile(
      c2d,
      biomeGrid.width,
      biomeGrid.height,
      body2,
      closedWhereCoverageUnknown ? closedWhereUnknown(ctx.coverageGate) : ctx.coverageGate,
      (iLon, iLat) => {
        const idx = iLon * biomeGrid.height + iLat;
        const biomeIdx = biomeGrid.indices[idx];
        if (biomeIdx === 255) return null;
        const biome = biomeGrid.biomes[biomeIdx];
        if (!biome) return null;
        return packedColourToComponents(biome.colour);
      },
      BASE_LAYER_CANVAS_W,
      BASE_LAYER_CANVAS_H,
      BIOME_LAYER_OPACITY
    );
    ctx.onLayer(BIOME_LAYER_ID, canvas, Date.now());
    return () => ctx.onLayer(BIOME_LAYER_ID, null, 0);
  }, [show2, ctx.onLayer, ctx.coverageGate, biomeGrid, body2]);
  return null;
}
var BiomeBase = (ctx) => biomeLayer(ctx, useScanBiomeGrid, false);
var BiomeBasePlanning = (ctx) => biomeLayer(ctx, useSavedBiomeGrid, true);
registerAugment({
  id: BIOME_LAYER_ID,
  // Draws ON TOP of AltimetryBase (priority 0, the default) within the
  // shared "scansat" Uplink group; see orderBaseLayers.ts: within a
  // group, ascending priority draws later (on top).
  priority: 10,
  augments: "ground-track.base",
  requires: "scansat",
  component: BiomeBase,
  planning: BiomeBasePlanning,
  suppressesVanillaBase: true,
  settings: [
    {
      key: "show",
      type: SettingKind.Bool,
      label: "Show biome",
      default: true
    }
  ],
  owner: SCANSAT
});

// src/Scanning/Minimap.tsx
import { jsx, jsxs } from "react/jsx-runtime";
var MAX_MINIMAP_PX = 240;
var WINDOW_HALF_DEG = 20;
var SRC_W = BASE_LAYER_CANVAS_W;
var SRC_H = BASE_LAYER_CANVAS_H;
function Minimap({
  body: body2,
  vesselLat,
  vesselLon,
  biome
}) {
  useScanCoverageSync(body2);
  const canvasRef = useRef(null);
  const paintCanvasRef = useRef(null);
  const { ref: wrapRef, size } = useElementSize({
    w: MAX_MINIMAP_PX,
    h: MAX_MINIMAP_PX
  });
  const minimapPx = Math.max(1, Math.min(MAX_MINIMAP_PX, size.w));
  const biomeGrid = useScanBiomeGrid(body2.name);
  const coverageGate = useScanCoverageGate(body2.id, void 0);
  const anomalies = useScanAnomalies(body2.name);
  const scanningVessels = useScanningVessels();
  useEffect5(() => {
    if (!biomeGrid || typeof document === "undefined") return;
    if (!paintCanvasRef.current) {
      const c = document.createElement("canvas");
      c.width = BASE_LAYER_CANVAS_W;
      c.height = BASE_LAYER_CANVAS_H;
      paintCanvasRef.current = c;
    }
    const paintCtx = paintCanvasRef.current.getContext("2d");
    if (!paintCtx) return;
    paintTile(
      paintCtx,
      biomeGrid.width,
      biomeGrid.height,
      body2,
      coverageGate,
      (iLon, iLat) => {
        const idx = iLon * biomeGrid.height + iLat;
        const biomeIdx = biomeGrid.indices[idx];
        if (biomeIdx === 255) return null;
        const entry = biomeGrid.biomes[biomeIdx];
        if (!entry) return null;
        return packedColourToComponents(entry.colour);
      }
    );
  }, [body2, biomeGrid, coverageGate]);
  useEffect5(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#0a0a0a";
    ctx.fillRect(0, 0, minimapPx, minimapPx);
    if (vesselLat === void 0 || vesselLon === void 0) {
      drawMissingVessel(ctx, minimapPx);
      return;
    }
    const texLat = vesselLat + (body2.latitudeOffset ?? 0);
    const texLon = vesselLon + (body2.longitudeOffset ?? 0);
    const srcCenterX = (wrapLon3(texLon) + 180) / 360 * SRC_W;
    const srcCenterY = (90 - texLat) / 180 * SRC_H;
    const halfWpx = WINDOW_HALF_DEG / 360 * SRC_W;
    const halfHpx = WINDOW_HALF_DEG / 180 * SRC_H;
    const sx = srcCenterX - halfWpx;
    const sy = Math.max(0, Math.min(SRC_H - 2 * halfHpx, srcCenterY - halfHpx));
    const sw = 2 * halfWpx;
    const sh = 2 * halfHpx;
    if (biomeGrid && paintCanvasRef.current) {
      drawWindowed(ctx, paintCanvasRef.current, sx, sy, sw, sh, minimapPx);
    }
    if (scanningVessels) {
      for (const v of scanningVessels) {
        if (v.body !== body2.name) continue;
        drawScannerFootprint(ctx, body2, v, texLat, texLon, minimapPx);
      }
    }
    if (anomalies) {
      for (const a of anomalies) {
        if (!a.known) continue;
        const aLat = magnitudeOf(a.latitude);
        const aLon = magnitudeOf(a.longitude);
        if (aLat == null || aLon == null) continue;
        const aTexLat = aLat + (body2.latitudeOffset ?? 0);
        const aTexLon = aLon + (body2.longitudeOffset ?? 0);
        const dLat = aTexLat - texLat;
        const dLon = shortestLonDelta(wrapLon3(aTexLon), wrapLon3(texLon));
        if (Math.abs(dLat) > WINDOW_HALF_DEG) continue;
        if (Math.abs(dLon) > WINDOW_HALF_DEG) continue;
        const px = minimapPx / 2 + dLon / WINDOW_HALF_DEG * (minimapPx / 2);
        const py = minimapPx / 2 - dLat / WINDOW_HALF_DEG * (minimapPx / 2);
        ctx.fillStyle = a.detail ? "#ffeb3b" : "rgba(255, 235, 59, 0.55)";
        ctx.beginPath();
        ctx.arc(px, py, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    drawCrosshair(ctx, minimapPx);
  }, [
    body2,
    vesselLat,
    vesselLon,
    minimapPx,
    biomeGrid,
    coverageGate,
    anomalies,
    scanningVessels
  ]);
  return /* @__PURE__ */ jsxs(MinimapRoot, { ref: wrapRef, children: [
    /* @__PURE__ */ jsx(
      MinimapCanvas,
      {
        ref: canvasRef,
        width: minimapPx,
        height: minimapPx,
        "aria-label": `Live scan view centred on ${body2.name}`
      }
    ),
    /* @__PURE__ */ jsxs(MinimapLabel, { children: [
      /* @__PURE__ */ jsxs("span", { children: [
        /* @__PURE__ */ jsx("strong", { children: body2.name }),
        biome ? ` \xB7 ${biome}` : null
      ] }),
      vesselLat !== void 0 && vesselLon !== void 0 ? /* @__PURE__ */ jsxs("span", { children: [
        /* @__PURE__ */ jsx(Unit, { value: value("\xB0", vesselLat) }),
        ",",
        " ",
        /* @__PURE__ */ jsx(Unit, { value: value("\xB0", vesselLon) })
      ] }) : /* @__PURE__ */ jsx(NullValue, {})
    ] })
  ] });
}
function MinimapForActiveVessel({
  body: body2,
  biome
}) {
  const flight = observedValue(useTelemetry3("vessel.flight"));
  return /* @__PURE__ */ jsx(
    Minimap,
    {
      body: body2,
      vesselLat: flight?.latitude?.magnitude,
      vesselLon: flight?.longitude?.magnitude,
      biome
    }
  );
}
function drawWindowed(ctx, source, sx, sy, sw, sh, px) {
  if (sx < 0) {
    const left = -sx;
    ctx.drawImage(
      source,
      SRC_W - left,
      sy,
      left,
      sh,
      0,
      0,
      left / sw * px,
      px
    );
    ctx.drawImage(
      source,
      0,
      sy,
      sw - left,
      sh,
      left / sw * px,
      0,
      (sw - left) / sw * px,
      px
    );
    return;
  }
  if (sx + sw > SRC_W) {
    const right = SRC_W - sx;
    ctx.drawImage(source, sx, sy, right, sh, 0, 0, right / sw * px, px);
    ctx.drawImage(
      source,
      0,
      sy,
      sw - right,
      sh,
      right / sw * px,
      0,
      (sw - right) / sw * px,
      px
    );
    return;
  }
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, px, px);
}
function drawScannerFootprint(ctx, body2, v, centerTexLat, centerTexLon, px) {
  const halfLat = magnitudeOf(v.groundTrackWidthDeg);
  const halfLon = magnitudeOf(v.groundTrackLonHalfDeg);
  if (halfLat == null || halfLat <= 0) return;
  if (halfLon == null || halfLon <= 0) return;
  const subLat = magnitudeOf(v.subLatitude);
  const subLon = magnitudeOf(v.subLongitude);
  if (subLat == null || subLon == null) return;
  const tc = v.trackColor;
  const fill = tc ? `rgba(${magnitudeOr(tc.r, 255)}, ${magnitudeOr(tc.g, 255)}, ${magnitudeOr(tc.b, 255)}, ${(magnitudeOr(tc.a, 255) / 255).toFixed(3)})` : "rgba(255, 255, 255, 0.4)";
  const vTexLat = subLat + (body2.latitudeOffset ?? 0);
  const vTexLon = wrapLon3(subLon + (body2.longitudeOffset ?? 0));
  const dLatTop = vTexLat + halfLat - centerTexLat;
  const dLatBot = vTexLat - halfLat - centerTexLat;
  if (dLatTop < -WINDOW_HALF_DEG && dLatBot < -WINDOW_HALF_DEG) return;
  if (dLatTop > WINDOW_HALF_DEG && dLatBot > WINDOW_HALF_DEG) return;
  const yTop = px / 2 - clamp(dLatTop, -WINDOW_HALF_DEG, WINDOW_HALF_DEG) / WINDOW_HALF_DEG * (px / 2);
  const yBot = px / 2 - clamp(dLatBot, -WINDOW_HALF_DEG, WINDOW_HALF_DEG) / WINDOW_HALF_DEG * (px / 2);
  const dLon = shortestLonDelta(vTexLon, centerTexLon);
  const dLonLeft = dLon - halfLon;
  const dLonRight = dLon + halfLon;
  if (dLonLeft > WINDOW_HALF_DEG && dLonRight > WINDOW_HALF_DEG) return;
  if (dLonLeft < -WINDOW_HALF_DEG && dLonRight < -WINDOW_HALF_DEG) return;
  const xLeft = px / 2 + clamp(dLonLeft, -WINDOW_HALF_DEG, WINDOW_HALF_DEG) / WINDOW_HALF_DEG * (px / 2);
  const xRight = px / 2 + clamp(dLonRight, -WINDOW_HALF_DEG, WINDOW_HALF_DEG) / WINDOW_HALF_DEG * (px / 2);
  ctx.fillStyle = fill;
  ctx.fillRect(xLeft, yTop, xRight - xLeft, yBot - yTop);
}
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
function drawCrosshair(ctx, px) {
  const c = px / 2;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(c - 8, c);
  ctx.lineTo(c + 8, c);
  ctx.moveTo(c, c - 8);
  ctx.lineTo(c, c + 8);
  ctx.stroke();
  ctx.strokeStyle = "rgba(0, 255, 136, 0.85)";
  ctx.beginPath();
  ctx.arc(c, c, 5, 0, Math.PI * 2);
  ctx.stroke();
}
function drawMissingVessel(ctx, px) {
  ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("no active vessel", px / 2, px / 2);
}
function wrapLon3(lon) {
  const wrapped = ((lon + 180) % 360 + 360) % 360 - 180;
  return wrapped === 180 ? -180 : wrapped;
}
function shortestLonDelta(a, b) {
  let d = a - b;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}
var MinimapRoot = styled.div`
  display: flex;
  flex-direction: column;
  gap: var(--gap-related-dense);
  width: 100%;
  max-width: ${MAX_MINIMAP_PX}px;
`;
var MinimapCanvas = styled.canvas`
  width: 100%;
  height: auto;
  aspect-ratio: 1 / 1;
  background: var(--color-surface-sunken);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  image-rendering: pixelated;
`;
var MinimapLabel = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  column-gap: var(--gap-related);
  font-size: var(--font-size-xs);
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
  strong {
    color: var(--color-text-primary);
    font-weight: 600;
  }
`;

// src/Scanning/index.tsx
import { jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
var SCAN_TYPE_LABELS = /* @__PURE__ */ new Map([
  [SCAN_TYPE.AltimetryHiRes, "Altimetry (Hi)"],
  [SCAN_TYPE.AltimetryLoRes, "Altimetry (Lo)"],
  [SCAN_TYPE.Biome, "Biome"],
  [SCAN_TYPE.VisualHiRes, "Visual (Hi)"],
  [SCAN_TYPE.VisualLoRes, "Visual (Lo)"],
  [SCAN_TYPE.Anomaly, "Anomaly"],
  [SCAN_TYPE.AnomalyDetail, "Anomaly detail"],
  [SCAN_TYPE.ResourceHiRes, "Resource (Hi)"],
  [SCAN_TYPE.ResourceLoRes, "Resource (Lo)"]
]);
function sensorTypeLabel(mask) {
  const names = [];
  let unnamed = mask;
  for (const [bit, name] of SCAN_TYPE_LABELS) {
    if ((mask & bit) === 0) continue;
    names.push(name);
    unnamed &= ~bit;
  }
  if (unnamed !== 0 || names.length === 0) names.push(`type=${unnamed}`);
  return names.join(", ");
}
var DISPLAY_SCAN_TYPES = [
  SCAN_TYPE.AltimetryHiRes,
  SCAN_TYPE.AltimetryLoRes,
  SCAN_TYPE.Biome,
  SCAN_TYPE.Anomaly,
  SCAN_TYPE.ResourceHiRes
];
function stillTrue2(reading, whenConfirmedNothing) {
  if (reading.state === "observed") return reading.value;
  if (reading.state === "held") return reading.value;
  if (reading.state === "absent") return whenConfirmedNothing;
  return void 0;
}
function useActiveVesselBodyName() {
  const identity = stillTrue2(useTelemetry4("vessel.identity"), void 0);
  const systemBodies = stillTrue2(useTelemetry4("trackingStation.bodies"), void 0);
  return useMemo2(() => {
    const index = identity?.parentBodyIndex;
    if (index == null) return void 0;
    return systemBodies?.bodies.find((b) => b.index === index)?.name ?? void 0;
  }, [identity, systemBodies]);
}
function ScanningComponent({
  config
}) {
  const activeBody = useActiveVesselBodyName();
  const bodyName = config?.bodyName ?? activeBody;
  const surface = observedValue2(useTelemetry4("vessel.surface"));
  const biome = surface?.biome;
  const scanAvailable = stillTrue2(useTelemetry4("scansat.available"), void 0);
  const scanningVessels = useScanningVessels();
  const anomalies = useScanAnomalies(bodyName);
  const detectedAnomalies = (anomalies ?? []).filter((a) => a.known);
  const scope = useMemo2(() => ({ bodyName }), [bodyName]);
  if (scanAvailable === false) {
    return /* @__PURE__ */ jsx2(
      Panel,
      {
        panelTitle: "Scanning",
        sections: /* @__PURE__ */ jsx2(Section, { children: /* @__PURE__ */ jsx2(EmptyState, { children: "SCANsat is not installed. Install it for scanned terrain, biome imaging, anomaly tracking, and the per-vessel scanner readouts this widget surfaces." }) })
      }
    );
  }
  const body2 = bodyName ? getBody2(bodyName) : void 0;
  return /* @__PURE__ */ jsx2(WidgetScopeProvider, { widget: "scanning", scope, children: /* @__PURE__ */ jsx2(
    Panel,
    {
      panelTitle: "Scanning",
      sections: [
        body2 || biome ? /* @__PURE__ */ jsx2(Section, { title: "Live view", children: body2 ? /* @__PURE__ */ jsx2(
          MinimapForActiveVessel,
          {
            body: body2,
            biome: biome ?? void 0
          }
        ) : /* @__PURE__ */ jsxs2(Text, { size: "sm", children: [
          "Biome: ",
          biome
        ] }) }, "live") : null,
        /*
         * Scanning vessels comes second so that, once the panel lays its
         * sections out in columns, it sits beside the map: a row is as tall as
         * its tallest cell, and a short section in the map's row leaves an empty
         * block under it.
         */
        /* @__PURE__ */ jsx2(Section, { title: "Scanning vessels", children: scanningVessels && scanningVessels.length > 0 ? /* @__PURE__ */ jsx2(Stack, { gap: "related-comfortable", children: scanningVessels.map((v) => /* @__PURE__ */ jsx2(Card, { children: /* @__PURE__ */ jsxs2(Stack, { gap: "caption", children: [
          /* @__PURE__ */ jsxs2(Cluster, { children: [
            /* @__PURE__ */ jsx2(
              Text,
              {
                size: "sm",
                level: v.vesselName == null ? "muted" : void 0,
                children: v.vesselName == null ? NULL_DISPLAY : v.vesselName || "(unnamed)"
              }
            ),
            /* @__PURE__ */ jsx2(Text, { size: "xs", level: "muted", children: v.body })
          ] }),
          /* @__PURE__ */ jsxs2(Text, { size: "xs", level: "muted", children: [
            "sub-point ",
            /* @__PURE__ */ jsx2(Unit2, { value: v.subLatitude, decimals: 2 }),
            ",",
            " ",
            /* @__PURE__ */ jsx2(Unit2, { value: v.subLongitude, decimals: 2 }),
            " \xB7 alt",
            " ",
            /* @__PURE__ */ jsx2(Unit2, { value: v.altitude, format: "km", decimals: 0 })
          ] }),
          /* @__PURE__ */ jsx2(Stack, { gap: "related", children: v.sensors.length === 0 ? /* @__PURE__ */ jsx2(EmptyState, { children: "No scanners." }) : v.sensors.map((s, i) => /* @__PURE__ */ jsxs2(
            Stack,
            {
              gap: "caption",
              children: [
                /* @__PURE__ */ jsxs2(Cluster, { children: [
                  /* @__PURE__ */ jsx2(Text, { size: "xs", children: sensorTypeLabel(s.type) }),
                  /* @__PURE__ */ jsx2(
                    Badge,
                    {
                      size: "sm",
                      tone: s.bestRange ? "go" : s.inRange ? "info" : void 0,
                      children: s.bestRange ? "best" : s.inRange ? "scanning" : "out of range"
                    }
                  )
                ] }),
                /* @__PURE__ */ jsxs2(Text, { size: "xs", level: "muted", children: [
                  "FoV ",
                  /* @__PURE__ */ jsx2(Unit2, { value: s.fov, decimals: 1 }),
                  " \xB7 alt",
                  " ",
                  /* @__PURE__ */ jsx2(
                    Unit2,
                    {
                      value: s.minAlt,
                      format: "km",
                      decimals: 0
                    }
                  ),
                  "\u2013",
                  /* @__PURE__ */ jsx2(
                    Unit2,
                    {
                      value: s.maxAlt,
                      format: "km",
                      decimals: 0
                    }
                  )
                ] })
              ]
            },
            i
          )) })
        ] }) }, v.vesselId)) }) : /* @__PURE__ */ jsx2(EmptyState, { children: "No vessels tracked by SCANsat yet." }) }, "vessels"),
        /* @__PURE__ */ jsx2(Section, { title: `Coverage: ${bodyName ?? "?"}`, children: bodyName ? /* @__PURE__ */ jsx2(Stack, { gap: "caption", children: DISPLAY_SCAN_TYPES.map((type) => /* @__PURE__ */ jsx2(
          LockScope,
          {
            fallback: (lock) => /* @__PURE__ */ jsx2(LockedCoverageRow, { scanType: type, lock }),
            children: /* @__PURE__ */ jsx2(CoverageRow, { bodyName, scanType: type })
          },
          type
        )) }) : /* @__PURE__ */ jsx2(EmptyState, { children: "No active body." }) }, "coverage"),
        /*
         * Only anomalies the save has detected are listed: an undiscovered
         * one has no position to show, and with none detected the section is
         * left out rather than printing a placeholder.
         * The body is NAMED only when there is one: "Anomalies: ?" told an
         * operator nothing a bare "Anomalies" does not, and those four
         * characters are what pushed the title past the widget's own declared
         * 3-column minimum: the heading clipped by 3px with no body focused,
         * which is the state it is in most often.
         */
        ...detectedAnomalies.length > 0 ? [
          /* @__PURE__ */ jsx2(
            Section,
            {
              title: bodyName ? `Anomalies: ${bodyName}` : "Anomalies",
              children: /* @__PURE__ */ jsx2(Stack, { gap: "caption", children: detectedAnomalies.map((a) => /* @__PURE__ */ jsxs2(
                Grid,
                {
                  cols: "1fr auto",
                  children: [
                    /* @__PURE__ */ jsx2(Text, { size: "xs", children: a.detail ? a.name : "(unknown)" }),
                    /* @__PURE__ */ jsxs2(Text, { size: "xs", level: "muted", children: [
                      /* @__PURE__ */ jsx2(Unit2, { value: a.latitude, decimals: 2 }),
                      ",",
                      " ",
                      /* @__PURE__ */ jsx2(Unit2, { value: a.longitude, decimals: 2 })
                    ] })
                  ]
                },
                `${a.name}-${magnitudeOf2(a.latitude)}`
              )) })
            },
            "anomalies"
          )
        ] : []
      ]
    }
  ) });
}
function LockedCoverageRow({
  scanType,
  lock
}) {
  return /* @__PURE__ */ jsxs2(Grid, { cols: "120px 1fr", gap: "related-comfortable", children: [
    /* @__PURE__ */ jsx2(Text, { size: "xs", children: SCAN_TYPE_LABELS.get(scanType) }),
    /* @__PURE__ */ jsx2(Text, { size: "xs", level: "muted", children: lock.hint === void 0 ? lock.reason : `${lock.reason}. ${lock.hint}` })
  ] });
}
function CoverageRow({
  bodyName,
  scanType
}) {
  const reading = useStream2(`scansat.coverage.${bodyName}.${scanType}`);
  const pct = reading.state === "observed" || reading.state === "held" ? reading.value : void 0;
  const coverage2 = typeof pct === "number" ? pct : null;
  return /* @__PURE__ */ jsxs2(Grid, { cols: "120px 1fr 60px", gap: "related-comfortable", children: [
    /* @__PURE__ */ jsx2(Text, { size: "xs", children: SCAN_TYPE_LABELS.get(scanType) }),
    coverage2 == null ? /* @__PURE__ */ jsx2(Text, { size: "xs", level: "muted", children: NULL_DISPLAY }) : /* @__PURE__ */ jsx2(
      Meter,
      {
        hideLabel: true,
        label: `${SCAN_TYPE_LABELS.get(scanType)} coverage: ${bodyName}`,
        value: value2("ratio", coverage2 / 100)
      }
    ),
    /* @__PURE__ */ jsx2(Text, { size: "xs", level: "muted", children: /* @__PURE__ */ jsx2(
      Unit2,
      {
        value: coverage2 == null ? null : value2("%", coverage2),
        decimals: 1
      }
    ) })
  ] });
}
registerComponent({
  id: "scanning",
  name: "Scanning",
  description: "SCANsat coverage of the current body, with your scanning vessels and anomalies.",
  tags: ["scan", "fleet"],
  defaultSize: { w: 6, h: 10 },
  minSize: { w: 4, h: 4 },
  component: ScanningComponent,
  openConfigOnAdd: false,
  dataRequirements: [
    "scansat.available",
    "scansat.scanningVessels",
    "vessel.identity",
    "trackingStation.bodies",
    "vessel.surface",
    // The minimap's own read, and it was missing: the app carries
    // `vessel.flight` by default so the widget worked, while the declaration a
    // stream-status badge and a render harness both derive from said the widget
    // did not need it, and the minimap rendered "no active vessel" forever.
    "vessel.flight"
  ],
  defaultConfig: {},
  actions: [],
  // Augment slot. `sections`: extra coverage rows appended to the
  // per-scan-type coverage list (a resource-scanning Uplink's own coverage is
  // the canonical filler). Renders nothing until an Uplink registers. Custom
  // map LAYERS go to ground-track.overlay.
  augmentSlots: ["scanning.sections"],
  pushable: true,
  owner: SCANSAT
});

// src/ScienceInstruments/index.ts
var SCAN_SCIENCE_READING = SCANSAT.registerProcessor({
  id: "science-reading",
  deps: [{ reading: "scansat.science" }],
  compute: ([science]) => science.state === "observed" || science.state === "held" ? science.value : void 0
});
var DEPS = ["scansat.science", SCAN_SCIENCE_READING];
var SCAN_SCIENCE_READING_ID = SCAN_SCIENCE_READING.id;
function parseScanScience(raw) {
  if (raw === null || raw === void 0) return null;
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const e = entry;
    if (typeof e.partId !== "string") return null;
    if (typeof e.deployed !== "boolean" || typeof e.hasData !== "boolean" || typeof e.rerunnable !== "boolean" || typeof e.inoperable !== "boolean") {
      return null;
    }
    out.push({
      partId: e.partId,
      partTitle: typeof e.partTitle === "string" ? e.partTitle : "Unknown part",
      expId: typeof e.expId === "string" ? e.expId : "",
      deployed: e.deployed,
      hasData: e.hasData,
      rerunnable: e.rerunnable,
      inoperable: e.inoperable
    });
  }
  return out;
}
function computeScanScienceInstruments(topics) {
  const reading = topics[SCAN_SCIENCE_READING.id];
  if (reading === void 0) return null;
  return parseScanScience(reading.value)?.map((row) => ({ ...row, reading })) ?? null;
}
SCANSAT.registerContribution({
  id: "science-instruments",
  contributes: "experiments.instruments",
  requires: "scansat",
  deps: DEPS,
  compute: computeScanScienceInstruments
});

// src/AnomalyOverlay/index.tsx
import {
  registerMapPoiProvider,
  TargetKind,
  useCommand,
  useTelemetry as useTelemetry5
} from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf as magnitudeOf3 } from "@ksp-gonogo/ui-kit";
import { useMemo as useMemo3 } from "react";
function stillTrue3(reading, whenConfirmedNothing) {
  if (reading.state === "observed") return reading.value;
  if (reading.state === "held") return reading.value;
  if (reading.state === "absent") return whenConfirmedNothing;
  return void 0;
}
function useBodyIndexByName() {
  const systemBodies = stillTrue3(
    useTelemetry5("trackingStation.bodies"),
    void 0
  );
  return useMemo3(() => {
    const map = /* @__PURE__ */ new Map();
    for (const body2 of systemBodies?.bodies ?? []) {
      if (body2.name != null && body2.index != null) {
        map.set(body2.name, body2.index);
      }
    }
    return map;
  }, [systemBodies]);
}
registerMapPoiProvider({
  id: "scansat:anomalies",
  requires: "scansat",
  usePois: (ctx) => {
    const anomalies = useScanAnomalies(ctx.bodyId);
    const setTargetCmd = useCommand("vessel.target.set");
    const bodyIndexByName = useBodyIndexByName();
    return useMemo3(() => {
      if (!Array.isArray(anomalies) || !ctx.bodyId) return [];
      const bodyId = ctx.bodyId;
      const bodyIndex = bodyIndexByName.get(bodyId);
      return anomalies.filter((a) => a.known).flatMap((a) => {
        const lat = magnitudeOf3(a.latitude);
        const lon = magnitudeOf3(a.longitude);
        if (lat == null || lon == null) return [];
        return [
          {
            id: `anomaly:${a.name}-${lat}-${lon}`,
            bodyId,
            lat,
            lon,
            kind: "anomaly",
            label: a.detail ? a.name : "(unknown)",
            status: "info",
            meta: { known: a.known, detail: a.detail },
            // Only dispatchable once the body index has resolved; never hand
            // a malformed Position SetTarget to the queue while
            // `trackingStation.bodies` is still loading. The coordinate half of this
            // guard moved up to the marker itself: an anomaly we cannot place
            // is no longer drawn, so it cannot be reached here. Rides
            // `useCommand("vessel.target.set")` (a Position-kind SetTarget);
            // instant today, and the handle registers with the panel's delay
            // rail, so the widget stays behaviour-free.
            actions: bodyIndex === void 0 ? [] : [
              {
                id: "set-target",
                label: "Set as Target",
                command: setTargetCmd.with(
                  {
                    kind: TargetKind.Position,
                    bodyIndex,
                    latitude: lat,
                    longitude: lon
                  },
                  { label: "Set as Target" }
                )
              }
            ]
          }
        ];
      });
    }, [anomalies, ctx.bodyId, setTargetCmd, bodyIndexByName]);
  }
});

// src/FootprintOverlay/index.tsx
import {
  registerAugment as registerAugment2,
  SettingKind as SettingKind2,
  useTelemetry as useTelemetry6
} from "@ksp-gonogo/sitrep-sdk";
import {
  magnitudeOf as magnitudeOf4,
  magnitudeOr as magnitudeOr2,
  useAugmentSettings
} from "@ksp-gonogo/ui-kit";
import { useEffect as useEffect6, useRef as useRef2 } from "react";
import { jsx as jsx3 } from "react/jsx-runtime";
var STROKE_WIDTH_PX = 1.5;
var HELD_DASH = [4, 3];
function drawFootprints(ctx, width, repeatWidth, bodyName, vessels, project, held2 = false) {
  if (!bodyName || !(repeatWidth > 0)) return;
  ctx.setLineDash(held2 ? HELD_DASH : []);
  for (const v of vessels) {
    if (v.body !== bodyName) continue;
    const halfLat = magnitudeOf4(v.groundTrackWidthDeg);
    const halfLon = magnitudeOf4(v.groundTrackLonHalfDeg);
    const subLat = magnitudeOf4(v.subLatitude);
    const subLon = magnitudeOf4(v.subLongitude);
    if (halfLat == null || halfLat <= 0) continue;
    if (halfLon == null || halfLon <= 0) continue;
    if (subLat == null || subLon == null) continue;
    const tc = v.trackColor;
    const channels = tc ? {
      r: magnitudeOr2(tc.r, 255),
      g: magnitudeOr2(tc.g, 255),
      b: magnitudeOr2(tc.b, 255),
      a: magnitudeOr2(tc.a, 255)
    } : void 0;
    const fill = held2 ? "transparent" : channels ? `rgba(${channels.r}, ${channels.g}, ${channels.b}, ${(channels.a / 255 * 0.45).toFixed(3)})` : "rgba(255, 255, 255, 0.3)";
    const stroke = channels ? `rgba(${channels.r}, ${channels.g}, ${channels.b}, 0.9)` : "rgba(255, 255, 255, 0.7)";
    const latTop = Math.min(90, subLat + halfLat);
    const latBot = Math.max(-90, subLat - halfLat);
    const { y: yTop } = project(latTop, 0);
    const { y: yBot } = project(latBot, 0);
    const rectY = Math.min(yTop, yBot);
    const rectH = Math.abs(yBot - yTop);
    const { x: xWest } = project(0, subLon - halfLon);
    const rectW = halfLon * 2 / 360 * repeatWidth;
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = STROKE_WIDTH_PX;
    if (rectW >= repeatWidth) {
      ctx.fillRect(0, rectY, width, rectH);
      ctx.strokeRect(0, rectY, width, rectH);
      continue;
    }
    const first = Math.ceil(-(xWest + rectW) / repeatWidth);
    const last = Math.floor((width - xWest) / repeatWidth);
    for (let k = first; k <= last; k++) {
      const rectX = xWest + k * repeatWidth;
      ctx.fillRect(rectX, rectY, rectW, rectH);
      ctx.strokeRect(rectX, rectY, rectW, rectH);
    }
  }
}
var FOOTPRINT_OVERLAY_ID = "scansat-footprint-overlay";
function FootprintOverlay(ctx) {
  const { values } = useAugmentSettings(FOOTPRINT_OVERLAY_ID);
  const show2 = values.show !== false;
  const canvasRef = useRef2(null);
  const vessels = useScanningVessels();
  const held2 = useTelemetry6("scansat.scanningVessels").state === "held";
  useEffect6(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const c2d = canvas.getContext("2d");
    if (!c2d) return;
    c2d.clearRect(0, 0, ctx.width, ctx.height);
    if (!show2 || !Array.isArray(vessels)) return;
    drawFootprints(
      c2d,
      ctx.width,
      ctx.worldW * ctx.camera.zoom,
      ctx.bodyName,
      vessels,
      ctx.project,
      held2
    );
  }, [
    show2,
    vessels,
    held2,
    ctx.width,
    ctx.height,
    ctx.worldW,
    ctx.camera.zoom,
    ctx.bodyName,
    ctx.project
  ]);
  return /* @__PURE__ */ jsx3(
    "canvas",
    {
      ref: canvasRef,
      "data-footprints": held2 ? "held" : "current",
      width: ctx.width,
      height: ctx.height,
      style: {
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none"
      }
    }
  );
}
registerAugment2({
  id: FOOTPRINT_OVERLAY_ID,
  augments: "ground-track.overlay",
  requires: "scansat",
  component: FootprintOverlay,
  settings: [
    {
      key: "show",
      type: SettingKind2.Bool,
      label: "Show footprints",
      default: true
    }
  ],
  owner: SCANSAT
});

// src/PredictedCoverage/PredictedHeatLayer.tsx
import { registerAugment as registerAugment3 } from "@ksp-gonogo/sitrep-sdk";
import { useAugmentSettings as useAugmentSettings2 } from "@ksp-gonogo/ui-kit";

// src/PredictedCoverage/PredictedHeat.tsx
import { useTelemetry as useTelemetry7 } from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf as magnitudeOf5 } from "@ksp-gonogo/ui-kit";

// src/Planning/scanTypes.ts
var SCAN_STEP_TYPES = [
  {
    kind: "scansat.scan.altimetry-low",
    bit: 1,
    name: "Scan low-resolution altimetry",
    noun: "low-resolution altimetry"
  },
  {
    kind: "scansat.scan.altimetry-high",
    bit: 2,
    name: "Scan high-resolution altimetry",
    noun: "high-resolution altimetry"
  },
  {
    kind: "scansat.scan.biome",
    bit: 8,
    name: "Scan biomes",
    noun: "biome"
  },
  {
    kind: "scansat.scan.anomaly",
    bit: 16,
    name: "Scan anomalies",
    noun: "anomaly"
  },
  {
    kind: "scansat.scan.resource-low",
    bit: 128,
    name: "Scan low-resolution resources",
    noun: "low-resolution resource"
  },
  {
    kind: "scansat.scan.resource-high",
    bit: 256,
    name: "Scan high-resolution resources",
    noun: "high-resolution resource"
  }
];
var COVERAGE_TYPES = [
  ...SCAN_STEP_TYPES.map(({ bit, noun }) => ({ bit, noun })),
  { bit: 4, noun: "low-resolution visual" },
  { bit: 32, noun: "anomaly detail" },
  { bit: 64, noun: "high-resolution visual" }
].sort((x, y) => x.bit - y.bit);
var SCAN_STEP_KINDS = SCAN_STEP_TYPES.map(
  (t) => t.kind
);
var scanTypeOfKind = (kind) => SCAN_STEP_TYPES.find((t) => t.kind === kind);

// src/Planning/scanSpans.ts
function scanSpansOf(steps) {
  return (steps ?? []).flatMap((s) => {
    const type = scanTypeOfKind(s.kind);
    return type ? [
      {
        fromUt: s.fromUt,
        toUt: s.toUt,
        bit: type.bit,
        ...s.unknown ? { unknown: true } : {}
      }
    ] : [];
  });
}
function scanSpanAt(spans, ut) {
  return spans.find((s) => ut >= s.fromUt && ut <= s.toUt);
}
function withinScanSpans(samples, spans) {
  return samples.filter((s) => scanSpanAt(spans, s.ut) !== void 0);
}
function deviceOnSpans(devices, id) {
  return devices?.find((d) => d.id === id)?.on;
}
function deviceStateAt(devices, id, ut) {
  const device = devices?.find((d) => d.id === id);
  if (!device) return void 0;
  if (device.unknownFromUt !== void 0 && ut >= device.unknownFromUt)
    return "unknown";
  return device.on.some((s) => ut >= s.fromUt && ut <= s.toUt) ? "on" : "off";
}
function withinStretches(samples, stretches) {
  return samples.filter(
    (s) => stretches.some((t) => s.ut >= t.fromUt && s.ut <= t.toUt)
  );
}
function claimedRuns(runs, types, device) {
  return runs.map((run) => {
    if (!run.steps)
      return { weight: run.weight, samples: [], maybe: [...run.samples] };
    const spans = scanSpansOf(run.steps).filter((s) => (s.bit & types) !== 0);
    const stated = spans.filter((s) => !s.unknown);
    const inSteps = withinScanSpans(run.samples, stated);
    const on = device ? deviceOnSpans(run.devices, device) : void 0;
    return {
      weight: run.weight,
      samples: on ? withinStretches(inSteps, on) : inSteps,
      maybe: withinScanSpans(
        run.samples,
        spans.filter((s) => s.unknown)
      )
    };
  });
}

// src/PredictedCoverage/PredictedHeat.tsx
import { useEffect as useEffect8, useMemo as useMemo5, useRef as useRef3, useState as useState4 } from "react";

// src/Planning/scanModel.ts
var GRID_WIDTH = 360;
var GRID_HEIGHT = 180;
var GRID_WEIGHT = 41251.914;
var READOUT_CAP = 99.9;
var FOV_CAP = 20;
var WIDTH_CAP = 120;
var SOI_MARGIN = 1e5;
var DEGREES_TO_RADIANS = 0.0174532924;
var ROW_WEIGHT = Array.from(
  { length: GRID_HEIGHT },
  (_, y) => Math.cos((y - 90) * DEGREES_TO_RADIANS)
);
function surfaceScaleOf(bodyRadius, homeRadius) {
  return Math.sqrt(Math.max(1, homeRadius / bodyRadius));
}
function roundHalfEven(x) {
  const floor = Math.floor(x);
  const diff = x - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}
var lonCell = (lon) => Math.floor(((lon + 360 + 180) % 360 + 360) % 360);
var latCell = (lat) => Math.floor(((lat + 180 + 90) % 180 + 180) % 180);
function footprintAt(scanner, body2, alt, row) {
  const lowest = Math.max(0, Math.min(scanner.minAlt, body2.soiRadius - SOI_MARGIN));
  if (alt < lowest) return void 0;
  if (alt > Math.min(scanner.maxAlt, body2.soiRadius)) return void 0;
  let fov = scanner.fov;
  const best = Math.min(scanner.bestAlt, body2.soiRadius);
  if (alt < best) fov = alt / best * fov;
  fov *= body2.surfaceScale;
  if (fov > FOV_CAP) fov = FOV_CAP;
  const f = Math.trunc(fov);
  let fovWide = fov * (1 / ROW_WEIGHT[row]);
  if (fovWide > WIDTH_CAP) fovWide = WIDTH_CAP;
  const w = Math.trunc(fovWide);
  return {
    down: f,
    up: f + roundHalfEven(fov - f),
    west: w,
    east: w + roundHalfEven(fovWide - w)
  };
}
function readoutOf(uncovered) {
  if (uncovered <= 0) return 100;
  return Math.max(0, Math.min(READOUT_CAP, 100 - uncovered * 100 / GRID_WEIGHT));
}
function cellIndexOf(lon, lat) {
  let x = lon;
  let y = lat;
  if (y > GRID_HEIGHT - 1) {
    y = 359 - y;
    x += 180;
    y = (y + 180) % 180;
  } else if (y < 0) {
    y = -y;
    x += 180;
    y = (y + 180) % 180;
  }
  if (x > GRID_WIDTH - 1 || x < 0) x = (x + 360) % 360;
  return x * GRID_HEIGHT + y;
}
function forEachFootprintCell(lon, row, box, visit) {
  for (let x = -box.west; x <= box.east; x++) {
    const clamp2 = lon + x;
    const wrapped = clamp2 > GRID_WIDTH - 1 || clamp2 < 0 ? (clamp2 + 360) % 360 : clamp2;
    for (let y = -box.down; y <= box.up; y++) visit(cellIndexOf(wrapped, row + y));
  }
}
var CoverageGrid = class _CoverageGrid {
  covered;
  uncoveredWeight;
  added = 0;
  constructor(covered) {
    this.covered = covered ? covered.slice() : new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
    let weight = 0;
    for (let x = 0; x < GRID_WIDTH; x++)
      for (let y = 0; y < GRID_HEIGHT; y++)
        if (this.covered[x * GRID_HEIGHT + y] === 0) weight += ROW_WEIGHT[y];
    this.uncoveredWeight = weight;
  }
  /** The grid a `scansat.mask` payload's packed bits describe: one bit a cell, most significant first. */
  static fromBits(bits) {
    const covered = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
    for (let i = 0; i < covered.length; i++)
      covered[i] = bits[i >> 3] >> 7 - (i & 7) & 1;
    return new _CoverageGrid(covered);
  }
  /** How many cells have been covered since this grid was made, which a clone starts at none. */
  get gained() {
    return this.added;
  }
  /** A grid with the same cells covered, which scanning changes without changing this one. */
  clone() {
    return new _CoverageGrid(this.covered);
  }
  /** The coverage SCANsat's readout would show, in %. */
  percent() {
    return readoutOf(this.uncoveredWeight);
  }
  /** How many cells are covered. */
  count() {
    let n = 0;
    for (const c of this.covered) n += c;
    return n;
  }
  /** Covers one cell, given as it is before it is wrapped over the date line and the poles. */
  cover(lon, lat) {
    const i = cellIndexOf(lon, lat);
    if (this.covered[i] === 0) {
      this.covered[i] = 1;
      this.added += 1;
      this.uncoveredWeight -= ROW_WEIGHT[i % GRID_HEIGHT] ?? 0;
    }
  }
  /** Covers a footprint centred on a cell. */
  mark(lon, row, box) {
    forEachFootprintCell(lon, row, box, (i) => {
      if (this.covered[i] === 0) {
        this.covered[i] = 1;
        this.added += 1;
        this.uncoveredWeight -= ROW_WEIGHT[i % GRID_HEIGHT] ?? 0;
      }
    });
  }
};

// src/PredictedCoverage/accumulate.ts
var HELD = { no: 0, yes: 1, unknown: 2 };
var DEG = Math.PI / 180;
var STEP_DEGREES = 0.5;
function inLight(latitude, longitude, sun) {
  return Math.sin(latitude * DEG) * Math.sin(sun.latitude * DEG) + Math.cos(latitude * DEG) * Math.cos(sun.latitude * DEG) * Math.cos((longitude - sun.longitude) * DEG) >= 0;
}
var PUBLISHED_SCAN_TYPES = [1, 2, 8, 16, 128, 256];
var bitsOf = (types) => PUBLISHED_SCAN_TYPES.filter((bit) => (types & bit) !== 0);
function heldOf(scanner, coverage2) {
  const held2 = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
  const bits = bitsOf(scanner.types);
  if (bits.length === 0 || bits.some((bit) => coverage2[bit] === void 0)) {
    held2.fill(HELD.unknown);
    return held2;
  }
  for (let c = 0; c < held2.length; c++)
    held2[c] = bits.every((bit) => coverage2[bit]?.[c] === 1) ? HELD.yes : HELD.no;
  return held2;
}
function markRun(samples, input, scanner, flags) {
  const best = Math.min(scanner.bestAlt, input.body.soiRadius);
  let sunKnown = true;
  const step = (ut, lat, lon, alt) => {
    if (!sunKnown) return;
    if (scanner.requireLight && input.daylightCheck) {
      const sun = input.subsolarAt?.(ut);
      if (!sun) {
        sunKnown = false;
        return;
      }
      if (!inLight(lat, lon, sun)) return;
    }
    const row = latCell(lat);
    const box = footprintAt(
      scanner,
      input.body,
      Math.max(0, alt),
      row
    );
    if (!box) return;
    const strength = alt >= best ? 2 : 1;
    forEachFootprintCell(lonCell(lon), row, box, (c) => {
      if ((flags[c] ?? 0) < strength) flags[c] = strength;
    });
  };
  const spacing = input.stepDegrees ?? STEP_DEGREES;
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    let dLon = b.longitude - a.longitude;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    const along = Math.hypot(
      b.latitude - a.latitude,
      dLon * Math.cos((a.latitude + b.latitude) / 2 * DEG)
    );
    const n = Math.max(1, Math.ceil(along / spacing));
    for (let k = 0; k < n; k++) {
      const f = k / n;
      step(
        a.ut + (b.ut - a.ut) * f,
        a.latitude + (b.latitude - a.latitude) * f,
        a.longitude + dLon * f,
        a.altitude + (b.altitude - a.altitude) * f
      );
    }
  }
  const last = samples[samples.length - 1];
  if (last) step(last.ut, last.latitude, last.longitude, last.altitude);
  return sunKnown;
}
function emptyHeat(input, scanner) {
  return {
    scanner,
    weak: new Float32Array(GRID_WIDTH * GRID_HEIGHT),
    strong: new Float32Array(GRID_WIDTH * GRID_HEIGHT),
    maybe: new Float32Array(GRID_WIDTH * GRID_HEIGHT),
    held: heldOf(scanner, input.coverage),
    lightKnown: !scanner.requireLight || !input.daylightCheck || input.subsolarAt !== void 0
  };
}
function addRun(heat, flags, share) {
  for (let c = 0; c < flags.length; c++) {
    if (flags[c] === 2) heat.strong[c] = (heat.strong[c] ?? 0) + share;
    else if (flags[c] === 1) heat.weak[c] = (heat.weak[c] ?? 0) + share;
  }
}
function addMaybe(heat, flags, share) {
  for (let c = 0; c < flags.length; c++)
    if ((flags[c] ?? 0) > 0) heat.maybe[c] = (heat.maybe[c] ?? 0) + share;
}
function takeRun(heat, run, input, flags, share) {
  flags.fill(0);
  if (!markRun(run.samples, input, heat.scanner, flags)) return lightUnknown(heat);
  addRun(heat, flags, share);
  if (run.maybe && run.maybe.length > 0) {
    flags.fill(0);
    if (!markRun(run.maybe, input, heat.scanner, flags)) return lightUnknown(heat);
    addMaybe(heat, flags, share);
  }
}
function lightUnknown(heat) {
  heat.lightKnown = false;
  heat.weak.fill(0);
  heat.strong.fill(0);
  heat.maybe.fill(0);
}
async function accumulateHeatAsync(input, options = {}) {
  const total = input.runs.reduce((sum, run) => sum + run.weight, 0);
  const perTurn = Math.max(1, options.runsPerTurn ?? 4);
  const heats = input.scanners.map((scanner) => emptyHeat(input, scanner));
  const flags = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
  let done = 0;
  for (const run of input.runs) {
    for (const heat of heats) {
      if (!heat.lightKnown || total <= 0) continue;
      takeRun(heat, run, input, flags, run.weight / total);
    }
    done += 1;
    if (done % perTurn === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (options.signal?.aborted) return void 0;
    }
  }
  return options.signal?.aborted ? void 0 : heats;
}

// src/PredictedCoverage/drawHeat.ts
var FAMILY_RGB = {
  altimetry: [74, 163, 255],
  biome: [61, 220, 132],
  anomaly: [255, 176, 32],
  resources: [255, 95, 162]
};
function familyOf(types) {
  if (types & 8) return "biome";
  if (types & 3) return "altimetry";
  if (types & 48) return "anomaly";
  return "resources";
}
var SHARE_OPACITY = 0.5;
var HELD_KEEPS = 0.15;
var BEST_HEIGHT_DOTS = 0.7;
var HATCH_BOOST = 1.6;
function cellOpacity(heat, cell) {
  const base = ((heat.weak[cell] ?? 0) + (heat.strong[cell] ?? 0) + (heat.maybe[cell] ?? 0)) * SHARE_OPACITY;
  return heat.held[cell] === HELD.yes ? base * HELD_KEEPS : base;
}
function dotOpacity(heat, cell) {
  const base = (heat.strong[cell] ?? 0) * BEST_HEIGHT_DOTS;
  return heat.held[cell] === HELD.yes ? base * HELD_KEEPS : base;
}
function drawHeat(ctx, heats, drawing) {
  const { width, height, repeatWidth, project } = drawing;
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  if (!(repeatWidth > 0)) return;
  ctx.globalCompositeOperation = "lighten";
  const cellWidth = repeatWidth / 360;
  const ratio = drawing.pixelRatio ?? 1;
  const snap = (v) => Math.round(v * ratio) / ratio;
  for (const heat of heats) {
    const rgb = FAMILY_RGB[familyOf(heat.scanner.types)];
    const solid = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
    const hatched = drawing.hatch(rgb);
    const dotted = drawing.dots(rgb);
    for (let c = 0; c < GRID_WIDTH * GRID_HEIGHT; c++) {
      const opacity = cellOpacity(heat, c);
      const dot = dotOpacity(heat, c);
      if (opacity <= 4e-3 && dot <= 4e-3) continue;
      const column = Math.floor(c / GRID_HEIGHT);
      const row = c % GRID_HEIGHT;
      const below = project(row - 90, column - 180);
      const above = project(row - 89, column - 180);
      const x = below.x;
      const y = Math.min(below.y, above.y);
      const span = Math.abs(above.y - below.y);
      const unknown = heat.held[c] === HELD.unknown || (heat.maybe[c] ?? 0) > 0;
      const first = Math.ceil(-(x + cellWidth) / repeatWidth);
      const last = Math.ceil((width - x) / repeatWidth) - 1;
      const top = snap(y);
      const h = snap(y + span) - top;
      const fill = (style, alpha) => {
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.fillStyle = style;
        for (let k = first; k <= last; k++) {
          const left = snap(x + k * repeatWidth);
          ctx.fillRect(left, top, snap(x + k * repeatWidth + cellWidth) - left, h);
        }
      };
      fill(unknown ? hatched : solid, unknown ? opacity * HATCH_BOOST : opacity);
      if (!unknown && dot > 4e-3) fill(dotted, dot);
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}

// src/PredictedCoverage/planBody.ts
function bodyNameOf(parentBodyIndex, bodies) {
  if (parentBodyIndex == null) return void 0;
  return bodies?.find((b) => b.index === parentBodyIndex)?.name ?? void 0;
}
function heatDrawnOn(planBody, mapBody, runs) {
  return runs > 0 && planBody !== void 0 && planBody === mapBody;
}

// src/PredictedCoverage/usePlannedScanners.ts
import { getActiveTelemetryClient as getActiveTelemetryClient2 } from "@ksp-gonogo/sitrep-sdk";
import { useEffect as useEffect7, useMemo as useMemo4, useState as useState3, useSyncExternalStore as useSyncExternalStore2 } from "react";

// src/Planning/scanners.ts
var number = (v) => Number(v);
function labelsOf(r) {
  const given = r;
  const labels = {};
  for (const key of [
    "startAction",
    "stopAction",
    "toggleAction",
    "startEvent",
    "stopEvent"
  ])
    if (typeof given[key] === "string") labels[key] = given[key];
  return Object.keys(labels).length > 0 ? { labels } : {};
}
function heldCraft(payload) {
  if (!payload) return void 0;
  return {
    daylightCheck: payload.daylightCheck,
    homeRadius: number(payload.homeRadius),
    scanners: payload.scanners.map((r) => ({
      partId: r.partId,
      partTitle: r.partTitle,
      types: r.types,
      fov: number(r.fov),
      minAlt: number(r.minAlt),
      maxAlt: number(r.maxAlt),
      bestAlt: number(r.bestAlt),
      requireLight: r.requireLight,
      rate: r.rate == null ? void 0 : number(r.rate),
      ...typeof r.scanning === "boolean" ? { scanning: r.scanning } : {},
      ...typeof r.lit === "boolean" ? { lit: r.lit } : {},
      ...labelsOf(r)
    }))
  };
}
function craftOfScene(topics) {
  const scene = topics["spaceCenter.scene"]?.scene;
  if (scene === "Editor") return heldCraft(topics["scansat.editor.scanners"]);
  if (scene === "Flight") return heldCraft(topics["scansat.vessel.scanners"]);
  return void 0;
}
var latest = [];
var rememberScanners = (scanners) => {
  latest = scanners;
};
var rememberedScanners = () => latest;
var latestCraft;
var craftListeners = /* @__PURE__ */ new Set();
function rememberCraft(craft) {
  if (JSON.stringify(craft) === JSON.stringify(latestCraft)) return;
  latestCraft = craft;
  for (const listener of craftListeners) listener();
}
var rememberedCraft = () => latestCraft;
function onCraftChange(listener) {
  craftListeners.add(listener);
  return () => craftListeners.delete(listener);
}

// src/Planning/deviceId.ts
var scannerDevice = (partId, ordinal) => `device:${partId}:SCANsat:${ordinal}`;
function scannerDevices(scanners) {
  const seen = /* @__PURE__ */ new Map();
  return scanners.map((s) => {
    const n = seen.get(s.partId) ?? 0;
    seen.set(s.partId, n + 1);
    return scannerDevice(s.partId, n);
  });
}

// src/PredictedCoverage/usePlannedScanners.ts
var TYPES = PUBLISHED_SCAN_TYPES;
function useSavedCoverage(bodyName) {
  const [held2, setHeld] = useState3({});
  const [retry, setRetry] = useState3(0);
  useEffect7(() => {
    setHeld({});
    if (!bodyName) return;
    const client = getActiveTelemetryClient2();
    if (!client) {
      const again = setTimeout(() => setRetry((n) => n + 1), 250);
      return () => clearTimeout(again);
    }
    const stops = TYPES.flatMap(
      (type) => ["saved", "mask"].map(
        (family) => client.subscribe(`scansat.${family}.${bodyName}.${type}`, (payload) => {
          const bits = payload?.bits;
          if (typeof bits !== "string") return;
          const text = atob(bits);
          const bytes = new Uint8Array(text.length);
          for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
          const cells = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
          for (let c = 0; c < cells.length; c++)
            cells[c] = (bytes[c >> 3] ?? 0) >> 7 - (c & 7) & 1;
          setHeld((was) => ({ ...was, [type]: cells }));
        })
      )
    );
    return () => {
      for (const stop of stops) stop();
    };
  }, [bodyName, retry]);
  return held2;
}
function usePlannedScanners(bodyName) {
  const craft = useSyncExternalStore2(onCraftChange, rememberedCraft);
  const coverage2 = useSavedCoverage(bodyName);
  const scanners = useMemo4(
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
        partTitle: s.partTitle
      }));
    },
    [craft]
  );
  return { craft, scanners, coverage: coverage2 };
}

// src/PredictedCoverage/PredictedHeat.tsx
import { jsx as jsx4 } from "react/jsx-runtime";
var PREDICTED_HEAT_CHANNELS = ["trackingStation.bodies"];
function devicePattern(size, dpr, paint, fallback) {
  const tile = document.createElement("canvas");
  const pixels = Math.max(1, Math.round(size * dpr));
  tile.width = pixels;
  tile.height = pixels;
  const g = tile.getContext("2d");
  if (!g) return fallback;
  paint(g, pixels / size);
  const pattern = g.createPattern(tile, "repeat");
  if (!pattern) return fallback;
  pattern.setTransform(new DOMMatrix().scale(1 / dpr));
  return pattern;
}
function hatch(rgb, dpr) {
  const color = `rgb(${rgb.join(",")})`;
  return devicePattern(
    6,
    dpr,
    (g, k) => {
      g.strokeStyle = color;
      g.lineWidth = 2 * k;
      g.beginPath();
      g.moveTo(-k, 7 * k);
      g.lineTo(7 * k, -k);
      g.stroke();
    },
    color
  );
}
function dots(rgb, dpr) {
  const color = `rgb(${rgb.join(",")})`;
  return devicePattern(
    3,
    dpr,
    (g, k) => {
      g.fillStyle = color;
      g.fillRect(0, 0, k, k);
    },
    color
  );
}
function PredictedHeat(props) {
  const { plan, ...ctx } = props;
  const canvas = useRef3(null);
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const { craft, scanners, coverage: coverage2 } = usePlannedScanners(ctx.bodyName);
  const bodies = useTelemetry7("trackingStation.bodies");
  const soiRadius = useMemo5(() => {
    const list = bodies.state === "observed" || bodies.state === "held" ? bodies.value.bodies : void 0;
    const body2 = list?.find((b) => b.name === ctx.bodyName);
    const soi = magnitudeOf5(body2?.sphereOfInfluence);
    return soi != null && ctx.bodyRadius !== void 0 ? soi - ctx.bodyRadius : Number.POSITIVE_INFINITY;
  }, [bodies, ctx.bodyName, ctx.bodyRadius]);
  const identity = useTelemetry7("vessel.identity");
  const planBody = bodyNameOf(
    identity.state === "observed" || identity.state === "held" ? identity.value.parentBodyIndex : void 0,
    bodies.state === "observed" || bodies.state === "held" ? bodies.value.bodies : void 0
  );
  const onThisBody = heatDrawnOn(planBody, ctx.bodyName, plan.runs.length);
  const [heats, setHeats] = useState4([]);
  useEffect8(() => {
    if (!onThisBody || !craft || ctx.bodyRadius === void 0) {
      setHeats([]);
      return;
    }
    const controller = new AbortController();
    const radius = ctx.bodyRadius;
    Promise.all(
      scanners.map(
        (scanner) => accumulateHeatAsync(
          {
            runs: claimedRuns(plan.runs, scanner.types, scanner.device),
            scanners: [scanner],
            body: {
              soiRadius,
              surfaceScale: surfaceScaleOf(radius, craft.homeRadius)
            },
            subsolarAt: plan.subsolarAt,
            daylightCheck: craft.daylightCheck,
            coverage: coverage2
          },
          { signal: controller.signal }
        )
      )
    ).then((done) => {
      if (controller.signal.aborted || done.some((d) => !d)) return;
      setHeats(done.flatMap((d) => d ?? []));
    });
    return () => controller.abort();
  }, [onThisBody, craft, scanners, coverage2, plan, soiRadius, ctx.bodyRadius]);
  useEffect8(() => {
    const el = canvas.current;
    const c2d = el?.getContext("2d");
    if (!el || !c2d) return;
    c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawHeat(c2d, heats, {
      width: ctx.width,
      height: ctx.height,
      repeatWidth: ctx.worldW * ctx.camera.zoom,
      project: ctx.project,
      pixelRatio: dpr,
      hatch: (rgb) => hatch(rgb, dpr),
      dots: (rgb) => dots(rgb, dpr)
    });
  }, [
    dpr,
    heats,
    ctx.width,
    ctx.height,
    ctx.worldW,
    ctx.camera.zoom,
    ctx.project
  ]);
  return /* @__PURE__ */ jsx4(
    "canvas",
    {
      ref: canvas,
      "data-predicted-coverage": heats.length,
      width: Math.round(ctx.width * dpr),
      height: Math.round(ctx.height * dpr),
      style: {
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none"
      },
      "aria-hidden": "true"
    }
  );
}

// src/PredictedCoverage/PredictedHeatLayer.tsx
import { jsx as jsx5 } from "react/jsx-runtime";
var PREDICTED_HEAT_ID = "scansat-predicted-heat";
function PredictedHeatLayer(props) {
  const { values } = useAugmentSettings2(FOOTPRINT_OVERLAY_ID);
  if (values.show === false) return null;
  return /* @__PURE__ */ jsx5(PredictedHeat, { ...props });
}
registerAugment3({
  id: PREDICTED_HEAT_ID,
  augments: "ground-track.predicted",
  requires: "scansat",
  // What the planning component reads of the game besides the plan: the bodies' spheres of influence.
  channels: PREDICTED_HEAT_CHANNELS,
  component: () => null,
  planning: PredictedHeatLayer,
  owner: SCANSAT
});

// src/PredictedCoverage/PredictedLegend.tsx
import { registerAugment as registerAugment4 } from "@ksp-gonogo/sitrep-sdk";
import { PREDICTED_LAYER_OPACITY, useWidgetScope } from "@ksp-gonogo/ui-kit";
import { Fragment, jsx as jsx6, jsxs as jsxs3 } from "react/jsx-runtime";
var PREDICTED_LEGEND_ID = "scansat-predicted-legend";
var swatch = (rgb, opacity, hatched = false) => ({
  width: "14px",
  height: "9px",
  display: "inline-block",
  opacity: PREDICTED_LAYER_OPACITY,
  background: hatched ? `repeating-linear-gradient(135deg, rgba(${rgb.join(",")},${Math.min(1, opacity * 1.6)}) 0 2px, transparent 2px 5px)` : `rgba(${rgb.join(",")},${opacity})`
});
var dotSwatch = (rgb) => ({
  width: "14px",
  height: "9px",
  display: "inline-block",
  opacity: PREDICTED_LAYER_OPACITY,
  background: `radial-gradient(circle, rgb(${rgb.join(",")}) 0.6px, transparent 0.8px) 0 0 / 3px 3px, rgba(${rgb.join(",")},${SHARE_OPACITY})`
});
var ROW = {
  display: "flex",
  alignItems: "center",
  gap: "var(--gap-related-comfortable)",
  fontSize: "var(--font-size-2xs)",
  color: "var(--color-text-primary)"
};
var FAINT = { color: "var(--color-text-faint)" };
function PredictedLegend(_props) {
  const scope = useWidgetScope("ground-track");
  const { scanners, coverage: coverage2 } = usePlannedScanners(scope?.bodyName);
  if (scanners.length === 0) return null;
  const unknown = scanners.some((s) => {
    const bits = PUBLISHED_SCAN_TYPES.filter((bit) => (s.types & bit) !== 0);
    return bits.length === 0 || bits.some((bit) => coverage2[bit] === void 0);
  });
  const first = FAMILY_RGB[familyOf(scanners[0]?.types ?? 0)];
  return /* @__PURE__ */ jsxs3(
    "div",
    {
      "data-predicted-legend": true,
      style: {
        display: "grid",
        gap: "var(--gap-related-compact)",
        padding: "var(--inset-below-rule) 0"
      },
      children: [
        scanners.map((s) => {
          const rgb = FAMILY_RGB[familyOf(s.types)];
          return /* @__PURE__ */ jsxs3("div", { style: ROW, children: [
            /* @__PURE__ */ jsxs3("span", { style: { display: "inline-flex", gap: "2px" }, children: [
              /* @__PURE__ */ jsx6("i", { style: swatch(rgb, SHARE_OPACITY) }),
              /* @__PURE__ */ jsx6("i", { style: dotSwatch(rgb) })
            ] }),
            /* @__PURE__ */ jsx6("span", { children: s.partTitle ?? s.id }),
            s.requireLight ? /* @__PURE__ */ jsx6("span", { style: { ...FAINT, marginLeft: "auto" }, children: "Daylight only" }) : null
          ] }, s.id);
        }),
        /* @__PURE__ */ jsxs3("div", { style: { ...ROW, ...FAINT }, children: [
          /* @__PURE__ */ jsx6("i", { style: swatch(first, SHARE_OPACITY * HELD_KEEPS) }),
          /* @__PURE__ */ jsx6("span", { children: "Already scanned" }),
          unknown ? /* @__PURE__ */ jsxs3(Fragment, { children: [
            /* @__PURE__ */ jsx6("i", { style: { ...swatch(first, SHARE_OPACITY, true), marginLeft: "auto" } }),
            /* @__PURE__ */ jsx6("span", { children: "Coverage not known" })
          ] }) : null
        ] })
      ]
    }
  );
}
registerAugment4({
  id: PREDICTED_LEGEND_ID,
  augments: "ground-track.sections",
  requires: "scansat",
  component: () => null,
  planning: PredictedLegend,
  owner: SCANSAT
});

// src/ScanBadge/index.tsx
import {
  magnitudeOf as magnitudeOf6,
  registerAugment as registerAugment5,
  useTelemetry as useTelemetry8
} from "@ksp-gonogo/sitrep-sdk";
import { Badge as Badge2 } from "@ksp-gonogo/ui-kit";
import { useSyncExternalStore as useSyncExternalStore3 } from "react";

// src/ScanBadge/rule.ts
var SCAN_BADGE = {
  imaging: "IMAGING",
  tooLow: "TOO LOW",
  tooHigh: "TOO HIGH",
  outOfRange: "OUT OF RANGE",
  off: "SCANNERS OFF",
  noLight: "NO LIGHT",
  lightUnknown: "LIGHT UNKNOWN",
  notKnown: "NOT KNOWN"
};
var imagingOf = (working, total) => working === total ? SCAN_BADGE.imaging : `${SCAN_BADGE.imaging} ${working} OF ${total}`;
function scanBadge(scanners, altitude) {
  if (scanners.length === 0 || altitude === void 0) return null;
  const notKnown = scanners.filter((s) => s.unknown).length;
  const on = scanners.filter((s) => s.scanning !== false && !s.unknown);
  if (on.length === 0)
    return notKnown > 0 ? { label: SCAN_BADGE.notKnown, tone: "neutral" } : { label: SCAN_BADGE.off, tone: "neutral" };
  let working = 0;
  let below = 0;
  let above = 0;
  let dark = 0;
  let unknown = 0;
  for (const s of on) {
    if (altitude < s.minAlt) below++;
    else if (altitude > s.maxAlt) above++;
    else if (s.lit === false) dark++;
    else if (s.lit === void 0) unknown++;
    else working++;
  }
  if (working > 0)
    return { label: imagingOf(working, on.length + notKnown), tone: "go" };
  if (unknown > 0)
    return { label: SCAN_BADGE.lightUnknown, tone: "neutral" };
  if (dark > 0 && below === 0 && above === 0)
    return { label: SCAN_BADGE.noLight, tone: "neutral" };
  if (above === 0 && below > 0)
    return { label: SCAN_BADGE.tooLow, tone: "caution" };
  if (below === 0 && above > 0)
    return { label: SCAN_BADGE.tooHigh, tone: "caution" };
  return { label: SCAN_BADGE.outOfRange, tone: "caution" };
}
function lightFor(requireLight, daylightCheck, litNow) {
  if (!requireLight || !daylightCheck) return true;
  return litNow;
}
function positionAt(runs, ut) {
  if (!Number.isFinite(ut)) return void 0;
  const main = runs.reduce(
    (best, run) => !best || run.weight > best.weight ? run : best,
    void 0
  );
  const samples = main?.samples ?? [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    if (ut < a.ut || ut > b.ut) continue;
    const t = b.ut === a.ut ? 0 : (ut - a.ut) / (b.ut - a.ut);
    const dLon = ((b.longitude - a.longitude) % 360 + 540) % 360 - 180;
    return {
      latitude: a.latitude + (b.latitude - a.latitude) * t,
      longitude: a.longitude + dLon * t
    };
  }
  return void 0;
}

// src/ScanBadge/index.tsx
import { jsx as jsx7 } from "react/jsx-runtime";
var valueOf = (reading) => reading?.state === "observed" || reading?.state === "held" ? reading.value : void 0;
var sceneName = (reading) => valueOf(reading)?.scene;
function useScanBadgeInputs() {
  const scene = useTelemetry8("spaceCenter.scene");
  const editor = useTelemetry8("scansat.editor.scanners");
  const vessel = useTelemetry8("scansat.vessel.scanners");
  const flight = useTelemetry8("vessel.flight");
  const planned = useSyncExternalStore3(onCraftChange, rememberedCraft);
  const live = craftOfScene({
    "spaceCenter.scene": valueOf(scene),
    "scansat.editor.scanners": valueOf(editor),
    "scansat.vessel.scanners": valueOf(vessel)
  });
  const reading = flight.altitudeAsl;
  const altitude = magnitudeOf6(
    reading.reckoning.status === "available" ? reading.reckoning.modelled : reading.state === "observed" ? reading.value : void 0
  ) ?? void 0;
  const scanners = scene.state === "held" ? scene : sceneName(scene) === "Editor" ? editor : vessel;
  const held2 = [scanners, flight.altitudeAsl].find((r) => r.state === "held");
  return { craft: live ?? planned, liveCraft: live, live: live !== void 0, altitude, flight, held: held2 };
}
function show(craft, live, altitude, litNow, scanType, states, held2) {
  const daylightCheck = craft?.daylightCheck ?? true;
  const scanners = (craft?.scanners ?? []).map((s, i) => ({ s, state: states?.[i] })).filter(({ s }) => scanType === void 0 || (s.types & scanType) !== 0).map(({ s, state }) => {
    const lit = lightFor(s.requireLight, daylightCheck, litNow ?? (live ? s.lit : void 0));
    return {
      minAlt: s.minAlt,
      maxAlt: s.maxAlt,
      ...live && s.scanning !== void 0 ? { scanning: s.scanning } : {},
      ...state === "off" ? { scanning: false } : {},
      ...state === "unknown" ? { unknown: true } : {},
      ...lit !== void 0 ? { lit } : {}
    };
  });
  const verdict = scanBadge(scanners, altitude);
  if (!verdict) return null;
  return /* @__PURE__ */ jsx7(Badge2, { size: "sm", tone: verdict.tone, held: held2, children: verdict.label });
}
function ScanBadge() {
  const { liveCraft, live, altitude, held: held2 } = useScanBadgeInputs();
  return show(liveCraft, live, altitude, void 0, void 0, void 0, held2);
}
function ScanBadgePlanning({ plan }) {
  const { craft, live, altitude, flight, held: held2 } = useScanBadgeInputs();
  const reading = flight.altitudeAsl.reckoning;
  let litNow;
  let scanning;
  let states;
  if (reading.status === "available") {
    const ut = Number(magnitudeOf6(reading.atUt) ?? Number.NaN);
    scanning = scanSpanAt(scanSpansOf(plan.steps), ut);
    const main = plan.runs.reduce(
      (best, run) => !best || run.weight > best.weight ? run : best,
      void 0
    );
    const ids = scannerDevices(craft?.scanners ?? []);
    states = ids.map((id) => deviceStateAt(main?.devices, id, ut));
    const there = positionAt(plan.runs, ut);
    const sun = plan.subsolarAt(ut);
    if (there && sun) litNow = inLight(there.latitude, there.longitude, sun);
  }
  if (!scanning) return null;
  return show(craft, live, altitude, litNow, scanning.bit, states, held2);
}
registerAugment5({
  id: "scansat-scan-badge",
  augments: "ground-track.actions",
  requires: "scansat",
  component: ScanBadge,
  planning: ScanBadgePlanning,
  owner: SCANSAT
});

// src/CoveragePanel/index.tsx
import {
  registerAugment as registerAugment6,
  SettingKind as SettingKind3,
  useStream as useStream3,
  value as value3
} from "@ksp-gonogo/sitrep-sdk";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ContainerBreak,
  LockScope as LockScope2,
  NULL_DISPLAY as NULL_DISPLAY2,
  Tooltip,
  Unit as Unit3,
  useAugmentSettings as useAugmentSettings3,
  useWidgetScope as useWidgetScope2
} from "@ksp-gonogo/ui-kit";
import { useCallback, useEffect as useEffect9, useId, useMemo as useMemo6, useState as useState5 } from "react";
import { jsx as jsx8, jsxs as jsxs4 } from "react/jsx-runtime";
var COVERAGE_PANEL_ID = "scansat-coverage-panel";
var COVERAGE_TYPES2 = [
  { type: SCAN_TYPE.AltimetryHiRes, label: "Alt Hi" },
  { type: SCAN_TYPE.AltimetryLoRes, label: "Alt Lo" },
  { type: SCAN_TYPE.Biome, label: "Biome" },
  { type: SCAN_TYPE.ResourceHiRes, label: "Res Hi" },
  { type: SCAN_TYPE.ResourceLoRes, label: "Res Lo" }
];
function coveragePanel(read) {
  const scanningVessels = useScanningVessels();
  const bodyName = useWidgetScope2("ground-track")?.bodyName;
  const show2 = useAugmentSettings3(COVERAGE_PANEL_ID).values.show !== false;
  const [open, setOpen] = useState5(false);
  const [reads, setReads] = useState5(/* @__PURE__ */ new Map());
  const report = useCallback((type, pct) => {
    setReads((prev) => {
      if (prev.get(type) === (pct ?? void 0)) return prev;
      const next = new Map(prev);
      if (pct == null) next.delete(type);
      else next.set(type, pct);
      return next;
    });
  }, []);
  const rowsId = useId();
  const rangeByType = useMemo6(() => {
    const map = /* @__PURE__ */ new Map();
    if (!bodyName || !Array.isArray(scanningVessels)) return map;
    for (const v of scanningVessels) {
      if (v.body !== bodyName) continue;
      for (const s of v.sensors) {
        const cur = map.get(s.type) ?? { inRange: false, bestRange: false };
        map.set(s.type, {
          inRange: cur.inRange || s.inRange,
          bestRange: cur.bestRange || s.bestRange
        });
      }
    }
    return map;
  }, [scanningVessels, bodyName]);
  if (!bodyName || !show2) return null;
  return (
    // `<section>` for its implicit role="region" (a plain `<div role="region">`
    // trips biome's useSemanticElements; the styled.div this replaced hid the
    // intrinsic element from that rule).
    // The section is the size container each row's layout is measured against.
    /* @__PURE__ */ jsxs4(
      "section",
      {
        "aria-label": `Scan coverage for ${bodyName}`,
        style: COVERAGE_COLUMN,
        children: [
          /* @__PURE__ */ jsx8(
            CoverageSummary,
            {
              reads,
              open,
              controls: rowsId,
              onToggle: () => setOpen((o) => !o)
            }
          ),
          /* @__PURE__ */ jsx8(
            "div",
            {
              id: rowsId,
              style: open ? COVERAGE_ROWS : COVERAGE_ROWS_HIDDEN,
              children: COVERAGE_TYPES2.map(({ type, label }) => /* @__PURE__ */ jsx8(
                LockScope2,
                {
                  fallback: (lock) => /* @__PURE__ */ jsx8(LockedCoverageRow2, { label, lock }),
                  children: /* @__PURE__ */ jsx8(
                    CoverageRow2,
                    {
                      bodyName,
                      scanType: type,
                      label,
                      range: rangeByType.get(type),
                      read,
                      onRead: report
                    }
                  )
                },
                type
              ))
            }
          )
        ]
      }
    )
  );
}
var readStreamCoverage = (bodyName, scanType) => {
  const reading = useStream3(`scansat.coverage.${bodyName}.${scanType}`);
  return reading.state === "observed" || reading.state === "held" ? reading.value : void 0;
};
var readSavedCoverage = (bodyName, scanType) => {
  const plane = useSavedLayer([
    `scansat.saved.${bodyName}.${scanType}`,
    `scansat.mask.${bodyName}.${scanType}`
  ]);
  const saved = useSavedLayer(`scansat.coverage.${bodyName}.${scanType}`);
  const fromPlane = useMemo6(() => {
    if (typeof plane?.bits !== "string") return void 0;
    const text = atob(plane.bits);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return CoverageGrid.fromBits(bytes).percent();
  }, [plane]);
  if (fromPlane !== void 0) return fromPlane;
  return typeof saved === "number" ? saved : void 0;
};
var CoveragePanel = () => coveragePanel(readStreamCoverage);
var CoveragePanelPlanning = () => coveragePanel(readSavedCoverage);
function CoverageSummary({
  reads,
  open,
  controls,
  onToggle
}) {
  const known = [...reads.values()];
  const mean = known.length === 0 ? null : Math.max(
    0,
    Math.min(100, known.reduce((a, b) => a + b, 0) / known.length)
  );
  return (
    // The breakpoint only sets custom properties: a button may not contain a div, so it goes outside
    /* @__PURE__ */ jsx8(
      ContainerBreak,
      {
        at: SUMMARY_ROOMY_MIN_WIDTH,
        narrow: SUMMARY_TIGHT,
        wide: SUMMARY_ROOMY,
        children: /* @__PURE__ */ jsxs4(
          "button",
          {
            type: "button",
            style: SUMMARY_BUTTON,
            "aria-expanded": open,
            "aria-controls": controls,
            onClick: onToggle,
            children: [
              /* @__PURE__ */ jsx8("span", { style: CHEVRON, children: open ? /* @__PURE__ */ jsx8(ChevronDownIcon, {}) : /* @__PURE__ */ jsx8(ChevronRightIcon, {}) }),
              /* @__PURE__ */ jsx8("span", { style: SUMMARY_LABEL, children: "Coverage" }),
              /* @__PURE__ */ jsx8("span", { style: COVERAGE_VALUE, children: /* @__PURE__ */ jsx8(Unit3, { value: mean == null ? null : value3("%", mean), decimals: 0 }) })
            ]
          }
        )
      }
    )
  );
}
function CoverageRow2({
  bodyName,
  scanType,
  label,
  range,
  read,
  onRead
}) {
  const pct = read(bodyName, scanType);
  const known = typeof pct === "number" ? pct : null;
  useEffect9(() => {
    onRead(scanType, known);
    return () => onRead(scanType, null);
  }, [onRead, scanType, known]);
  const coverage2 = typeof pct === "number" ? pct : null;
  const filled = coverage2 == null ? null : Math.max(0, Math.min(100, coverage2));
  return /* @__PURE__ */ jsxs4(CoverageRowLayout, { children: [
    /* @__PURE__ */ jsx8("span", { style: LABEL, children: label }),
    filled == null ? /* @__PURE__ */ jsx8("div", { style: IN_BAR_AREA }) : /* @__PURE__ */ jsx8("div", { style: TRACK, children: /* @__PURE__ */ jsx8("div", { style: { ...TRACK_FILL, width: `${filled}%` } }) }),
    /* @__PURE__ */ jsx8("span", { style: COVERAGE_VALUE, children: /* @__PURE__ */ jsx8(
      Unit3,
      {
        value: coverage2 == null ? null : value3("%", coverage2),
        decimals: 0
      }
    ) }),
    range?.bestRange ? /* @__PURE__ */ jsx8("span", { style: { ...CHIP, color: "var(--color-go-text)" }, children: "best" }) : range?.inRange ? /* @__PURE__ */ jsx8("span", { style: { ...CHIP, color: "var(--color-info-text)" }, children: "scan" }) : /* @__PURE__ */ jsx8("span", { style: { ...CHIP, color: "var(--color-text-faint)" }, children: NULL_DISPLAY2 })
  ] });
}
function LockedCoverageRow2({
  label,
  lock
}) {
  const sentence = lock.hint === void 0 ? lock.reason : `${lock.reason}. ${lock.hint}`;
  return /* @__PURE__ */ jsxs4(CoverageRowLayout, { children: [
    /* @__PURE__ */ jsx8("span", { style: LABEL, children: label }),
    /* @__PURE__ */ jsx8(Tooltip, { text: lock.hint === void 0 ? null : sentence, focusable: true, children: /* @__PURE__ */ jsx8("span", { style: LOCK_REASON, children: lock.reason }) })
  ] });
}
function CoverageRowLayout({ children }) {
  return /* @__PURE__ */ jsx8(
    ContainerBreak,
    {
      at: ONE_LINE_MIN_WIDTH,
      narrow: ROW_STACKED,
      wide: ROW_ONE_LINE,
      "data-coverage-row": "",
      children
    }
  );
}
var COVERAGE_COLUMN = {
  flexShrink: 0,
  display: "flex",
  flexDirection: "column",
  containerType: "inline-size",
  // A size container has no content width, and a centring host may be narrower than a figure beside its chip
  minWidth: "76px",
  // This 3px and ROW_ONE_LINE's 6px below are one decision, not two: the
  // vertical row gap is deliberately half the horizontal cell gap. Both stay
  // literal because the 3 -> 2 snap alone would turn that 2:1 into 3:1.
  gap: "3px",
  paddingTop: "var(--inset-below-rule)",
  marginTop: "var(--gap-related-compact)",
  borderTop: "1px solid var(--color-surface-raised)"
};
var COVERAGE_ROWS = {
  display: "flex",
  flexDirection: "column",
  gap: "3px"
};
var COVERAGE_ROWS_HIDDEN = { display: "none" };
var SUMMARY_BUTTON = {
  display: "flex",
  whiteSpace: "nowrap",
  alignItems: "baseline",
  gap: "var(--coverage-summary-gap)",
  width: "100%",
  padding: 0,
  background: "none",
  border: "none",
  font: "inherit",
  cursor: "pointer",
  textAlign: "left"
};
var SUMMARY_ROOMY_MIN_WIDTH = 120;
var SUMMARY_TIGHT = {
  "--coverage-summary-gap": "4px",
  "--coverage-summary-pull": "-14px",
  "--coverage-summary-spacing": "0.04em"
};
var SUMMARY_ROOMY = {
  "--coverage-summary-gap": "6px",
  "--coverage-summary-pull": "0px",
  "--coverage-summary-spacing": "0.12em"
};
var CHEVRON = {
  marginLeft: "var(--coverage-summary-pull)",
  display: "inline-flex",
  alignSelf: "center",
  flexShrink: 0,
  color: "var(--color-text-faint)"
};
var ONE_LINE_MIN_WIDTH = 192;
var ROW_STACKED = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  gridTemplateAreas: '"label label" "bar bar" "value chip"',
  alignItems: "center",
  columnGap: "6px",
  rowGap: "2px",
  // Sets one scan type's three lines apart from the next's
  paddingBottom: "var(--gap-related-compact)"
};
var ROW_ONE_LINE = {
  gridTemplateColumns: "48px 1fr 40px auto",
  gridTemplateAreas: '"label bar value chip"',
  // Half of this is COVERAGE_COLUMN's row gap above; see the note there.
  columnGap: "6px",
  paddingBottom: 0
};
var IN_BAR_AREA = { gridArea: "bar" };
var LABEL = {
  gridArea: "label",
  fontSize: "var(--font-size-2xs)",
  letterSpacing: "0.12em",
  color: "var(--color-text-faint)",
  minWidth: "28px",
  textTransform: "uppercase"
};
var SUMMARY_LABEL = {
  ...LABEL,
  flexShrink: 0,
  letterSpacing: "var(--coverage-summary-spacing)"
};
var TRACK = {
  gridArea: "bar",
  height: "5px",
  borderRadius: "var(--radius-pill)",
  background: "var(--color-surface-raised)",
  overflow: "hidden",
  position: "relative"
};
var TRACK_FILL = {
  position: "absolute",
  inset: "0 auto 0 0",
  background: "var(--color-accent-fg)"
};
var COVERAGE_VALUE = {
  gridArea: "value",
  // Literal: on one line this sits in a fixed 40px grid column and must never truncate
  // (see below). --font-size-base is 15px under @media (pointer: coarse),
  // i.e. on the tier-1 Steam Deck, which is the wrong direction for a nowrap
  // readout in a fixed track.
  fontSize: "14px",
  fontWeight: 700,
  color: "var(--color-text-primary)",
  fontVariantNumeric: "tabular-nums",
  // Numeric readout: never truncate digits. Shrink to fit the row instead of
  // overflowing the panel edge at the 3-col minimum size.
  minWidth: 0,
  whiteSpace: "nowrap"
};
var LOCK_REASON = {
  // Everything after the label, on one line or two, wrapping so the reason is never cut
  gridArea: "bar-start / bar-start / chip-end / chip-end",
  minWidth: 0,
  overflowWrap: "anywhere",
  fontSize: "var(--font-size-2xs)",
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  color: "var(--color-text-muted)"
};
var CHIP = {
  gridArea: "chip",
  fontSize: "var(--font-size-2xs)",
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  textAlign: "right",
  minWidth: "4ch"
};
registerAugment6({
  id: COVERAGE_PANEL_ID,
  augments: "ground-track.sections",
  requires: "scansat",
  label: "Scan coverage",
  component: CoveragePanel,
  planning: CoveragePanelPlanning,
  settings: [
    {
      key: "show",
      type: SettingKind3.Bool,
      label: "Show scan coverage",
      default: true
    }
  ],
  owner: SCANSAT
});

// src/TerrainBase/AltimetryBase.tsx
import {
  bodyNamed,
  CELESTIAL_FACTS,
  getBody as getBody3,
  registerAugment as registerAugment7,
  SettingKind as SettingKind4,
  useProcessor
} from "@ksp-gonogo/sitrep-sdk";
import { useEffect as useEffect10 } from "react";
var ALTIMETRY_LAYER_ID = "scansat:altimetry";
var DEEP_WATER = "20, 50, 110";
var SHALLOW_WATER = "40, 100, 160";
var LOWLAND = "80, 150, 90";
var HIGHLAND = "140, 110, 60";
var PEAK = "220, 220, 220";
function altimetryColour(metres, minMetres, maxMetres, hasOcean) {
  if (!hasOcean) {
    const t2 = fraction(metres, minMetres, maxMetres);
    if (t2 < 0.2) return DEEP_WATER;
    if (t2 < 0.4) return SHALLOW_WATER;
    if (t2 < 0.6) return LOWLAND;
    if (t2 < 0.8) return HIGHLAND;
    return PEAK;
  }
  if (metres < 0) {
    return fraction(metres, minMetres, 0) < 0.5 ? DEEP_WATER : SHALLOW_WATER;
  }
  const t = fraction(metres, 0, maxMetres);
  if (t < 1 / 3) return LOWLAND;
  if (t < 2 / 3) return HIGHLAND;
  return PEAK;
}
function fraction(metres, lo, hi) {
  return Math.max(0, Math.min(1, (metres - lo) / Math.max(1, hi - lo)));
}
var ALTIMETRY_LAYER_OPACITY = 1;
function altimetryLayer(ctx, useHeights, closedWhereCoverageUnknown) {
  const body2 = ctx.bodyId ? getBody3(ctx.bodyId) : void 0;
  const heightGrid = useHeights(body2?.name);
  const factsReading = useProcessor(CELESTIAL_FACTS);
  const facts = factsReading?.state === "observed" || factsReading?.state === "held" ? factsReading.value : void 0;
  const hasOcean = bodyNamed(facts, body2?.name)?.hasOcean === true;
  const show2 = ctx.augmentSettings?.[ALTIMETRY_LAYER_ID]?.show !== false;
  useEffect10(() => {
    if (!show2) {
      ctx.onLayer(ALTIMETRY_LAYER_ID, null, 0);
      return;
    }
    if (!heightGrid || !body2 || typeof document === "undefined") return;
    const canvas = document.createElement("canvas");
    canvas.width = BASE_LAYER_CANVAS_W;
    canvas.height = BASE_LAYER_CANVAS_H;
    const c2d = canvas.getContext("2d");
    if (!c2d) return;
    paintTile(
      c2d,
      heightGrid.width,
      heightGrid.height,
      body2,
      closedWhereCoverageUnknown ? closedWhereUnknown(ctx.coverageGate) : ctx.coverageGate,
      (iLon, iLat) => {
        const idx = iLon * heightGrid.height + iLat;
        return altimetryColour(
          heightGrid.metres[idx],
          heightGrid.minMetres,
          heightGrid.maxMetres,
          hasOcean
        );
      },
      BASE_LAYER_CANVAS_W,
      BASE_LAYER_CANVAS_H,
      ALTIMETRY_LAYER_OPACITY
    );
    ctx.onLayer(ALTIMETRY_LAYER_ID, canvas, Date.now());
    return () => ctx.onLayer(ALTIMETRY_LAYER_ID, null, 0);
  }, [show2, ctx.onLayer, ctx.coverageGate, heightGrid, body2, hasOcean]);
  return null;
}
var AltimetryBase = (ctx) => altimetryLayer(ctx, useScanHeightGrid, false);
var AltimetryBasePlanning = (ctx) => altimetryLayer(ctx, useSavedHeightGrid, true);
registerAugment7({
  id: ALTIMETRY_LAYER_ID,
  augments: "ground-track.base",
  requires: "scansat",
  component: AltimetryBase,
  planning: AltimetryBasePlanning,
  suppressesVanillaBase: true,
  settings: [
    {
      key: "show",
      type: SettingKind4.Bool,
      label: "Show altimetry",
      default: true
    }
  ],
  owner: SCANSAT
});

// src/ScanCoverage/CoverageSyncOverlay.tsx
import {
  getBody as getBody4,
  registerAugment as registerAugment8
} from "@ksp-gonogo/sitrep-sdk";
function CoverageSyncOverlay(ctx) {
  useScanCoverageSync(ctx.bodyName ? getBody4(ctx.bodyName) : void 0);
  return null;
}
function PlanningCoverageSync(ctx) {
  useScanCoverageSync(ctx.bodyName ? getBody4(ctx.bodyName) : void 0, true);
  return null;
}
registerAugment8({
  id: "scansat-coverage-sync",
  augments: "ground-track.overlay",
  requires: "scansat",
  component: CoverageSyncOverlay,
  planning: PlanningCoverageSync,
  owner: SCANSAT
});

// src/Planning/register.ts
import {
  hydrate as hydrate2,
  isValue as isValue2,
  registerFlightSource,
  registerPredictionModel,
  registerWaitEnd,
  value as value4
} from "@ksp-gonogo/sitrep-sdk";
import { NULL_DISPLAY as NULL_DISPLAY3, speakFullDuration, writeQuantity } from "@ksp-gonogo/ui-kit";

// src/Planning/coverageRead.ts
import { getActiveTelemetryClient as getActiveTelemetryClient3 } from "@ksp-gonogo/sitrep-sdk";
var ANSWER_SECONDS = 10;
var readAt = /* @__PURE__ */ new Map();
var coverageRead = (body2, bit) => readAt.get(`${body2}|${bit}`);
var rememberCoverage = (body2, bit, percent2) => {
  readAt.set(`${body2}|${bit}`, percent2);
};
var HOLD_SECONDS = 30;
var held = /* @__PURE__ */ new Map();
function readHeld(client, topic, cb) {
  let entry = held.get(topic);
  if (entry && entry.client !== client) {
    if (entry.release !== void 0) clearTimeout(entry.release);
    entry.unsubscribe();
    held.delete(topic);
    entry = void 0;
  }
  if (!entry) {
    const created = {
      client,
      latest: void 0,
      hasLatest: false,
      readers: /* @__PURE__ */ new Set(),
      unsubscribe: () => {
      }
    };
    created.unsubscribe = client.subscribe(topic, (payload) => {
      created.latest = payload;
      created.hasLatest = true;
      for (const reader of [...created.readers]) reader(payload);
    });
    held.set(topic, created);
    entry = created;
  }
  const current = entry;
  if (current.release !== void 0) {
    clearTimeout(current.release);
    current.release = void 0;
  }
  current.readers.add(cb);
  if (current.hasLatest) cb(current.latest);
  return () => {
    current.readers.delete(cb);
    if (current.readers.size > 0 || current.release !== void 0) return;
    current.release = setTimeout(() => {
      current.release = void 0;
      if (current.readers.size > 0 || held.get(topic) !== current) return;
      held.delete(topic);
      current.unsubscribe();
    }, HOLD_SECONDS * 1e3);
  };
}
function readPlane(body2, bit) {
  const client = getActiveTelemetryClient3();
  if (!client) return Promise.reject(new Error("No game is connected"));
  return new Promise((resolve, reject) => {
    let stop;
    let done = false;
    const finish = (settle) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stop?.();
      settle();
    };
    const timer = setTimeout(
      () => finish(
        () => reject(new Error(`SCANsat has published no coverage of ${body2}`))
      ),
      ANSWER_SECONDS * 1e3
    );
    const answer = (payload) => {
      const plane = payload;
      if (typeof plane?.bits !== "string") return;
      const bits = plane.bits;
      finish(() => resolve({ bits }));
    };
    const stops = [
      readHeld(client, `scansat.saved.${body2}.${bit}`, answer),
      readHeld(client, `scansat.mask.${body2}.${bit}`, answer)
    ];
    stop = () => {
      for (const s of stops) s();
    };
    if (done) stop();
  });
}
function readHeights(body2) {
  const client = getActiveTelemetryClient3();
  if (!client) return Promise.reject(new Error("No game is connected"));
  return new Promise((resolve, reject) => {
    let stop;
    let done = false;
    const finish = (settle) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stop?.();
      settle();
    };
    const timer = setTimeout(
      () => finish(() => reject(new Error(`SCANsat has published no terrain of ${body2}`))),
      ANSWER_SECONDS * 1e3
    );
    const answer = (payload) => {
      const grid = payload;
      if (typeof grid?.heights !== "string" || typeof grid.width !== "number" || typeof grid.height !== "number") return;
      const read = { width: grid.width, height: grid.height, heights: grid.heights };
      finish(() => resolve(read));
    };
    const stops = [
      readHeld(client, `scansat.savedheight.${body2}`, answer),
      readHeld(client, `scansat.height.${body2}`, answer)
    ];
    stop = () => {
      for (const s of stops) s();
    };
    if (done) stop();
  });
}
async function relay(message) {
  const request = message;
  if (request?.height) return readHeights(request.height.body);
  const plane = request?.plane;
  if (!plane) throw new Error("The scan rule sent a request this relay does not know");
  const answer = await readPlane(plane.body, plane.type);
  const decoded = atob(answer.bits);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  rememberCoverage(plane.body, plane.type, CoverageGrid.fromBits(bytes).percent());
  return answer;
}

// src/Planning/billedDraw.ts
import { hydrate, isValue } from "@ksp-gonogo/sitrep-sdk";
var BILLING_TOPICS = ["kerbalism.editorPlan", "kerbalism.profile"];
var number2 = (v) => {
  if (v === null || v === void 0) return void 0;
  const n = isValue(v) ? hydrate(v).magnitude : Number(v);
  return Number.isFinite(n) ? n : void 0;
};
function billedDraws(topics) {
  const out = /* @__PURE__ */ new Map();
  const [planTopic, profileTopic] = BILLING_TOPICS;
  const plan = topics[planTopic];
  if (!plan || !topics[profileTopic]) return out;
  for (const d of plan.devices ?? []) {
    const ordinal = number2(d.ordinal);
    const rate = number2(d.ecRate);
    if (d.device !== "SCANsat" || !d.partId || ordinal === void 0 || rate === void 0) continue;
    out.set(scannerDevice(d.partId, ordinal), rate);
  }
  return out;
}
var latest2 = /* @__PURE__ */ new Map();
var rememberBilled = (draws) => {
  latest2 = draws;
};
var rememberedBilled = () => latest2;

// src/Planning/scanEnd.ts
var HALF_CELL = Math.PI / 360;

// src/Planning/coverageSource.ts
var COVERED = (bit) => `scansat.covered.${bit}`;
var RAD = Math.PI / 180;
function bitsOf2(types) {
  const out = [];
  for (let bit = 1; bit <= types; bit *= 2) if ((types & bit) !== 0) out.push(bit);
  return out;
}
function coveredBits(scanners) {
  const kept = new Set(COVERAGE_TYPES.map((t) => t.bit));
  return [...new Set(scanners.flatMap((x) => bitsOf2(x.types)))].filter((bit) => kept.has(bit)).sort((a, b) => a - b);
}

// src/Planning/register.ts
var DEPS2 = [
  "spaceCenter.scene",
  "scansat.editor.scanners",
  "scansat.vessel.scanners"
];
var POWER_DEPS = [...DEPS2, ...BILLING_TOPICS];
var SOURCE_DEPS = [...DEPS2, "trackingStation.bodies"];
var scannerRows = (scanners) => {
  const ids = scannerDevices(scanners);
  return scanners.map((s, i) => ({
    device: ids[i],
    types: s.types,
    fov: s.fov,
    minAlt: s.minAlt,
    maxAlt: s.maxAlt,
    bestAlt: s.bestAlt,
    requireLight: s.requireLight
  }));
};
registerFlightSource({
  id: "scansat.coverage",
  owner: SCANSAT,
  requires: "scansat",
  module: { export: "scanCoverageSource" },
  deps: SOURCE_DEPS,
  settings: (topics) => {
    const craft = craftOfScene(topics);
    if (!craft || craft.scanners.length === 0) return null;
    const bodies = {};
    for (const b of topics["trackingStation.bodies"]?.bodies ?? []) {
      const radius = Number(b.radius);
      const reach = b.sphereOfInfluence == null ? Number.NaN : Number(b.sphereOfInfluence);
      if (!b.name || !(radius > 0)) continue;
      bodies[b.name] = {
        radius,
        soiRadius: Number.isFinite(reach) ? reach - radius : Number.POSITIVE_INFINITY
      };
    }
    return {
      daylightCheck: craft.daylightCheck,
      homeRadius: craft.homeRadius,
      scanners: scannerRows(craft.scanners),
      bodies
    };
  },
  relay
});
function actionsOf(labels) {
  const out = [];
  const add = (label, sets) => {
    if (label !== void 0 && !out.some((a) => a.label === label && a.sets === sets))
      out.push({ label, sets });
  };
  add(labels?.startAction, "on");
  add(labels?.stopAction, "off");
  add(labels?.toggleAction, "toggle");
  add(labels?.startEvent, "on");
  add(labels?.stopEvent, "off");
  return out;
}
var READOUT_CAP2 = 99.9;
var targetPercent = (n) => writeQuantity(value4("%", n), { decimals: Number.isInteger(n) ? 0 : 1 });
var ANY_NEW_COVERAGE = "any new coverage";
var body = (inputs) => typeof inputs.body === "string" ? inputs.body : "";
var coverage = (inputs) => {
  const v = inputs.coverage;
  return isValue2(v) ? hydrate2(v).in("%").valueOf() : Number(v);
};
var SCAN_KINDS = SCAN_STEP_TYPES.map((type) => ({
  id: type.kind,
  name: type.name,
  group: "SCANsat",
  inputs: {
    body: { label: "Body", default: "Kerbin" },
    coverage: { label: "Coverage", default: value4("%", 50) }
  },
  covers: ["wait"],
  target: (inputs) => `${body(inputs)} \xB7 ${coverage(inputs) > 0 ? targetPercent(coverage(inputs)) : ANY_NEW_COVERAGE}`,
  /* "Any new coverage" ends on a rise from wherever the scan started, which no fixed reading can say. */
  aboardEnd: (inputs) => body(inputs) !== "" && coverage(inputs) > 0 ? {
    topic: `scansat.coverage.${body(inputs)}.${type.bit}`,
    field: "",
    op: ">=",
    value: coverage(inputs)
  } : void 0
}));
SCANSAT.registerContribution({
  id: "scansat-plan-steps",
  contributes: "flight-plan.steps",
  requires: "scansat",
  compute: () => SCAN_KINDS
});
registerWaitEnd({
  id: "scansat.scan",
  owner: SCANSAT,
  requires: "scansat",
  steps: SCAN_STEP_KINDS,
  module: { export: "scanWaitEnd" },
  deps: DEPS2,
  settings: (topics) => {
    const craft = craftOfScene(topics);
    rememberCraft(craft);
    if (!craft) return null;
    rememberScanners(craft.scanners);
    const ids = scannerDevices(craft.scanners);
    return {
      daylightCheck: craft.daylightCheck,
      homeRadius: craft.homeRadius,
      scanners: craft.scanners.map((s, i) => ({
        device: ids[i],
        types: s.types,
        fov: s.fov,
        minAlt: s.minAlt,
        maxAlt: s.maxAlt,
        bestAlt: s.bestAlt,
        requireLight: s.requireLight
      }))
    };
  },
  relay
});
var scannerPower = {
  id: "scansat.scanners",
  owner: SCANSAT,
  requires: "scansat",
  deps: POWER_DEPS,
  build: (topics) => {
    const billed = billedDraws(topics);
    rememberBilled(billed);
    const craft = craftOfScene(topics);
    rememberCraft(craft);
    const scanners = craft?.scanners;
    if (!scanners) return null;
    if (scanners.length === 0) return null;
    const seen = /* @__PURE__ */ new Map();
    const devices = scanners.map((s) => {
      const n = seen.get(s.partId) ?? 0;
      seen.set(s.partId, n + 1);
      return {
        scanner: s,
        id: scannerDevice(s.partId, n),
        sw: {
          id: scannerDevice(s.partId, n),
          partId: s.partId,
          label: s.partTitle,
          ...s.scanning === void 0 ? {} : { initially: s.scanning },
          actions: actionsOf(s.labels)
        }
      };
    });
    return {
      id: "scansat.scanners",
      switches: devices.map((d) => d.sw),
      resources: devices.flatMap(
        (d) => d.scanner.rate !== void 0 && d.scanner.rate > 0 ? [
          {
            partId: d.scanner.partId,
            resource: "ElectricCharge",
            perSecond: -d.scanner.rate,
            switch: d.id
          }
        ] : []
      ),
      /* A scanner whose draw nothing states leaves the charge not known while it is on, so no total leaves it out. */
      processes: devices.filter((d) => d.scanner.rate === void 0 && !billed.has(d.id)).map((d) => ({
        partId: d.scanner.partId,
        inputs: { ElectricCharge: 0 },
        outputs: {},
        switch: d.id,
        notKnownWhile: []
      })),
      /* What each scan type gains along the flight, in percent of the body, made by the coverage source. */
      stores: coveredBits(scanners).map((bit) => ({
        resource: COVERED(bit),
        capacity: 100,
        label: `${titled(COVERAGE_TYPES.find((t) => t.bit === bit)?.noun ?? "")} coverage gained`
      })),
      conditions: [
        {
          id: "scansat-scanners",
          resource: "ElectricCharge",
          atOrBelow: 0,
          supplyBelow: 0.9,
          effects: ["no-scan"]
        }
      ]
    };
  }
};
registerPredictionModel(scannerPower);
var titled = (words) => words.charAt(0).toUpperCase() + words.slice(1);
var durationOf = (stretch) => writeQuantity(value4("s", Math.max(0, stretch.to - stretch.from)));
var wholeDuration = (stretch) => speakFullDuration(value4("s", Math.max(0, stretch.to - stretch.from)));
var percent = (n) => writeQuantity(value4("%", n));
var chargeRate = (n) => writeQuantity(value4("units/s", n), { format: "EC/s" });
var unknownDraw = () => chargeRate(0).replace(/^\S+/, NULL_DISPLAY3);
var onDuring = (devices, id, stretch) => deviceOnSpans(devices, id)?.some((s) => s.fromUt < stretch.to && s.toUt > stretch.from) ?? false;
function scannersOn(kind, stretch) {
  const type = scanTypeOfKind(kind);
  const { devices } = stretch;
  if (!type || !devices) return void 0;
  const scanners = rememberedScanners();
  const ids = scannerDevices(scanners);
  const billed = rememberedBilled();
  return scanners.flatMap((s, i) => {
    const id = ids[i];
    return (s.types & type.bit) !== 0 && onDuring(devices, id, stretch) ? [s.rate ?? billed.get(id)] : [];
  });
}
var scanMeters = [
  {
    step: SCAN_STEP_KINDS,
    label: "Coverage now",
    value: "",
    source: "SCANsat",
    valueForStep: (step) => {
      const type = scanTypeOfKind(step.kind);
      const read = type ? coverageRead(body(step.inputs), type.bit) : void 0;
      return read === void 0 ? void 0 : percent(read);
    }
  },
  {
    step: SCAN_STEP_KINDS,
    label: "Coverage at the end",
    value: "",
    source: "SCANsat",
    valueForStep: (step) => {
      const target = coverage(step.inputs);
      return Number.isFinite(target) && target > 0 ? targetPercent(Math.min(target, READOUT_CAP2)) : void 0;
    }
  },
  {
    step: SCAN_STEP_KINDS,
    label: "Waits for",
    value: "",
    source: "SCANsat",
    valueForStep: (step) => coverage(step.inputs) > 0 ? void 0 : "Any new coverage"
  },
  {
    step: SCAN_STEP_KINDS,
    label: "Time to target",
    value: "",
    source: "SCANsat",
    valueForStep: (step, stretch) => coverage(step.inputs) > 0 ? durationOf(stretch) : void 0,
    hintForStep: (step, stretch) => coverage(step.inputs) > 0 ? wholeDuration(stretch) : void 0
  },
  {
    step: SCAN_STEP_KINDS,
    label: "Time to new coverage",
    value: "",
    source: "SCANsat",
    valueForStep: (step, stretch) => coverage(step.inputs) > 0 ? void 0 : durationOf(stretch),
    hintForStep: (step, stretch) => coverage(step.inputs) > 0 ? void 0 : wholeDuration(stretch)
  },
  {
    step: SCAN_STEP_KINDS,
    label: "Scanners on",
    value: "",
    source: "SCANsat",
    valueForStep: (step, stretch) => {
      const taking = scannersOn(step.kind, stretch);
      if (!taking) return void 0;
      if (taking.some((rate) => rate === void 0)) return `${taking.length}, ${unknownDraw()}`;
      const draw = taking.reduce((sum, rate) => sum + rate, 0);
      return `${taking.length}, ${chargeRate(draw)}`;
    },
    /* The mark alone says nothing to a screen reader, so the tip says it in words. */
    hintForStep: (step, stretch) => scannersOn(step.kind, stretch)?.some((rate) => rate === void 0) ? "Draw not known" : void 0
  }
];
SCANSAT.registerContribution({
  id: "scansat-plan-step-meters",
  contributes: "flight-plan.step-meters",
  compute: () => scanMeters
});

// src/Planning/biomeKnowledge.ts
import { registerBiomeKnowledge } from "@ksp-gonogo/sitrep-sdk";
var BIOME_SCAN_BIT = 8;
function addPlane(cells, payload) {
  const plane = payload;
  if (typeof plane?.bits !== "string" || plane.width !== GRID_WIDTH || plane.height !== GRID_HEIGHT)
    return false;
  const text = atob(plane.bits);
  if (text.length * 8 < GRID_WIDTH * GRID_HEIGHT) return false;
  for (let lon = 0; lon < GRID_WIDTH; lon++) {
    for (let lat = 0; lat < GRID_HEIGHT; lat++) {
      const i = lon * GRID_HEIGHT + lat;
      if ((text.charCodeAt(i >> 3) >> 7 - (i & 7) & 1) === 0) continue;
      cells[(GRID_HEIGHT - 1 - lat) * GRID_WIDTH + lon] = 1;
    }
  }
  return true;
}
function biomeCoverageOf(body2, payloads) {
  const cells = new Uint8Array(GRID_WIDTH * GRID_HEIGHT);
  let answered = false;
  for (const topic of biomeTopicsOf(body2))
    if (addPlane(cells, payloads[topic])) answered = true;
  return answered ? { width: GRID_WIDTH, height: GRID_HEIGHT, cells } : void 0;
}
var biomeTopicsOf = (body2) => [
  `scansat.saved.${body2}.${BIOME_SCAN_BIT}`,
  `scansat.mask.${body2}.${BIOME_SCAN_BIT}`
];
registerBiomeKnowledge({
  id: "scansat.biome",
  requires: "scansat",
  topicsFor: biomeTopicsOf,
  known: biomeCoverageOf,
  owner: SCANSAT
});

// src/index.ts
registerScanCoverageSources();
export {
  Minimap,
  MinimapForActiveVessel,
  ScanningComponent,
  parseScanScience
};
