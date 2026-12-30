globalThis.__GONOGO_PILOT_SOURCES__ = Object.assign(globalThis.__GONOGO_PILOT_SOURCES__ ?? {}, {"mechjeb.ascent":"// node_modules/@ksp-gonogo/sitrep-sdk/dist/unit-system/definitions.js\nvar STANDARD_GRAVITY = 9.80665;\nvar UNIT_DEFINITIONS = {\n  // ── Length ───────────────────────────────────────────────────────────────\n  /** Metres, the base of length. */\n  m: { dim: { m: 1 }, ratio: 1, kind: \"length\", ladder: \"length\" },\n  /** Kilometres. */\n  km: { dim: { m: 1 }, ratio: 1e3, kind: \"length\", ladder: \"length\" },\n  /** Megametres. */\n  Mm: { dim: { m: 1 }, ratio: 1e6, kind: \"length\", ladder: \"length\" },\n  /** Gigametres. */\n  Gm: { dim: { m: 1 }, ratio: 1e9, kind: \"length\", ladder: \"length\" },\n  /** Terametres. */\n  Tm: { dim: { m: 1 }, ratio: 1e12, kind: \"length\", ladder: \"length\" },\n  /** Square metres. */\n  \"m\\xB2\": { dim: { m: 2 }, ratio: 1, kind: \"area\" },\n  /** Cubic metres. */\n  \"m\\xB3\": { dim: { m: 3 }, ratio: 1, kind: \"volume\" },\n  // ── Time ─────────────────────────────────────────────────────────────────\n  // A KSP day is 21600s (Kerbin), not 86400. Four widgets divided by the Earth\n  // figure before a guard caught it; `d` exists so nobody has to write either.\n  /** Seconds, the base of duration. */\n  s: { dim: { s: 1 }, ratio: 1, kind: \"time\" },\n  // An INSTANT, not an interval. Same dimension as `s` on purpose, so a UT\n  // plus a duration is still a UT and the algebra keeps working; the `kind`\n  // is what separates them, and `kind` never gates arithmetic (see this\n  // field's own doc in `UnitDefinition`). It is what lets `<Countdown>` refuse\n  // a UT while `<MissionDate>` demands one.\n  // `alias` because `s` was registered first: a COMPUTED `{s:1}` renders as a\n  // duration, which is right, since the only arithmetic that lands there is\n  // one duration plus another, or one instant minus another. `ut` is a thing\n  // the contract DECLARES a field to be, never something a calculation\n  // produces.\n  /** Universal time: an instant on the game clock, in seconds. A duration is `s`. */\n  ut: {\n    dim: { s: 1 },\n    ratio: 1,\n    kind: \"universalTime\",\n    alias: true,\n    affineVector: \"time\"\n  },\n  // A PERFORMANCE figure, not a length of time. Seconds by dimension, because\n  // an exhaust velocity divided by standard gravity is seconds, and every\n  // engine in the game is quoted this way; but nobody reads a 320 s engine as\n  // five minutes and twenty seconds. Same construction as `ut` one entry up and\n  // for the same reason: the dimension has to stay `{s:1}` so the algebra keeps\n  // working, and the `kind` is what stops the duration ladder claiming it.\n  // `alias` because `s` was registered first, and because no calculation\n  // produces an Isp: it is a thing the contract DECLARES a field to be.\n  /** Specific impulse, quoted in seconds but not a length of time. */\n  isp: {\n    dim: { s: 1 },\n    ratio: 1,\n    kind: \"specificImpulse\",\n    alias: true\n  },\n  /** Minutes, 60 seconds. */\n  min: { dim: { s: 1 }, ratio: 60, kind: \"time\" },\n  /** Hours, 3,600 seconds. */\n  h: { dim: { s: 1 }, ratio: 3600, kind: \"time\" },\n  /** Game days, 21,600 seconds on Kerbin's calendar. */\n  d: { dim: { s: 1 }, ratio: 21600, kind: \"time\" },\n  // The duration ladder's top tier. It renders in every mission clock that\n  // runs past a Kerbin year, and having no entry here left it the one tier\n  // symbol with no kind: `kindOfUnit(\"y\")` answered `undefined`, so a field\n  // declared in years missed the duration branch and rendered as a bare\n  // number. Like `min`, `h` and `d` it is a display and arithmetic unit\n  // rather than a contract token, and like them its size is the calendar's\n  // to decide, not this table's.\n  /** Game years, 426 game days. */\n  y: { dim: { s: 1 }, ratio: 426 * 21600, kind: \"time\" },\n  // ── Speed ────────────────────────────────────────────────────────────────\n  /** Metres per second, the base of speed. */\n  \"m/s\": { dim: { m: 1, s: -1 }, ratio: 1, kind: \"speed\" },\n  /** Kilometres per second. */\n  \"km/s\": { dim: { m: 1, s: -1 }, ratio: 1e3, kind: \"speed\" },\n  /** Kilometres per hour. */\n  \"km/h\": { dim: { m: 1, s: -1 }, ratio: 1 / 3.6, kind: \"speed\" },\n  // ── Angle ────────────────────────────────────────────────────────────────\n  /** Radians, the base of plane angle. */\n  rad: { dim: { rad: 1 }, ratio: 1, kind: \"planeAngle\" },\n  /** Degrees. */\n  \"\\xB0\": { dim: { rad: 1 }, ratio: Math.PI / 180, kind: \"planeAngle\" },\n  /** Revolutions per minute, an angular speed. */\n  rpm: {\n    dim: { rad: 1, s: -1 },\n    ratio: 2 * Math.PI / 60,\n    kind: \"angularSpeed\"\n  },\n  /*\n   * Angle per second at base scale: what a mean motion is, and what\n   * `rad.per(s)` produces. No payload carries one. Spelled with the exponent\n   * because `rad/s` is the dose rate below. This entry has to exist: with no\n   * ratio-1 unit of its own, a computed angular speed is named after its\n   * dimension, which spells `rad/s` and so reads back as a dose.\n   */\n  /** Radians per second, the base of angular speed; what a mean motion is. */\n  \"rad\\xB7s\\u207B\\xB9\": { dim: { rad: 1, s: -1 }, ratio: 1, kind: \"angularSpeed\" },\n  // ── Mass, force, energy, power, pressure ─────────────────────────────────\n  /** Kilograms, the base of mass. */\n  kg: { dim: { kg: 1 }, ratio: 1, kind: \"mass\", ladder: \"mass\" },\n  // Propellant consumption. Declared outright rather than left to decompose out\n  // of mass-per-time, so it renders under its own kind instead of borrowing\n  // whichever kind the algebra happened to reach for.\n  /** Kilograms per second, a mass flow such as propellant consumption. */\n  \"kg/s\": { dim: { kg: 1, s: -1 }, ratio: 1, kind: \"massFlow\" },\n  /** Tonnes, 1,000 kilograms. */\n  t: { dim: { kg: 1 }, ratio: 1e3, kind: \"mass\", ladder: \"mass\" },\n  // The astronomical rungs are GRAM-based symbols on a KILOGRAM base: 1 Yg is\n  // 1e24 g, which is 1e21 kg. Stating the ratio in kg is not a convenience, it\n  // makes a real bug unrepresentable, and it is the bug TrackingStation shipped:\n  // gram thresholds applied to a kilogram value labelled Kerbin one whole\n  // prefix tier too small.\n  /** Kilotonnes. */\n  kt: { dim: { kg: 1 }, ratio: 1e6, kind: \"mass\", ladder: \"mass\" },\n  /** Teragrams, a million tonnes. */\n  Tg: { dim: { kg: 1 }, ratio: 1e9, kind: \"mass\", ladder: \"mass\" },\n  /** Petagrams. */\n  Pg: { dim: { kg: 1 }, ratio: 1e12, kind: \"mass\", ladder: \"mass\" },\n  /** Exagrams. */\n  Eg: { dim: { kg: 1 }, ratio: 1e15, kind: \"mass\", ladder: \"mass\" },\n  /** Zettagrams. */\n  Zg: { dim: { kg: 1 }, ratio: 1e18, kind: \"mass\", ladder: \"mass\" },\n  /** Yottagrams. */\n  Yg: { dim: { kg: 1 }, ratio: 1e21, kind: \"mass\", ladder: \"mass\" },\n  /** Newtons, the base of force. */\n  N: { dim: { kg: 1, m: 1, s: -2 }, ratio: 1, kind: \"force\", ladder: \"force\" },\n  /** Kilonewtons. */\n  kN: {\n    dim: { kg: 1, m: 1, s: -2 },\n    ratio: 1e3,\n    kind: \"force\",\n    ladder: \"force\"\n  },\n  /** Meganewtons. */\n  MN: {\n    dim: { kg: 1, m: 1, s: -2 },\n    ratio: 1e6,\n    kind: \"force\",\n    ladder: \"force\"\n  },\n  /** Joules, the base of energy. */\n  J: {\n    dim: { kg: 1, m: 2, s: -2 },\n    ratio: 1,\n    kind: \"energy\",\n    coincidentWith: \"torque\"\n  },\n  // Same dimension as J, different quantity, so the two are declared\n  // COINCIDENTAL and refuse each other additively. `force.times(distance)`\n  // still lands here: `times` is deliberately outside the refusal, because a\n  // torque times an angle is work. `format=\"N·m\"` is how a torque keeps\n  // reading as a torque.\n  // `alias` because J was registered first and is what a computed\n  // {kg:1,m:2,s:-2} renders as; see the flag's own doc on UnitDefinition.\n  /*\n   * U+00B7 is an identifier character only from ES2015 on, so how this name is\n   * spelled in the emitted declarations decides whether a consumer on a lower\n   * target can parse them. Quoting it here does not carry: this table's type is\n   * synthesised, so tsc regenerates the name, and the formatter unquotes it\n   * again. `scripts/quote-downlevel-declaration-names.mjs` is what settles it.\n   */\n  /** Newton metres, torque. Shares a dimension with energy but cannot be added to it. */\n  \"N\\xB7m\": {\n    dim: { kg: 1, m: 2, s: -2 },\n    ratio: 1,\n    kind: \"torque\",\n    alias: true,\n    coincidentWith: \"energy\"\n  },\n  /** Watts, the base of power. */\n  W: { dim: { kg: 1, m: 2, s: -3 }, ratio: 1, kind: \"power\", ladder: \"power\" },\n  // A declared alias for the same dimension. It parses, and it never renders:\n  // the ratio-1 entry registered first (W) is what a computed power shows as.\n  /** Joules per second, a second name for watts that is never shown. */\n  \"J/s\": {\n    dim: { kg: 1, m: 2, s: -3 },\n    ratio: 1,\n    kind: \"power\",\n    alias: true,\n    ladder: \"power\"\n  },\n  /** Kilowatts. */\n  kW: {\n    dim: { kg: 1, m: 2, s: -3 },\n    ratio: 1e3,\n    kind: \"power\",\n    ladder: \"power\"\n  },\n  // Descends below the base unit: the upper atmosphere runs to fractions of a pascal.\n  /** Millipascals, for the thinnest air. */\n  mPa: {\n    dim: { kg: 1, m: -1, s: -2 },\n    ratio: 1e-3,\n    kind: \"pressure\",\n    ladder: \"pressure\"\n  },\n  /** Pascals, the base of pressure. */\n  Pa: {\n    dim: { kg: 1, m: -1, s: -2 },\n    ratio: 1,\n    kind: \"pressure\",\n    ladder: \"pressure\"\n  },\n  /** Kilopascals. */\n  kPa: {\n    dim: { kg: 1, m: -1, s: -2 },\n    ratio: 1e3,\n    kind: \"pressure\",\n    ladder: \"pressure\"\n  },\n  // Descends below the base unit for the same reason mPa does: air density falls from about a kilogram per cubic metre at sea level to grams and less.\n  /** Grams per cubic metre, for thin air. */\n  \"g/m\\xB3\": {\n    dim: { kg: 1, m: -3 },\n    ratio: 1e-3,\n    kind: \"density\",\n    ladder: \"density\"\n  },\n  /** Kilograms per cubic metre, the base of density. */\n  \"kg/m\\xB3\": {\n    dim: { kg: 1, m: -3 },\n    ratio: 1,\n    kind: \"density\",\n    ladder: \"density\"\n  },\n  // Multiples of standard gravity, the convention KSP's own geeForce reports.\n  /** Multiples of standard gravity, as KSP reports g-force. */\n  g: { dim: { m: 1, s: -2 }, ratio: STANDARD_GRAVITY, kind: \"acceleration\" },\n  /** Metres per second squared, the base of acceleration. */\n  \"m/s\\xB2\": { dim: { m: 1, s: -2 }, ratio: 1, kind: \"acceleration\" },\n  /** Cubic metres per second squared, the unit of a gravitational parameter. */\n  \"m\\xB3/s\\xB2\": { dim: { m: 3, s: -2 }, ratio: 1, kind: \"gravParameter\" },\n  /** Watts per square metre, irradiance. */\n  \"W/m\\xB2\": { dim: { kg: 1, s: -3 }, ratio: 1, kind: \"irradiance\" },\n  // ── Temperature ──────────────────────────────────────────────────────────\n  // Kelvin only. Celsius is a PRESENTATION unit the client asks for by name;\n  // leaving the token out means the mistake cannot be spelled.\n  /** Kelvin, the only temperature unit; Celsius is a presentation choice. */\n  K: { dim: { K: 1 }, ratio: 1, kind: \"temperature\" },\n  // ── Data, level, radiation ───────────────────────────────────────────────\n  /**\n   * The base of the data dimension, and the only data unit core declares.\n   *\n   * Rungs and families belong to whoever models them: an antenna mod deals in\n   * bits and a life-support mod in bytes, and neither has to know the other\n   * exists. What they cannot do is agree on an axis by accident. `Dimension`\n   * is an open string map, so a mod writing `{ bits: 1 }` instead of\n   * `{ bit: 1 }` would silently get a separate dimension, and a file size\n   * would stop being convertible with a link budget with nothing going red.\n   * Declaring the base here makes the axis name authoritative and spellable\n   * rather than a convention every mod retypes.\n   *\n   * Rates are not declared anywhere: `bit/s` and friends compose at lookup\n   * time from a data unit and `s`, so a family gets its per-second forms for\n   * free rather than one atom per rung.\n   */\n  bit: { dim: { bit: 1 }, ratio: 1, kind: \"data\", ladder: \"data\" },\n  // The one rate core declares, so the data-rate dimension has a name to\n  // render as. Rungs above it belong to whoever models them.\n  /** Bits per second, the data rate. */\n  \"bit/s\": {\n    dim: { bit: 1, s: -1 },\n    ratio: 1,\n    kind: \"dataRate\",\n    ladder: \"dataRate\"\n  },\n  /**\n   * Hertz, a frequency or a symbol rate. Its base is `cycle`, not the `rad` of\n   * plane angle and not a bare count: `s⁻¹` alone would decompose against\n   * `rad/s` and `count/s`, which are unrelated quantities.\n   */\n  Hz: {\n    dim: { cycle: 1, s: -1 },\n    ratio: 1,\n    kind: \"frequency\",\n    ladder: \"frequency\"\n  },\n  /** Mits, KSP's own unit of science data volume. */\n  Mit: { dim: { Mit: 1 }, ratio: 1, kind: \"scienceData\" },\n  /** Decibels, a logarithmic level that is never prefix-scaled. */\n  dB: { dim: { dB: 1 }, ratio: 1, kind: \"level\", log: true },\n  // Absorbed dose. Its base is `radDose`, NOT the `rad` of plane angle: they\n  // are unrelated quantities that collide on a glyph. Declaring the compound\n  // outright is what stops it decomposing into angle-per-second, which is a\n  // real dimension (rpm's) and would have compared equal.\n  /** Absorbed radiation dose per second, as the mod reports it. Unrelated to the angle unit radian. */\n  \"rad/s\": {\n    dim: { radDose: 1, s: -1 },\n    ratio: 1,\n    kind: \"doseRate\",\n    ladder: \"doseRate\"\n  },\n  // The scale a dose rate is READ at. The mod reports rad/s; an operator reads\n  // rad/h, and that conversion was a bare `* 3600` at the one widget that\n  // needed it. Same dimension, different scale, which is what `ratio` is for.\n  /** Absorbed radiation dose per hour, the scale an operator reads. */\n  \"rad/h\": {\n    dim: { radDose: 1, s: -1 },\n    ratio: 1 / 3600,\n    kind: \"doseRate\",\n    ladder: \"doseRate\"\n  },\n  // ── Career currencies ────────────────────────────────────────────────────\n  // Three separate bases, not one \"amount\": they are not interchangeable, and a\n  // formatter that treats reputation like funds thousands-separates a number\n  // that never exceeds a few hundred.\n  /** Career funds. */\n  funds: { dim: { funds: 1 }, ratio: 1, kind: \"funds\" },\n  /** Career science points. */\n  science: { dim: { science: 1 }, ratio: 1, kind: \"science\" },\n  // Per GAME-day, so the ratio is Kerbin's 21600s.\n  /** Science points per game day. */\n  \"science/day\": {\n    dim: { science: 1, s: -1 },\n    ratio: 1 / 21600,\n    kind: \"scienceRate\"\n  },\n  /** Career reputation. */\n  rep: { dim: { rep: 1 }, ratio: 1, kind: \"reputation\" },\n  // Money and standing as RATES, for the career models that make them flow\n  // rather than sit: a funding subsidy arriving and a standing cost leaving,\n  // both continuously, and a reputation that falls a little every day.\n  //\n  // Same game-day denominator, and the same caveat, as `science/day` above: the\n  // ratio here is Kerbin's day because the calendar is a property of the\n  // install rather than of the token, and a solar-system replacement moves it\n  // to 86400s. The number an operator READS is per day either way; only a\n  // conversion into another unit of this dimension is out, by the ratio of the\n  // two calendars.\n  // Spelled with the funds SYMBOL, like `rep/day` below it: `f` is what a\n  // balance renders as, and a rate that spelled the dimension out made the same\n  // quantity read two ways (\"289,848f\" against \"980.0 funds/day\").\n  /** Funds per game day. */\n  \"f/day\": {\n    dim: { funds: 1, s: -1 },\n    ratio: 1 / 21600,\n    kind: \"fundsRate\"\n  },\n  /** Reputation per game day. */\n  \"rep/day\": {\n    dim: { rep: 1, s: -1 },\n    ratio: 1 / 21600,\n    kind: \"reputationRate\"\n  },\n  // ── Non-physical, but still quantities ───────────────────────────────────\n  // A count is its own base. Adding three crew to a 0.5 ratio is nonsense, and\n  // collapsing them into dimensionless is what would have allowed it.\n  /** A whole number of things, its own base so it cannot be added to a ratio. */\n  count: { dim: { count: 1 }, ratio: 1, kind: \"count\" },\n  /** Units of a resource, as the game counts them. */\n  units: { dim: { resource: 1 }, ratio: 1, kind: \"resourceUnits\" },\n  /** Units of a resource per second. */\n  \"units/s\": { dim: { resource: 1, s: -1 }, ratio: 1, kind: \"resourceFlow\" },\n  // Dimensionless, three ways. All add correctly to each other, and each\n  // renders differently: a ratio is x100 with a %, a percentage must never be,\n  // and a dimensionless number is shown bare. Confusing ratio and percent\n  // yields either 0.62% or 6250%, both plausible enough on screen to go\n  // unnoticed, which is why they are separate.\n  /** A dimensionless number, shown bare. */\n  \"1\": { dim: {}, ratio: 1, kind: \"dimensionless\" },\n  // `alias` because \"1\" was registered first: `m.per(m)` renders as `1`.\n  /** A fraction, drawn multiplied by 100 with a percent sign. */\n  ratio: { dim: {}, ratio: 1, kind: \"ratio\", alias: true },\n  /** A percentage already multiplied by 100. */\n  \"%\": { dim: {}, ratio: 0.01, kind: \"percent\" },\n  // ── Real time, a DIFFERENT dimension from game time ──────────────────────\n  // A second is a second, but the calendars diverge above an hour: a KSP day\n  // is 6h and a real one is 24h. Kind cannot hold that distinction, because\n  // kind does not gate arithmetic, so game seconds and real seconds would add.\n  // Its own base symbol is what makes that an error.\n  //\n  // The `irl:` prefix is an internal key, never a rendered glyph: an IRL\n  // duration displays as \"s\" / \"min\" / \"h\" / \"d\" like any other, and what\n  // differs is what it will combine with. \"In one hour IRL, how much game time\n  // passes?\" is realDuration.times(warpRate), not an addition, and forbidding\n  // the addition is what stops an answer that is only right at 1x warp.\n  /** Real-world seconds, a different dimension from game seconds. */\n  \"irl:s\": { dim: { irlS: 1 }, ratio: 1, kind: \"irlTime\" },\n  /** Real-world minutes. */\n  \"irl:min\": { dim: { irlS: 1 }, ratio: 60, kind: \"irlTime\" },\n  /** Real-world hours. */\n  \"irl:h\": { dim: { irlS: 1 }, ratio: 60 * 60, kind: \"irlTime\" },\n  // Written as hours rather than as a literal because the literal is the one\n  // this codebase gets wrong: a KSP day is 21,600s and `styleguide-earth-day`\n  // exists to catch the 86,400 that a hand reaches for. THIS is the one place\n  // the 24-hour day is the right answer, and spelling it out says why.\n  /** Real-world days of 24 hours. */\n  \"irl:d\": { dim: { irlS: 1 }, ratio: 24 * 60 * 60, kind: \"irlTime\" }\n};\n\n// node_modules/@ksp-gonogo/sitrep-sdk/dist/unit-system/dimension.js\nvar DIMENSIONLESS = Object.freeze({});\nfunction key(dimension) {\n  return Object.keys(dimension).sort().map((base) => `${base}^${dimension[base]}`).join(\" \");\n}\n\n// node_modules/@ksp-gonogo/sitrep-sdk/dist/unit-system/registry.js\nvar registry = /* @__PURE__ */ new Map();\nvar byDimension = /* @__PURE__ */ new Map();\nvar listeners = /* @__PURE__ */ new Set();\nvar accepted = [];\nfunction index(symbol, definition) {\n  registry.set(symbol, definition);\n  const dimensionKey = key(definition.dim);\n  const existing = byDimension.get(dimensionKey) ?? [];\n  if (!existing.includes(symbol)) {\n    existing.push(symbol);\n  }\n  byDimension.set(dimensionKey, existing);\n}\nfunction resetUnitRegistry() {\n  registry.clear();\n  accepted.length = 0;\n  byDimension.clear();\n  for (const [symbol, definition] of Object.entries(UNIT_DEFINITIONS)) {\n    index(symbol, definition);\n  }\n}\nresetUnitRegistry();\nindex(\"EC/s\", {\n  dim: { resource: 1, s: -1 },\n  ratio: 1,\n  kind: \"resourceFlow\",\n  alias: true\n});\naccept({\n  symbol: \"EC/s\",\n  kind: \"resourceFlow\",\n  dimension: { resource: 1, s: -1 },\n  ratio: 1,\n  word: \"electric charge per second\"\n});\nfunction accept(unit) {\n  accepted.push(unit);\n  for (const listener of listeners)\n    listener(unit);\n}\n\n// node_modules/@ksp-gonogo/sitrep-sdk/dist/unit-system/calendar.js\nvar STOCK_KERBIN_CALENDAR = {\n  minute: 60,\n  hour: 3600,\n  day: 21600,\n  year: 426 * 21600\n};\n\n// node_modules/@ksp-gonogo/sitrep-sdk/dist/__generated__/contract.js\nvar GameMode;\n(function(GameMode2) {\n  GameMode2[GameMode2[\"Sandbox\"] = 0] = \"Sandbox\";\n  GameMode2[GameMode2[\"Career\"] = 1] = \"Career\";\n  GameMode2[GameMode2[\"Science\"] = 2] = \"Science\";\n  GameMode2[GameMode2[\"Unknown\"] = 3] = \"Unknown\";\n})(GameMode || (GameMode = {}));\nvar UnreachableReason;\n(function(UnreachableReason2) {\n  UnreachableReason2[UnreachableReason2[\"NoLongerExists\"] = 0] = \"NoLongerExists\";\n  UnreachableReason2[UnreachableReason2[\"NoLongerCentre\"] = 1] = \"NoLongerCentre\";\n})(UnreachableReason || (UnreachableReason = {}));\nvar UnlockKind;\n(function(UnlockKind2) {\n  UnlockKind2[UnlockKind2[\"Tech\"] = 0] = \"Tech\";\n  UnlockKind2[UnlockKind2[\"Facility\"] = 1] = \"Facility\";\n})(UnlockKind || (UnlockKind = {}));\nvar CommsControlSource;\n(function(CommsControlSource2) {\n  CommsControlSource2[CommsControlSource2[\"None\"] = 0] = \"None\";\n  CommsControlSource2[CommsControlSource2[\"Partial\"] = 1] = \"Partial\";\n  CommsControlSource2[CommsControlSource2[\"Full\"] = 2] = \"Full\";\n  CommsControlSource2[CommsControlSource2[\"Unknown\"] = 3] = \"Unknown\";\n})(CommsControlSource || (CommsControlSource = {}));\nvar SignalQuantity;\n(function(SignalQuantity2) {\n  SignalQuantity2[SignalQuantity2[\"Unknown\"] = 0] = \"Unknown\";\n  SignalQuantity2[SignalQuantity2[\"RangeFraction\"] = 1] = \"RangeFraction\";\n  SignalQuantity2[SignalQuantity2[\"DataRateHeadroom\"] = 2] = \"DataRateHeadroom\";\n  SignalQuantity2[SignalQuantity2[\"NoModel\"] = 3] = \"NoModel\";\n})(SignalQuantity || (SignalQuantity = {}));\nvar CommsControlStateKind;\n(function(CommsControlStateKind2) {\n  CommsControlStateKind2[CommsControlStateKind2[\"None\"] = 0] = \"None\";\n  CommsControlStateKind2[CommsControlStateKind2[\"PartialManoeuvre\"] = 1] = \"PartialManoeuvre\";\n  CommsControlStateKind2[CommsControlStateKind2[\"Full\"] = 2] = \"Full\";\n  CommsControlStateKind2[CommsControlStateKind2[\"Unknown\"] = 3] = \"Unknown\";\n})(CommsControlStateKind || (CommsControlStateKind = {}));\nvar CommsHopKind;\n(function(CommsHopKind2) {\n  CommsHopKind2[CommsHopKind2[\"Home\"] = 0] = \"Home\";\n  CommsHopKind2[CommsHopKind2[\"Relay\"] = 1] = \"Relay\";\n  CommsHopKind2[CommsHopKind2[\"Vessel\"] = 2] = \"Vessel\";\n})(CommsHopKind || (CommsHopKind = {}));\nvar CommsDelaySource;\n(function(CommsDelaySource2) {\n  CommsDelaySource2[CommsDelaySource2[\"None\"] = 0] = \"None\";\n  CommsDelaySource2[CommsDelaySource2[\"SignalDelay\"] = 1] = \"SignalDelay\";\n  CommsDelaySource2[CommsDelaySource2[\"NoCommsModel\"] = 2] = \"NoCommsModel\";\n})(CommsDelaySource || (CommsDelaySource = {}));\nvar JourneyEventKind;\n(function(JourneyEventKind2) {\n  JourneyEventKind2[JourneyEventKind2[\"Held\"] = 0] = \"Held\";\n  JourneyEventKind2[JourneyEventKind2[\"Departed\"] = 1] = \"Departed\";\n  JourneyEventKind2[JourneyEventKind2[\"Expired\"] = 2] = \"Expired\";\n  JourneyEventKind2[JourneyEventKind2[\"Cancelled\"] = 3] = \"Cancelled\";\n  JourneyEventKind2[JourneyEventKind2[\"Waiting\"] = 4] = \"Waiting\";\n  JourneyEventKind2[JourneyEventKind2[\"Discarded\"] = 5] = \"Discarded\";\n  JourneyEventKind2[JourneyEventKind2[\"CancelStored\"] = 6] = \"CancelStored\";\n  JourneyEventKind2[JourneyEventKind2[\"CancelLate\"] = 7] = \"CancelLate\";\n  JourneyEventKind2[JourneyEventKind2[\"CancelLateHere\"] = 8] = \"CancelLateHere\";\n  JourneyEventKind2[JourneyEventKind2[\"Ran\"] = 9] = \"Ran\";\n  JourneyEventKind2[JourneyEventKind2[\"LostOnLanding\"] = 10] = \"LostOnLanding\";\n})(JourneyEventKind || (JourneyEventKind = {}));\nvar CrewStanding;\n(function(CrewStanding2) {\n  CrewStanding2[CrewStanding2[\"Unknown\"] = 0] = \"Unknown\";\n  CrewStanding2[CrewStanding2[\"Applicant\"] = 1] = \"Applicant\";\n  CrewStanding2[CrewStanding2[\"Available\"] = 2] = \"Available\";\n  CrewStanding2[CrewStanding2[\"Assigned\"] = 3] = \"Assigned\";\n  CrewStanding2[CrewStanding2[\"Resting\"] = 4] = \"Resting\";\n  CrewStanding2[CrewStanding2[\"Dead\"] = 5] = \"Dead\";\n  CrewStanding2[CrewStanding2[\"Missing\"] = 6] = \"Missing\";\n})(CrewStanding || (CrewStanding = {}));\nvar FlightEndReason;\n(function(FlightEndReason2) {\n  FlightEndReason2[FlightEndReason2[\"Recovered\"] = 0] = \"Recovered\";\n  FlightEndReason2[FlightEndReason2[\"Crashed\"] = 1] = \"Crashed\";\n  FlightEndReason2[FlightEndReason2[\"Reverted\"] = 2] = \"Reverted\";\n  FlightEndReason2[FlightEndReason2[\"Destroyed\"] = 3] = \"Destroyed\";\n  FlightEndReason2[FlightEndReason2[\"Terminated\"] = 4] = \"Terminated\";\n  FlightEndReason2[FlightEndReason2[\"Docked\"] = 5] = \"Docked\";\n})(FlightEndReason || (FlightEndReason = {}));\nvar GameAlarmKind;\n(function(GameAlarmKind2) {\n  GameAlarmKind2[GameAlarmKind2[\"Time\"] = 0] = \"Time\";\n  GameAlarmKind2[GameAlarmKind2[\"TransferWindow\"] = 1] = \"TransferWindow\";\n  GameAlarmKind2[GameAlarmKind2[\"SoiChange\"] = 2] = \"SoiChange\";\n  GameAlarmKind2[GameAlarmKind2[\"Apoapsis\"] = 3] = \"Apoapsis\";\n  GameAlarmKind2[GameAlarmKind2[\"Periapsis\"] = 4] = \"Periapsis\";\n  GameAlarmKind2[GameAlarmKind2[\"Maneuver\"] = 5] = \"Maneuver\";\n  GameAlarmKind2[GameAlarmKind2[\"Other\"] = 6] = \"Other\";\n})(GameAlarmKind || (GameAlarmKind = {}));\nvar GameAlarmWarp;\n(function(GameAlarmWarp2) {\n  GameAlarmWarp2[GameAlarmWarp2[\"Nothing\"] = 0] = \"Nothing\";\n  GameAlarmWarp2[GameAlarmWarp2[\"StopWarp\"] = 1] = \"StopWarp\";\n  GameAlarmWarp2[GameAlarmWarp2[\"Pause\"] = 2] = \"Pause\";\n})(GameAlarmWarp || (GameAlarmWarp = {}));\nvar KspRosterStatus;\n(function(KspRosterStatus2) {\n  KspRosterStatus2[KspRosterStatus2[\"Available\"] = 0] = \"Available\";\n  KspRosterStatus2[KspRosterStatus2[\"Assigned\"] = 1] = \"Assigned\";\n  KspRosterStatus2[KspRosterStatus2[\"Dead\"] = 2] = \"Dead\";\n  KspRosterStatus2[KspRosterStatus2[\"Missing\"] = 3] = \"Missing\";\n})(KspRosterStatus || (KspRosterStatus = {}));\nvar KspParameterState;\n(function(KspParameterState2) {\n  KspParameterState2[KspParameterState2[\"Incomplete\"] = 0] = \"Incomplete\";\n  KspParameterState2[KspParameterState2[\"Complete\"] = 1] = \"Complete\";\n  KspParameterState2[KspParameterState2[\"Failed\"] = 2] = \"Failed\";\n})(KspParameterState || (KspParameterState = {}));\nvar KspContractPrestige;\n(function(KspContractPrestige2) {\n  KspContractPrestige2[KspContractPrestige2[\"Trivial\"] = 0] = \"Trivial\";\n  KspContractPrestige2[KspContractPrestige2[\"Significant\"] = 1] = \"Significant\";\n  KspContractPrestige2[KspContractPrestige2[\"Exceptional\"] = 2] = \"Exceptional\";\n})(KspContractPrestige || (KspContractPrestige = {}));\nvar KspPartCategory;\n(function(KspPartCategory2) {\n  KspPartCategory2[KspPartCategory2[\"Propulsion\"] = 0] = \"Propulsion\";\n  KspPartCategory2[KspPartCategory2[\"Control\"] = 1] = \"Control\";\n  KspPartCategory2[KspPartCategory2[\"Structural\"] = 2] = \"Structural\";\n  KspPartCategory2[KspPartCategory2[\"Aero\"] = 3] = \"Aero\";\n  KspPartCategory2[KspPartCategory2[\"Utility\"] = 4] = \"Utility\";\n  KspPartCategory2[KspPartCategory2[\"Science\"] = 5] = \"Science\";\n  KspPartCategory2[KspPartCategory2[\"Pods\"] = 6] = \"Pods\";\n  KspPartCategory2[KspPartCategory2[\"FuelTank\"] = 7] = \"FuelTank\";\n  KspPartCategory2[KspPartCategory2[\"Engine\"] = 8] = \"Engine\";\n  KspPartCategory2[KspPartCategory2[\"Communication\"] = 9] = \"Communication\";\n  KspPartCategory2[KspPartCategory2[\"Electrical\"] = 10] = \"Electrical\";\n  KspPartCategory2[KspPartCategory2[\"Ground\"] = 11] = \"Ground\";\n  KspPartCategory2[KspPartCategory2[\"Thermal\"] = 12] = \"Thermal\";\n  KspPartCategory2[KspPartCategory2[\"Payload\"] = 13] = \"Payload\";\n  KspPartCategory2[KspPartCategory2[\"Coupling\"] = 14] = \"Coupling\";\n  KspPartCategory2[KspPartCategory2[\"Cargo\"] = 15] = \"Cargo\";\n  KspPartCategory2[KspPartCategory2[\"Robotics\"] = 16] = \"Robotics\";\n  KspPartCategory2[KspPartCategory2[\"none\"] = -1] = \"none\";\n})(KspPartCategory || (KspPartCategory = {}));\nvar KspActionGroup;\n(function(KspActionGroup2) {\n  KspActionGroup2[KspActionGroup2[\"None\"] = 0] = \"None\";\n  KspActionGroup2[KspActionGroup2[\"Stage\"] = 1] = \"Stage\";\n  KspActionGroup2[KspActionGroup2[\"Gear\"] = 2] = \"Gear\";\n  KspActionGroup2[KspActionGroup2[\"Light\"] = 4] = \"Light\";\n  KspActionGroup2[KspActionGroup2[\"RCS\"] = 8] = \"RCS\";\n  KspActionGroup2[KspActionGroup2[\"SAS\"] = 16] = \"SAS\";\n  KspActionGroup2[KspActionGroup2[\"Brakes\"] = 32] = \"Brakes\";\n  KspActionGroup2[KspActionGroup2[\"Abort\"] = 64] = \"Abort\";\n  KspActionGroup2[KspActionGroup2[\"Custom01\"] = 128] = \"Custom01\";\n  KspActionGroup2[KspActionGroup2[\"Custom02\"] = 256] = \"Custom02\";\n  KspActionGroup2[KspActionGroup2[\"Custom03\"] = 512] = \"Custom03\";\n  KspActionGroup2[KspActionGroup2[\"Custom04\"] = 1024] = \"Custom04\";\n  KspActionGroup2[KspActionGroup2[\"Custom05\"] = 2048] = \"Custom05\";\n  KspActionGroup2[KspActionGroup2[\"Custom06\"] = 4096] = \"Custom06\";\n  KspActionGroup2[KspActionGroup2[\"Custom07\"] = 8192] = \"Custom07\";\n  KspActionGroup2[KspActionGroup2[\"Custom08\"] = 16384] = \"Custom08\";\n  KspActionGroup2[KspActionGroup2[\"Custom09\"] = 32768] = \"Custom09\";\n  KspActionGroup2[KspActionGroup2[\"Custom10\"] = 65536] = \"Custom10\";\n  KspActionGroup2[KspActionGroup2[\"REPLACEWITHDEFAULT\"] = -1] = \"REPLACEWITHDEFAULT\";\n})(KspActionGroup || (KspActionGroup = {}));\nvar KspEditorFacility;\n(function(KspEditorFacility2) {\n  KspEditorFacility2[KspEditorFacility2[\"None\"] = 0] = \"None\";\n  KspEditorFacility2[KspEditorFacility2[\"VAB\"] = 1] = \"VAB\";\n  KspEditorFacility2[KspEditorFacility2[\"SPH\"] = 2] = \"SPH\";\n})(KspEditorFacility || (KspEditorFacility = {}));\nvar KspSpaceCenterFacility;\n(function(KspSpaceCenterFacility2) {\n  KspSpaceCenterFacility2[KspSpaceCenterFacility2[\"Administration\"] = 0] = \"Administration\";\n  KspSpaceCenterFacility2[KspSpaceCenterFacility2[\"AstronautComplex\"] = 1] = \"AstronautComplex\";\n  KspSpaceCenterFacility2[KspSpaceCenterFacility2[\"LaunchPad\"] = 2] = \"LaunchPad\";\n  KspSpaceCenterFacility2[KspSpaceCenterFacility2[\"MissionControl\"] = 3] = \"MissionControl\";\n  KspSpaceCenterFacility2[KspSpaceCenterFacility2[\"ResearchAndDevelopment\"] = 4] = \"ResearchAndDevelopment\";\n  KspSpaceCenterFacility2[KspSpaceCenterFacility2[\"Runway\"] = 5] = \"Runway\";\n  KspSpaceCenterFacility2[KspSpaceCenterFacility2[\"TrackingStation\"] = 6] = \"TrackingStation\";\n  KspSpaceCenterFacility2[KspSpaceCenterFacility2[\"SpaceplaneHangar\"] = 7] = \"SpaceplaneHangar\";\n  KspSpaceCenterFacility2[KspSpaceCenterFacility2[\"VehicleAssemblyBuilding\"] = 8] = \"VehicleAssemblyBuilding\";\n})(KspSpaceCenterFacility || (KspSpaceCenterFacility = {}));\nvar KspResourceFlowMode;\n(function(KspResourceFlowMode2) {\n  KspResourceFlowMode2[KspResourceFlowMode2[\"NO_FLOW\"] = 0] = \"NO_FLOW\";\n  KspResourceFlowMode2[KspResourceFlowMode2[\"ALL_VESSEL\"] = 1] = \"ALL_VESSEL\";\n  KspResourceFlowMode2[KspResourceFlowMode2[\"STAGE_PRIORITY_FLOW\"] = 2] = \"STAGE_PRIORITY_FLOW\";\n  KspResourceFlowMode2[KspResourceFlowMode2[\"STACK_PRIORITY_SEARCH\"] = 3] = \"STACK_PRIORITY_SEARCH\";\n  KspResourceFlowMode2[KspResourceFlowMode2[\"ALL_VESSEL_BALANCE\"] = 4] = \"ALL_VESSEL_BALANCE\";\n  KspResourceFlowMode2[KspResourceFlowMode2[\"STAGE_PRIORITY_FLOW_BALANCE\"] = 5] = \"STAGE_PRIORITY_FLOW_BALANCE\";\n  KspResourceFlowMode2[KspResourceFlowMode2[\"STAGE_STACK_FLOW\"] = 6] = \"STAGE_STACK_FLOW\";\n  KspResourceFlowMode2[KspResourceFlowMode2[\"STAGE_STACK_FLOW_BALANCE\"] = 7] = \"STAGE_STACK_FLOW_BALANCE\";\n  KspResourceFlowMode2[KspResourceFlowMode2[\"NULL\"] = 8] = \"NULL\";\n})(KspResourceFlowMode || (KspResourceFlowMode = {}));\nvar KspTankFlowMode;\n(function(KspTankFlowMode2) {\n  KspTankFlowMode2[KspTankFlowMode2[\"None\"] = 0] = \"None\";\n  KspTankFlowMode2[KspTankFlowMode2[\"Out\"] = 1] = \"Out\";\n  KspTankFlowMode2[KspTankFlowMode2[\"In\"] = 2] = \"In\";\n  KspTankFlowMode2[KspTankFlowMode2[\"Both\"] = 3] = \"Both\";\n})(KspTankFlowMode || (KspTankFlowMode = {}));\nvar Quality;\n(function(Quality2) {\n  Quality2[Quality2[\"OnRails\"] = 0] = \"OnRails\";\n  Quality2[Quality2[\"Loaded\"] = 1] = \"Loaded\";\n})(Quality || (Quality = {}));\nvar Staleness;\n(function(Staleness2) {\n  Staleness2[Staleness2[\"Fresh\"] = 0] = \"Fresh\";\n  Staleness2[Staleness2[\"Held\"] = 1] = \"Held\";\n  Staleness2[Staleness2[\"LastBeforeBlackout\"] = 2] = \"LastBeforeBlackout\";\n  Staleness2[Staleness2[\"Recorded\"] = 3] = \"Recorded\";\n})(Staleness || (Staleness = {}));\nvar MissionObjectiveState;\n(function(MissionObjectiveState2) {\n  MissionObjectiveState2[MissionObjectiveState2[\"Pending\"] = 0] = \"Pending\";\n  MissionObjectiveState2[MissionObjectiveState2[\"Active\"] = 1] = \"Active\";\n  MissionObjectiveState2[MissionObjectiveState2[\"Reached\"] = 2] = \"Reached\";\n  MissionObjectiveState2[MissionObjectiveState2[\"Failed\"] = 3] = \"Failed\";\n})(MissionObjectiveState || (MissionObjectiveState = {}));\nvar TransferJobState;\n(function(TransferJobState2) {\n  TransferJobState2[TransferJobState2[\"Running\"] = 0] = \"Running\";\n  TransferJobState2[TransferJobState2[\"Ended\"] = 1] = \"Ended\";\n})(TransferJobState || (TransferJobState = {}));\nvar TransferEndReason;\n(function(TransferEndReason2) {\n  TransferEndReason2[TransferEndReason2[\"AmountMoved\"] = 0] = \"AmountMoved\";\n  TransferEndReason2[TransferEndReason2[\"DestinationsFull\"] = 1] = \"DestinationsFull\";\n  TransferEndReason2[TransferEndReason2[\"SourcesEmpty\"] = 2] = \"SourcesEmpty\";\n  TransferEndReason2[TransferEndReason2[\"Stopped\"] = 3] = \"Stopped\";\n  TransferEndReason2[TransferEndReason2[\"PartsLeft\"] = 4] = \"PartsLeft\";\n  TransferEndReason2[TransferEndReason2[\"VesselLeft\"] = 5] = \"VesselLeft\";\n  TransferEndReason2[TransferEndReason2[\"SceneLeft\"] = 6] = \"SceneLeft\";\n})(TransferEndReason || (TransferEndReason = {}));\nvar ScetAlarmConditionKind;\n(function(ScetAlarmConditionKind2) {\n  ScetAlarmConditionKind2[ScetAlarmConditionKind2[\"Time\"] = 0] = \"Time\";\n  ScetAlarmConditionKind2[ScetAlarmConditionKind2[\"Threshold\"] = 1] = \"Threshold\";\n  ScetAlarmConditionKind2[ScetAlarmConditionKind2[\"ContractParameter\"] = 2] = \"ContractParameter\";\n  ScetAlarmConditionKind2[ScetAlarmConditionKind2[\"TopicInstant\"] = 3] = \"TopicInstant\";\n})(ScetAlarmConditionKind || (ScetAlarmConditionKind = {}));\nvar ScetAlarmThresholdOp;\n(function(ScetAlarmThresholdOp2) {\n  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2[\"GreaterThan\"] = 0] = \"GreaterThan\";\n  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2[\"GreaterThanOrEqual\"] = 1] = \"GreaterThanOrEqual\";\n  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2[\"LessThan\"] = 2] = \"LessThan\";\n  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2[\"LessThanOrEqual\"] = 3] = \"LessThanOrEqual\";\n  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2[\"Equal\"] = 4] = \"Equal\";\n  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2[\"NotEqual\"] = 5] = \"NotEqual\";\n})(ScetAlarmThresholdOp || (ScetAlarmThresholdOp = {}));\nvar ScetAlarmState;\n(function(ScetAlarmState2) {\n  ScetAlarmState2[ScetAlarmState2[\"Armed\"] = 0] = \"Armed\";\n  ScetAlarmState2[ScetAlarmState2[\"Fired\"] = 1] = \"Fired\";\n  ScetAlarmState2[ScetAlarmState2[\"Unreachable\"] = 2] = \"Unreachable\";\n  ScetAlarmState2[ScetAlarmState2[\"Cancelled\"] = 3] = \"Cancelled\";\n  ScetAlarmState2[ScetAlarmState2[\"DeletedInGame\"] = 4] = \"DeletedInGame\";\n})(ScetAlarmState || (ScetAlarmState = {}));\nvar ScetAlarmActionKind;\n(function(ScetAlarmActionKind2) {\n  ScetAlarmActionKind2[ScetAlarmActionKind2[\"ActionGroup\"] = 0] = \"ActionGroup\";\n  ScetAlarmActionKind2[ScetAlarmActionKind2[\"Stage\"] = 1] = \"Stage\";\n  ScetAlarmActionKind2[ScetAlarmActionKind2[\"Sas\"] = 2] = \"Sas\";\n  ScetAlarmActionKind2[ScetAlarmActionKind2[\"Rcs\"] = 3] = \"Rcs\";\n  ScetAlarmActionKind2[ScetAlarmActionKind2[\"Lights\"] = 4] = \"Lights\";\n  ScetAlarmActionKind2[ScetAlarmActionKind2[\"Gear\"] = 5] = \"Gear\";\n  ScetAlarmActionKind2[ScetAlarmActionKind2[\"Brakes\"] = 6] = \"Brakes\";\n  ScetAlarmActionKind2[ScetAlarmActionKind2[\"Abort\"] = 7] = \"Abort\";\n})(ScetAlarmActionKind || (ScetAlarmActionKind = {}));\nvar DeployedOffReason;\n(function(DeployedOffReason2) {\n  DeployedOffReason2[DeployedOffReason2[\"Completed\"] = 0] = \"Completed\";\n  DeployedOffReason2[DeployedOffReason2[\"InvalidSituation\"] = 1] = \"InvalidSituation\";\n  DeployedOffReason2[DeployedOffReason2[\"Unknown\"] = 2] = \"Unknown\";\n})(DeployedOffReason || (DeployedOffReason = {}));\nvar DeployedPowerState;\n(function(DeployedPowerState2) {\n  DeployedPowerState2[DeployedPowerState2[\"Powered\"] = 0] = \"Powered\";\n  DeployedPowerState2[DeployedPowerState2[\"Unpowered\"] = 1] = \"Unpowered\";\n  DeployedPowerState2[DeployedPowerState2[\"ControllerDisabled\"] = 2] = \"ControllerDisabled\";\n  DeployedPowerState2[DeployedPowerState2[\"Disabled\"] = 3] = \"Disabled\";\n  DeployedPowerState2[DeployedPowerState2[\"NotConnected\"] = 4] = \"NotConnected\";\n  DeployedPowerState2[DeployedPowerState2[\"NotDeployed\"] = 5] = \"NotDeployed\";\n})(DeployedPowerState || (DeployedPowerState = {}));\nvar SettingsPersistenceState;\n(function(SettingsPersistenceState2) {\n  SettingsPersistenceState2[SettingsPersistenceState2[\"Saved\"] = 0] = \"Saved\";\n  SettingsPersistenceState2[SettingsPersistenceState2[\"MemoryOnly\"] = 1] = \"MemoryOnly\";\n  SettingsPersistenceState2[SettingsPersistenceState2[\"Recovered\"] = 2] = \"Recovered\";\n  SettingsPersistenceState2[SettingsPersistenceState2[\"Defaults\"] = 3] = \"Defaults\";\n  SettingsPersistenceState2[SettingsPersistenceState2[\"Unreadable\"] = 4] = \"Unreadable\";\n})(SettingsPersistenceState || (SettingsPersistenceState = {}));\nvar RosterCommsControlSource;\n(function(RosterCommsControlSource2) {\n  RosterCommsControlSource2[RosterCommsControlSource2[\"None\"] = 0] = \"None\";\n  RosterCommsControlSource2[RosterCommsControlSource2[\"Partial\"] = 1] = \"Partial\";\n  RosterCommsControlSource2[RosterCommsControlSource2[\"Full\"] = 2] = \"Full\";\n  RosterCommsControlSource2[RosterCommsControlSource2[\"Unknown\"] = 3] = \"Unknown\";\n})(RosterCommsControlSource || (RosterCommsControlSource = {}));\nvar RosterPlaceSource;\n(function(RosterPlaceSource2) {\n  RosterPlaceSource2[RosterPlaceSource2[\"Heard\"] = 0] = \"Heard\";\n  RosterPlaceSource2[RosterPlaceSource2[\"Seen\"] = 1] = \"Seen\";\n})(RosterPlaceSource || (RosterPlaceSource = {}));\nvar CatalogContact;\n(function(CatalogContact2) {\n  CatalogContact2[CatalogContact2[\"InContact\"] = 0] = \"InContact\";\n  CatalogContact2[CatalogContact2[\"Silent\"] = 1] = \"Silent\";\n  CatalogContact2[CatalogContact2[\"Overdue\"] = 2] = \"Overdue\";\n  CatalogContact2[CatalogContact2[\"Lost\"] = 3] = \"Lost\";\n  CatalogContact2[CatalogContact2[\"Gone\"] = 4] = \"Gone\";\n})(CatalogContact || (CatalogContact = {}));\nvar CatalogEnd;\n(function(CatalogEnd2) {\n  CatalogEnd2[CatalogEnd2[\"Destroyed\"] = 0] = \"Destroyed\";\n  CatalogEnd2[CatalogEnd2[\"Terminated\"] = 1] = \"Terminated\";\n})(CatalogEnd || (CatalogEnd = {}));\nvar CatalogCrew;\n(function(CatalogCrew2) {\n  CatalogCrew2[CatalogCrew2[\"Known\"] = 0] = \"Known\";\n  CatalogCrew2[CatalogCrew2[\"Unknown\"] = 1] = \"Unknown\";\n  CatalogCrew2[CatalogCrew2[\"PresumedLost\"] = 2] = \"PresumedLost\";\n  CatalogCrew2[CatalogCrew2[\"Lost\"] = 3] = \"Lost\";\n})(CatalogCrew || (CatalogCrew = {}));\nvar TargetKnowledge;\n(function(TargetKnowledge2) {\n  TargetKnowledge2[TargetKnowledge2[\"InRange\"] = 0] = \"InRange\";\n  TargetKnowledge2[TargetKnowledge2[\"DirectLink\"] = 1] = \"DirectLink\";\n  TargetKnowledge2[TargetKnowledge2[\"CommandCentre\"] = 2] = \"CommandCentre\";\n})(TargetKnowledge || (TargetKnowledge = {}));\nvar GateOutcome;\n(function(GateOutcome2) {\n  GateOutcome2[GateOutcome2[\"Pass\"] = 0] = \"Pass\";\n  GateOutcome2[GateOutcome2[\"Fail\"] = 1] = \"Fail\";\n  GateOutcome2[GateOutcome2[\"Abstain\"] = 2] = \"Abstain\";\n  GateOutcome2[GateOutcome2[\"Unknown\"] = 3] = \"Unknown\";\n  GateOutcome2[GateOutcome2[\"Advise\"] = 4] = \"Advise\";\n})(GateOutcome || (GateOutcome = {}));\nvar SettingKind;\n(function(SettingKind2) {\n  SettingKind2[SettingKind2[\"Text\"] = 0] = \"Text\";\n  SettingKind2[SettingKind2[\"Bool\"] = 1] = \"Bool\";\n  SettingKind2[SettingKind2[\"Number\"] = 2] = \"Number\";\n})(SettingKind || (SettingKind = {}));\nvar ControlState;\n(function(ControlState2) {\n  ControlState2[ControlState2[\"None\"] = 0] = \"None\";\n  ControlState2[ControlState2[\"Probe\"] = 1] = \"Probe\";\n  ControlState2[ControlState2[\"Kerbal\"] = 2] = \"Kerbal\";\n  ControlState2[ControlState2[\"Partial\"] = 3] = \"Partial\";\n  ControlState2[ControlState2[\"Full\"] = 4] = \"Full\";\n  ControlState2[ControlState2[\"ProbeNone\"] = 5] = \"ProbeNone\";\n  ControlState2[ControlState2[\"ProbePartial\"] = 6] = \"ProbePartial\";\n  ControlState2[ControlState2[\"ProbeFull\"] = 7] = \"ProbeFull\";\n  ControlState2[ControlState2[\"KerbalNone\"] = 8] = \"KerbalNone\";\n  ControlState2[ControlState2[\"KerbalPartial\"] = 9] = \"KerbalPartial\";\n  ControlState2[ControlState2[\"KerbalFull\"] = 10] = \"KerbalFull\";\n  ControlState2[ControlState2[\"Unknown\"] = 11] = \"Unknown\";\n})(ControlState || (ControlState = {}));\nvar SpeedDisplayMode;\n(function(SpeedDisplayMode2) {\n  SpeedDisplayMode2[SpeedDisplayMode2[\"Orbit\"] = 0] = \"Orbit\";\n  SpeedDisplayMode2[SpeedDisplayMode2[\"Surface\"] = 1] = \"Surface\";\n  SpeedDisplayMode2[SpeedDisplayMode2[\"Target\"] = 2] = \"Target\";\n})(SpeedDisplayMode || (SpeedDisplayMode = {}));\nvar SasMode;\n(function(SasMode2) {\n  SasMode2[SasMode2[\"StabilityAssist\"] = 0] = \"StabilityAssist\";\n  SasMode2[SasMode2[\"Prograde\"] = 1] = \"Prograde\";\n  SasMode2[SasMode2[\"Retrograde\"] = 2] = \"Retrograde\";\n  SasMode2[SasMode2[\"Normal\"] = 3] = \"Normal\";\n  SasMode2[SasMode2[\"Antinormal\"] = 4] = \"Antinormal\";\n  SasMode2[SasMode2[\"RadialIn\"] = 5] = \"RadialIn\";\n  SasMode2[SasMode2[\"RadialOut\"] = 6] = \"RadialOut\";\n  SasMode2[SasMode2[\"Target\"] = 7] = \"Target\";\n  SasMode2[SasMode2[\"AntiTarget\"] = 8] = \"AntiTarget\";\n  SasMode2[SasMode2[\"Maneuver\"] = 9] = \"Maneuver\";\n  SasMode2[SasMode2[\"Unknown\"] = 10] = \"Unknown\";\n})(SasMode || (SasMode = {}));\nvar DockingPortState;\n(function(DockingPortState2) {\n  DockingPortState2[DockingPortState2[\"Ready\"] = 0] = \"Ready\";\n  DockingPortState2[DockingPortState2[\"Acquire\"] = 1] = \"Acquire\";\n  DockingPortState2[DockingPortState2[\"PreAttached\"] = 2] = \"PreAttached\";\n  DockingPortState2[DockingPortState2[\"Docked\"] = 3] = \"Docked\";\n  DockingPortState2[DockingPortState2[\"Disengage\"] = 4] = \"Disengage\";\n  DockingPortState2[DockingPortState2[\"Disabled\"] = 5] = \"Disabled\";\n})(DockingPortState || (DockingPortState = {}));\nvar Situation;\n(function(Situation2) {\n  Situation2[Situation2[\"Landed\"] = 0] = \"Landed\";\n  Situation2[Situation2[\"Splashed\"] = 1] = \"Splashed\";\n  Situation2[Situation2[\"PreLaunch\"] = 2] = \"PreLaunch\";\n  Situation2[Situation2[\"Orbiting\"] = 3] = \"Orbiting\";\n  Situation2[Situation2[\"Escaping\"] = 4] = \"Escaping\";\n  Situation2[Situation2[\"Flying\"] = 5] = \"Flying\";\n  Situation2[Situation2[\"SubOrbital\"] = 6] = \"SubOrbital\";\n  Situation2[Situation2[\"Docked\"] = 7] = \"Docked\";\n  Situation2[Situation2[\"Unknown\"] = 8] = \"Unknown\";\n})(Situation || (Situation = {}));\nvar VesselType;\n(function(VesselType2) {\n  VesselType2[VesselType2[\"Ship\"] = 0] = \"Ship\";\n  VesselType2[VesselType2[\"Station\"] = 1] = \"Station\";\n  VesselType2[VesselType2[\"Lander\"] = 2] = \"Lander\";\n  VesselType2[VesselType2[\"Probe\"] = 3] = \"Probe\";\n  VesselType2[VesselType2[\"Rover\"] = 4] = \"Rover\";\n  VesselType2[VesselType2[\"Base\"] = 5] = \"Base\";\n  VesselType2[VesselType2[\"Relay\"] = 6] = \"Relay\";\n  VesselType2[VesselType2[\"EVA\"] = 7] = \"EVA\";\n  VesselType2[VesselType2[\"Flag\"] = 8] = \"Flag\";\n  VesselType2[VesselType2[\"Debris\"] = 9] = \"Debris\";\n  VesselType2[VesselType2[\"SpaceObject\"] = 10] = \"SpaceObject\";\n  VesselType2[VesselType2[\"DeployedScienceController\"] = 11] = \"DeployedScienceController\";\n  VesselType2[VesselType2[\"DeployedSciencePart\"] = 12] = \"DeployedSciencePart\";\n  VesselType2[VesselType2[\"DroppedPart\"] = 13] = \"DroppedPart\";\n  VesselType2[VesselType2[\"Unknown\"] = 14] = \"Unknown\";\n  VesselType2[VesselType2[\"Plane\"] = 15] = \"Plane\";\n  VesselType2[VesselType2[\"DeployedGroundPart\"] = 16] = \"DeployedGroundPart\";\n})(VesselType || (VesselType = {}));\nvar TransitionType;\n(function(TransitionType2) {\n  TransitionType2[TransitionType2[\"Initial\"] = 0] = \"Initial\";\n  TransitionType2[TransitionType2[\"Final\"] = 1] = \"Final\";\n  TransitionType2[TransitionType2[\"Encounter\"] = 2] = \"Encounter\";\n  TransitionType2[TransitionType2[\"Escape\"] = 3] = \"Escape\";\n  TransitionType2[TransitionType2[\"Maneuver\"] = 4] = \"Maneuver\";\n  TransitionType2[TransitionType2[\"Collision\"] = 5] = \"Collision\";\n  TransitionType2[TransitionType2[\"Unknown\"] = 6] = \"Unknown\";\n})(TransitionType || (TransitionType = {}));\nvar ManeuverFrame;\n(function(ManeuverFrame2) {\n  ManeuverFrame2[ManeuverFrame2[\"RadialNormalPrograde\"] = 0] = \"RadialNormalPrograde\";\n  ManeuverFrame2[ManeuverFrame2[\"Unknown\"] = 1] = \"Unknown\";\n})(ManeuverFrame || (ManeuverFrame = {}));\nvar PropagationHorizonKind;\n(function(PropagationHorizonKind2) {\n  PropagationHorizonKind2[PropagationHorizonKind2[\"Unspecified\"] = 0] = \"Unspecified\";\n  PropagationHorizonKind2[PropagationHorizonKind2[\"Unbounded\"] = 1] = \"Unbounded\";\n  PropagationHorizonKind2[PropagationHorizonKind2[\"Until\"] = 2] = \"Until\";\n})(PropagationHorizonKind || (PropagationHorizonKind = {}));\nvar TrajectoryKind;\n(function(TrajectoryKind2) {\n  TrajectoryKind2[TrajectoryKind2[\"Unspecified\"] = 0] = \"Unspecified\";\n  TrajectoryKind2[TrajectoryKind2[\"Analytic\"] = 1] = \"Analytic\";\n  TrajectoryKind2[TrajectoryKind2[\"Integrated\"] = 2] = \"Integrated\";\n})(TrajectoryKind || (TrajectoryKind = {}));\nvar PhysicsMode;\n(function(PhysicsMode2) {\n  PhysicsMode2[PhysicsMode2[\"OnRails\"] = 0] = \"OnRails\";\n  PhysicsMode2[PhysicsMode2[\"Packed\"] = 1] = \"Packed\";\n  PhysicsMode2[PhysicsMode2[\"Unpacked\"] = 2] = \"Unpacked\";\n  PhysicsMode2[PhysicsMode2[\"Unknown\"] = 3] = \"Unknown\";\n})(PhysicsMode || (PhysicsMode = {}));\nvar TargetKind;\n(function(TargetKind2) {\n  TargetKind2[TargetKind2[\"Vessel\"] = 0] = \"Vessel\";\n  TargetKind2[TargetKind2[\"Body\"] = 1] = \"Body\";\n  TargetKind2[TargetKind2[\"Other\"] = 2] = \"Other\";\n  TargetKind2[TargetKind2[\"Position\"] = 3] = \"Position\";\n  TargetKind2[TargetKind2[\"Part\"] = 4] = \"Part\";\n})(TargetKind || (TargetKind = {}));\nvar WarpMode;\n(function(WarpMode2) {\n  WarpMode2[WarpMode2[\"High\"] = 0] = \"High\";\n  WarpMode2[WarpMode2[\"Low\"] = 1] = \"Low\";\n  WarpMode2[WarpMode2[\"Unknown\"] = 2] = \"Unknown\";\n})(WarpMode || (WarpMode = {}));\nvar PropagationCertification;\n(function(PropagationCertification2) {\n  PropagationCertification2[PropagationCertification2[\"Unspecified\"] = 0] = \"Unspecified\";\n  PropagationCertification2[PropagationCertification2[\"Unbounded\"] = 1] = \"Unbounded\";\n  PropagationCertification2[PropagationCertification2[\"CertifiedOnly\"] = 2] = \"CertifiedOnly\";\n})(PropagationCertification || (PropagationCertification = {}));\nvar PathSpacing;\n(function(PathSpacing2) {\n  PathSpacing2[PathSpacing2[\"Unspecified\"] = 0] = \"Unspecified\";\n  PathSpacing2[PathSpacing2[\"EvenTime\"] = 1] = \"EvenTime\";\n  PathSpacing2[PathSpacing2[\"EvenAnomaly\"] = 2] = \"EvenAnomaly\";\n})(PathSpacing || (PathSpacing = {}));\nvar ControlFrameKind;\n(function(ControlFrameKind2) {\n  ControlFrameKind2[ControlFrameKind2[\"Unspecified\"] = 0] = \"Unspecified\";\n  ControlFrameKind2[ControlFrameKind2[\"BodyCentredInertial\"] = 1] = \"BodyCentredInertial\";\n  ControlFrameKind2[ControlFrameKind2[\"BodyCentredBodyDirection\"] = 2] = \"BodyCentredBodyDirection\";\n  ControlFrameKind2[ControlFrameKind2[\"BarycentricRotating\"] = 3] = \"BarycentricRotating\";\n  ControlFrameKind2[ControlFrameKind2[\"RotatingPulsating\"] = 4] = \"RotatingPulsating\";\n  ControlFrameKind2[ControlFrameKind2[\"BodySurface\"] = 5] = \"BodySurface\";\n})(ControlFrameKind || (ControlFrameKind = {}));\n\n// node_modules/@ksp-gonogo/sitrep-sdk/dist/spine/vector.js\nfunction vecAdd(a, b) {\n  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];\n}\nfunction vecSub(a, b) {\n  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];\n}\nfunction vecScale(a, k) {\n  return [a[0] * k, a[1] * k, a[2] * k];\n}\nfunction vecDot(a, b) {\n  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];\n}\nfunction vecCross(a, b) {\n  return [\n    a[1] * b[2] - a[2] * b[1],\n    a[2] * b[0] - a[0] * b[2],\n    a[0] * b[1] - a[1] * b[0]\n  ];\n}\nfunction vecNorm(a) {\n  return Math.sqrt(vecDot(a, a));\n}\n\n// src/pilot/vector.ts\nvar DEG = Math.PI / 180;\nvar add = vecAdd;\nvar sub = vecSub;\nvar scale = vecScale;\nvar dot = vecDot;\nvar cross = vecCross;\nvar length = vecNorm;\nvar normalize = (a) => {\n  const l = length(a);\n  return l === 0 ? [0, 0, 0] : scale(a, 1 / l);\n};\nvar angleBetween = (a, b) => {\n  const la = length(a);\n  const lb = length(b);\n  if (la === 0 || lb === 0) return 0;\n  return Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (la * lb))));\n};\nfunction horizonAt(position) {\n  const up = normalize(position);\n  const reach = Math.hypot(up[0], up[1]) || 1;\n  const east = [-up[1] / reach, up[0] / reach, 0];\n  return { up, east, north: cross(up, east) };\n}\nfunction directionOf(position, heading, pitch) {\n  const { up, east, north } = horizonAt(position);\n  const across = add(\n    scale(east, Math.sin(heading * DEG)),\n    scale(north, Math.cos(heading * DEG))\n  );\n  return add(\n    scale(across, Math.cos(pitch * DEG)),\n    scale(up, Math.sin(pitch * DEG))\n  );\n}\nfunction headingAndPitch(position, direction) {\n  const { up, east, north } = horizonAt(position);\n  const heading = (Math.atan2(dot(direction, east), dot(direction, north)) / DEG % 360 + 360) % 360;\n  const pitch = 90 - angleBetween(direction, up) / DEG;\n  return { heading, pitch };\n}\nfunction rotateTowards(from, to, limit) {\n  const f = normalize(from);\n  const t = normalize(to);\n  const angle = angleBetween(f, t);\n  if (angle <= limit) return t;\n  let across = sub(t, scale(f, dot(t, f)));\n  if (length(across) < 1e-12) {\n    across = Math.abs(f[0]) < 0.9 ? cross(f, [1, 0, 0]) : cross(f, [0, 1, 0]);\n  }\n  const p = normalize(across);\n  return add(scale(f, Math.cos(limit)), scale(p, Math.sin(limit)));\n}\n\n// src/pilot/launchHeading.ts\nvar NORTH_POLE = [0, 0, 1];\nvar latitudeOf = (r) => Math.asin(Math.max(-1, Math.min(1, r[2] / length(r))));\nvar longitudeOf = (r) => Math.atan2(r[1], r[0]);\nfunction toEnu(r, v) {\n  const lat = latitudeOf(r);\n  const lon = longitudeOf(r);\n  const sinLat = Math.sin(lat);\n  const cosLat = Math.cos(lat);\n  const sinLon = Math.sin(lon);\n  const cosLon = Math.cos(lon);\n  return [\n    -sinLon * v[0] + cosLon * v[1],\n    -sinLat * cosLon * v[0] - sinLat * sinLon * v[1] + cosLat * v[2],\n    cosLat * cosLon * v[0] + cosLat * sinLon * v[1] + sinLat * v[2]\n  ];\n}\nfunction fromEnu(r, e) {\n  const lat = latitudeOf(r);\n  const lon = longitudeOf(r);\n  const sinLat = Math.sin(lat);\n  const cosLat = Math.cos(lat);\n  const sinLon = Math.sin(lon);\n  const cosLon = Math.cos(lon);\n  return [\n    -sinLon * e[0] - sinLat * cosLon * e[1] + cosLat * cosLon * e[2],\n    cosLon * e[0] - sinLat * sinLon * e[1] + cosLat * sinLon * e[2],\n    cosLat * e[1] + sinLat * e[2]\n  ];\n}\nfunction angleForInclination(inc, lat) {\n  const ratio = Math.cos(inc) / Math.cos(lat);\n  if (Math.abs(ratio) > 1) {\n    const wrapped = Math.atan2(Math.sin(inc), Math.cos(inc));\n    return Math.abs(wrapped) < Math.PI / 2 ? 0 : Math.PI;\n  }\n  const angle = Math.acos(ratio);\n  return inc < 0 ? -angle : angle;\n}\nfunction velocityForInclination(r, v, inc) {\n  const enu = toEnu(r, v);\n  const speed = Math.hypot(enu[0], enu[1]);\n  const a = angleForInclination(inc, latitudeOf(r));\n  return fromEnu(r, [Math.cos(a) * speed, Math.sin(a) * speed, enu[2]]);\n}\nfunction apoapsisRadius(mu, r, v) {\n  const sma = 1 / (2 / length(r) - dot(v, v) / mu);\n  const ecc = length(sub(scale(cross(v, cross(r, v)), 1 / mu), normalize(r)));\n  return sma * (1 + ecc);\n}\nfunction deltaVToChangeApoapsisPrograde(mu, r, v, target) {\n  if (length(r) >= target && target >= 0) return [0, 0, 0];\n  const direction = normalize(v);\n  if (length(direction) === 0) return [0, 0, 0];\n  let low = 0;\n  let high = Math.sqrt(2 * mu / length(r)) - 1;\n  const at = (speed) => apoapsisRadius(mu, r, scale(direction, speed)) - target;\n  if (at(high) < 0) return sub(scale(direction, high), v);\n  for (let i = 0; i < 80; i++) {\n    const mid = (low + high) / 2;\n    if (at(mid) < 0) low = mid;\n    else high = mid;\n  }\n  return sub(scale(direction, (low + high) / 2), v);\n}\nfunction headingForLaunchInclination(mu, r, v, inclination, rotationRate, apoapsisRadiusTarget) {\n  const inc = inclination * DEG;\n  const toApoapsis = deltaVToChangeApoapsisPrograde(\n    mu,\n    r,\n    v,\n    apoapsisRadiusTarget\n  );\n  const raised = add(v, toApoapsis);\n  const plane = sub(velocityForInclination(r, raised, inc), raised);\n  const otherPlane = sub(velocityForInclination(r, raised, -inc), raised);\n  const a = add(toApoapsis, plane);\n  const b = add(toApoapsis, otherPlane);\n  let result = length(a) < length(b) ? a : b;\n  const up = normalize(r);\n  const overGround = sub(v, cross(scale(NORTH_POLE, rotationRate), r));\n  const horizontal = sub(overGround, scale(up, dot(overGround, up)));\n  if (length(horizontal) / length(plane) < 0.05 && Math.abs(length(a) - length(b)) / length(a) < 0.05)\n    result = a;\n  const enu = toEnu(r, result);\n  const heading = Math.atan2(enu[0], enu[1]);\n  return (heading % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) / DEG;\n}\nfunction deltaVToChangeInclination(r, v, inclination) {\n  return sub(velocityForInclination(r, v, inclination * DEG), v);\n}\nfunction circularVelocityInPlane(mu, r, h) {\n  return scale(normalize(cross(h, r)), Math.sqrt(mu / length(r)));\n}\nfunction deltaVToCircularize(mu, r, v) {\n  return sub(circularVelocityInPlane(mu, r, cross(r, v)), v);\n}\nfunction stateAtApoapsis(mu, r, v) {\n  const h = cross(r, v);\n  const ecc = sub(scale(cross(v, h), 1 / mu), normalize(r));\n  const e = length(ecc);\n  if (e >= 1) return void 0;\n  if (e < 1e-9) return { position: r, velocity: v };\n  const sma = 1 / (2 / length(r) - dot(v, v) / mu);\n  const ra = sma * (1 + e);\n  const position = scale(normalize(ecc), -ra);\n  return {\n    position,\n    velocity: scale(normalize(cross(h, position)), length(h) / ra)\n  };\n}\n\n// src/pilot/ascentRun.ts\nvar ASCENT_STEP = \"mechjeb.ascent\";\nvar STAGING_COOLDOWN = 0.5625;\nvar ALIGNED = 1;\nvar FINE_BURN = 10;\nvar AscentRun = class {\n  constructor(stepId, targetAltitude, targetInclination, profile, _hand) {\n    this.stepId = stepId;\n    this.targetAltitude = targetAltitude;\n    this.targetInclination = targetInclination;\n    this.profile = profile;\n    this.covers.add(stepId);\n  }\n  stepId;\n  targetAltitude;\n  targetInclination;\n  profile;\n  reached = /* @__PURE__ */ new Map();\n  covers = /* @__PURE__ */ new Set();\n  events = [];\n  finished = false;\n  error;\n  mode = \"vertical\";\n  launched = false;\n  padAltitude;\n  lastStaged = Number.NEGATIVE_INFINITY;\n  stagingSince;\n  /* The altitude the vertical climb ended at, from which the pitch curve starts. */\n  actualTurnStart = 0;\n  desiredPitch = 0;\n  desiredHeading = 0;\n  node;\n  /* What ThrottleToRaiseApoapsis remembers between two calls. */\n  raise = {\n    throttle: 0,\n    apoapsis: 0,\n    at: Number.NEGATIVE_INFINITY,\n    rates: [0, 0, 0],\n    next: 0\n  };\n  note(t, kind, text) {\n    this.events.push({ t, kind, text });\n  }\n  step(s) {\n    if (this.finished || this.error) return { throttle: 0 };\n    this.padAltitude ??= s.altitude;\n    let stage = 0;\n    if (!this.launched) {\n      this.launched = true;\n      this.lastStaged = s.t;\n      stage = 1;\n      this.note(s.t, \"stage\", \"Launch\");\n      this.note(s.t, \"note\", \"MechJeb ascent engaged\");\n    } else {\n      stage = this.autostage(s);\n    }\n    const command = this.drive(s);\n    return stage > 0 ? { ...command, stage } : command;\n  }\n  drive(s) {\n    switch (this.mode) {\n      case \"vertical\":\n        return this.driveVertical(s);\n      case \"turn\":\n        return this.driveTurn(s);\n      case \"coast\":\n        return this.driveCoast(s);\n      case \"exit\":\n        return this.driveExit(s);\n      case \"circularise\":\n        return this.driveCircularise(s);\n    }\n  }\n  /* The settings the autopilot flies by, with the automatic path's figures worked out from the body. */\n  get autoPath() {\n    return this.profile.autoPath;\n  }\n  verticalEnd(s) {\n    return this.autoPath ? this.autoTurnStartAltitude(s) : this.profile.turnStartAltitude;\n  }\n  speedEnd(s) {\n    return this.autoPath ? this.autoTurnStartVelocity(s) : this.profile.turnStartVelocity;\n  }\n  autoTurnStartAltitude(s) {\n    if (s.atmosphereDepth <= 0) return (this.padAltitude ?? 0) + 25;\n    return s.atmosphereDepth * this.profile.autoTurnPercent;\n  }\n  autoTurnStartVelocity(s) {\n    if (s.atmosphereDepth <= 0) return Number.POSITIVE_INFINITY;\n    const f = this.profile.autoTurnSpeedFactor;\n    return f * f * f / 64;\n  }\n  autoTurnEndAltitude(s) {\n    if (s.atmosphereDepth <= 0)\n      return Math.min(3e4, this.targetAltitude * 0.85);\n    return Math.min(s.atmosphereDepth * 0.85, this.targetAltitude);\n  }\n  /** True while the craft climbs straight up: under the turn's start in height and in speed. */\n  isVertical(s) {\n    this.actualTurnStart = Math.min(\n      this.actualTurnStart,\n      this.autoTurnStartAltitude(s)\n    );\n    const radar = s.altitude - (this.padAltitude ?? 0);\n    if (radar < this.verticalEnd(s) && s.surfaceSpeed < this.speedEnd(s)) {\n      this.actualTurnStart = Math.max(this.actualTurnStart, radar);\n      return true;\n    }\n    return false;\n  }\n  /** The pitch above the horizon, in degrees, the gravity turn aims for at this height and speed. */\n  flightPathAngle(s) {\n    const end = this.autoPath ? this.autoTurnEndAltitude(s) : this.profile.turnEndAltitude;\n    if (this.isVertical(s)) return 90;\n    if (s.altitude > end) return this.profile.turnEndAngle;\n    const along = (s.altitude - this.actualTurnStart) / (end - this.actualTurnStart);\n    const pitch = 90 - along ** this.profile.turnShapeExponent * (90 - this.profile.turnEndAngle);\n    return Math.max(0.01, Math.min(89.99, pitch));\n  }\n  headingFor(s) {\n    const rate = s.rotationPeriod === void 0 ? 0 : 2 * Math.PI / s.rotationPeriod;\n    return headingForLaunchInclination(\n      s.bodyMu,\n      s.position,\n      s.velocity,\n      this.targetInclination,\n      rate,\n      s.bodyRadius + this.targetAltitude\n    );\n  }\n  /** MechJeb's own throttle for raising the apoapsis to `finalApR`, which learns how fast the apoapsis rises per unit of throttle. */\n  throttleToRaiseApoapsis(s, currentApR, finalApR) {\n    const apR = s.apoapsis + s.bodyRadius;\n    const memory = this.raise;\n    let throttle;\n    if (currentApR > finalApR + 5) {\n      throttle = 0;\n    } else if (memory.at > s.t - 1) {\n      const rate = Math.max(\n        1,\n        (apR - memory.apoapsis) / ((s.t - memory.at) * memory.throttle)\n      );\n      memory.rates[memory.next] = rate;\n      memory.next = (memory.next + 1) % memory.rates.length;\n      const average = memory.rates.reduce((a, b) => a + b, 0) / memory.rates.length;\n      throttle = Math.max(0.05, Math.min(1, (finalApR - currentApR) / average));\n    } else {\n      throttle = 1;\n    }\n    memory.throttle = throttle;\n    memory.apoapsis = apR;\n    memory.at = s.t;\n    return throttle;\n  }\n  /** The thrust direction after the angle-of-attack limiter MechJeb applies to every steered attitude. */\n  limited(s, wanted) {\n    const surface = s.surfaceVelocity;\n    const p = this.profile;\n    const q = s.dynamicPressure * 1e3;\n    if (p.limitQaEnabled) {\n      const cap = Math.max(0, Math.min(1e4, p.limitQa));\n      const angle = angleBetween(surface, wanted);\n      return q * angle > cap ? rotateTowards(surface, wanted, cap / q) : wanted;\n    }\n    if (p.limitAoA) {\n      const fade = q < p.aoaLimitFadeoutPressure ? p.aoaLimitFadeoutPressure / q : 1;\n      const cap = Math.min(fade * p.maxAoA, 180);\n      if (s.altitude < s.atmosphereDepth && angleBetween(surface, wanted) > cap * DEG)\n        return rotateTowards(surface, wanted, cap * DEG);\n    }\n    return wanted;\n  }\n  attitudeTo(s, pitch, heading) {\n    return this.attitudeAlong(s, directionOf(s.position, heading, pitch));\n  }\n  attitudeAlong(s, direction) {\n    const wanted = this.limited(s, normalize(direction));\n    const { heading, pitch } = headingAndPitch(s.position, wanted);\n    return { kind: \"heading\", heading, pitch };\n  }\n  driveVertical(s) {\n    if (!this.isVertical(s)) this.enter(\"turn\", s);\n    if (s.apoapsis > this.targetAltitude) this.enter(\"coast\", s);\n    return {\n      throttle: 1,\n      attitude: {\n        kind: \"heading\",\n        heading: this.headingFor(s),\n        pitch: 90\n      }\n    };\n  }\n  driveTurn(s) {\n    if (s.apoapsis > this.targetAltitude) {\n      this.enter(\"coast\", s);\n      return { throttle: 0 };\n    }\n    if (this.isVertical(s)) {\n      this.enter(\"vertical\", s);\n      return { throttle: 0 };\n    }\n    const throttle = this.throttleToRaiseApoapsis(\n      s,\n      s.apoapsis + s.bodyRadius,\n      this.targetAltitude + s.bodyRadius\n    );\n    if (throttle < 1)\n      return { throttle, attitude: this.attitudeTo(s, this.desiredPitch / DEG, this.desiredHeading) };\n    this.desiredPitch = this.flightPathAngle(s) * DEG;\n    if (this.profile.correctiveSteering) {\n      const { up } = horizonAt(s.position);\n      const speed = length(s.surfaceVelocity);\n      const vertical = dot(s.surfaceVelocity, up);\n      const horizontal = Math.sqrt(Math.max(0, speed * speed - vertical * vertical));\n      const error = this.desiredPitch - Math.atan2(vertical, horizontal);\n      const accel = s.availableThrust * throttle / Math.max(s.mass, 1e-9);\n      const x = Math.max(\n        0.1,\n        Math.min(1, speed * 0.02 / Math.max(accel, 1e-9))\n      );\n      const correction = Math.max(\n        -Math.PI / 6,\n        Math.min(\n          Math.PI / 6,\n          Math.asin(\n            Math.max(\n              -1,\n              Math.min(1, this.profile.correctiveSteeringGain * x * error)\n            )\n          )\n        )\n      );\n      this.desiredPitch = Math.max(\n        -Math.PI / 2,\n        Math.min(Math.PI / 2, this.desiredPitch + correction)\n      );\n    }\n    this.desiredHeading = this.headingFor(s);\n    return {\n      throttle,\n      attitude: this.attitudeTo(s, this.desiredPitch / DEG, this.desiredHeading)\n    };\n  }\n  driveCoast(s) {\n    if (s.altitude > s.atmosphereDepth) {\n      this.enter(\"exit\", s);\n      return { throttle: 0 };\n    }\n    const throttle = s.apoapsis < this.targetAltitude ? this.throttleToRaiseApoapsis(\n      s,\n      s.apoapsis + s.bodyRadius,\n      this.targetAltitude + s.bodyRadius\n    ) : 0;\n    return { throttle, attitude: this.attitudeAlong(s, s.velocity) };\n  }\n  driveExit(s) {\n    if (this.profile.skipCircularization) {\n      this.done(s, \"MechJeb ascent finished, circularisation skipped\");\n      return { throttle: 0 };\n    }\n    this.enter(\"circularise\", s);\n    return this.driveCircularise(s);\n  }\n  enter(mode, s) {\n    this.mode = mode;\n    const text = {\n      vertical: void 0,\n      turn: \"Gravity turn\",\n      coast: \"Coast to the edge of the air\",\n      exit: void 0,\n      circularise: \"Circularising\"\n    };\n    const say = text[mode];\n    if (say) this.note(s.t, mode === \"circularise\" ? \"throttle\" : \"steer\", say);\n  }\n  done(s, text) {\n    this.finished = true;\n    this.reached.set(this.stepId, s.t);\n    this.note(s.t, \"throttle\", text);\n  }\n  /** The node MechJeb places at the apoapsis: the plane change to the target inclination and the circularisation of the orbit that leaves. */\n  place(s) {\n    if (s.timeToApoapsis === void 0) {\n      this.error = \"MechJeb ascent: the orbit has no apoapsis to circularise at\";\n      return void 0;\n    }\n    const apo = stateAtApoapsis(s.bodyMu, s.position, s.velocity);\n    if (!apo) {\n      this.error = \"MechJeb ascent: the orbit has no apoapsis to circularise at\";\n      return void 0;\n    }\n    const plane = deltaVToChangeInclination(\n      apo.position,\n      apo.velocity,\n      this.targetInclination\n    );\n    const turned = add(apo.velocity, plane);\n    const circular = deltaVToCircularize(s.bodyMu, apo.position, turned);\n    return {\n      at: s.t + s.timeToApoapsis,\n      dv: add(plane, circular),\n      plane: cross(apo.position, turned),\n      burning: false\n    };\n  }\n  driveCircularise(s) {\n    this.node ??= this.place(s);\n    const node = this.node;\n    if (!node) return { throttle: 0 };\n    const accel = s.availableThrust / Math.max(s.mass, 1e-9);\n    const left = sub(\n      circularVelocityInPlane(s.bodyMu, s.position, node.plane),\n      s.velocity\n    );\n    if (!node.burning) {\n      const direction = normalize(node.dv);\n      const attitude = { kind: \"direction\", direction };\n      const half = accel > 0 ? length(node.dv) / accel / 2 : 0;\n      const nose = directionOf(s.position, s.heading, s.pitch);\n      const aligned = angleBetween(nose, direction) < ALIGNED * DEG;\n      const ignition = node.at - half;\n      if (s.t < ignition)\n        return { throttle: 0, attitude, holdFor: ignition - s.t };\n      if (!aligned) return { throttle: 0, attitude };\n      node.burning = true;\n      this.note(s.t, \"throttle\", \"Circularisation burn\");\n    }\n    const dvLeft = length(left);\n    if (dvLeft >= accel || !node.held) node.held = normalize(left);\n    if (dot(node.held, left) <= 0) {\n      this.done(s, \"Orbit circularised\");\n      return { throttle: 0 };\n    }\n    const constant = dvLeft > FINE_BURN ? 0.5 : 2;\n    const throttle = accel > 0 ? Math.max(0.01, Math.min(1, dvLeft / constant / accel)) : 1;\n    return {\n      throttle,\n      attitude: { kind: \"direction\", direction: node.held }\n    };\n  }\n  /** Stages on once the lit engines have run dry, as MechJeb's autostager does. */\n  autostage(s) {\n    const p = this.profile;\n    if (!p.autostage) return 0;\n    const spent = s.availableThrust <= 0;\n    if (!spent || !s.enginesAhead || s.stage <= Math.max(0, p.autostageLimit) || s.t - this.lastStaged < Math.max(p.autostagePostDelay, STAGING_COOLDOWN)) {\n      this.stagingSince = void 0;\n      return 0;\n    }\n    this.stagingSince ??= s.t;\n    if (s.t - this.stagingSince < p.autostagePreDelay) return 0;\n    this.stagingSince = void 0;\n    this.lastStaged = s.t;\n    this.note(s.t, \"stage\", \"Stage\");\n    return 1;\n  }\n};\nfunction ascentStepOf(plan) {\n  const first = plan[0];\n  return first?.kind === ASCENT_STEP ? first : void 0;\n}\n\n// src/pilot/entry.ts\nvar DEFAULT_ALTITUDE = 1e5;\nvar IDLE = {\n  reached: /* @__PURE__ */ new Map(),\n  covers: /* @__PURE__ */ new Set(),\n  events: [],\n  finished: true,\n  error: void 0,\n  step: () => ({ throttle: 0 })\n};\nfunction refused(stepId, reason) {\n  return {\n    reached: /* @__PURE__ */ new Map(),\n    covers: /* @__PURE__ */ new Set([stepId]),\n    events: [],\n    finished: false,\n    error: reason,\n    step: () => ({ throttle: 0 })\n  };\n}\nvar IN_METRES = {\n  m: 1,\n  km: 1e3,\n  Mm: 1e6\n};\nvar IN_DEGREES = {\n  \"\\xB0\": 1,\n  rad: 180 / Math.PI\n};\nvar figure = (step, key2, factors, fallback) => {\n  const v = step.inputs[key2];\n  if (typeof v !== \"object\") return fallback;\n  const factor = factors[v.unit];\n  return factor === void 0 ? fallback : v.magnitude * factor;\n};\nvar mechjebAscentPilot = {\n  id: \"mechjeb.ascent\",\n  begin(plan, hand, flying, settings) {\n    const step = flying ? void 0 : ascentStepOf(plan);\n    if (!step) return IDLE;\n    const given = settings;\n    if (!given) return refused(step.id, \"MechJeb's settings for this craft were not read\");\n    if (given.kind === \"unmodelled\") return refused(step.id, given.reason);\n    return new AscentRun(\n      step.id,\n      figure(step, \"altitude\", IN_METRES, DEFAULT_ALTITUDE),\n      figure(step, \"inclination\", IN_DEGREES, 0),\n      given.profile,\n      hand\n    );\n  }\n};\nexport {\n  mechjebAscentPilot\n};\n"});
// src/MechJeb/index.tsx
import {
  registerComponent,
  useActionInput,
  useCommand,
  useStream,
  useTelemetry,
  value
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge,
  Button,
  Countdown,
  Field,
  FieldLabel,
  Input,
  LockScope,
  Panel,
  Section,
  Text,
  Unit,
  writeQuantity
} from "@ksp-gonogo/ui-kit";
import { useId, useRef, useState } from "react";

// src/uplink.ts
import { defineUplinkClient } from "@ksp-gonogo/sitrep-sdk";

// src/__generated__/units.ts
var GENERATED_TYPE_UNITS = {
  "MechJebAscentArgs": {
    targetAltitudeKm: "km"
  },
  "MechJebEditorAscent": {
    aoaLimitFadeoutPressure: "kPa",
    autoPath: "flag",
    autoTurnPercent: "ratio",
    autoTurnSpeedFactor: "ratio",
    autostage: "flag",
    autostageLimit: "count",
    autostagePostDelay: "s",
    autostagePreDelay: "s",
    correctiveSteering: "flag",
    correctiveSteeringGain: "ratio",
    craftName: "text",
    guidance: "enum",
    limitAoA: "flag",
    limitQa: "1",
    limitQaEnabled: "flag",
    maxAoA: "\xB0",
    mechJebVersion: "text",
    skipCircularization: "flag",
    turnEndAltitude: "m",
    turnEndAngle: "\xB0",
    turnShapeExponent: "ratio",
    turnStartAltitude: "m",
    turnStartVelocity: "m/s"
  }
};
var GENERATED_TOPIC_UNITS = {
  "mechjeb.editorAscent": {
    aoaLimitFadeoutPressure: "kPa",
    autoPath: "flag",
    autoTurnPercent: "ratio",
    autoTurnSpeedFactor: "ratio",
    autostage: "flag",
    autostageLimit: "count",
    autostagePostDelay: "s",
    autostagePreDelay: "s",
    correctiveSteering: "flag",
    correctiveSteeringGain: "ratio",
    craftName: "text",
    guidance: "enum",
    limitAoA: "flag",
    limitQa: "1",
    limitQaEnabled: "flag",
    maxAoA: "\xB0",
    mechJebVersion: "text",
    skipCircularization: "flag",
    turnEndAltitude: "m",
    turnEndAngle: "\xB0",
    turnShapeExponent: "ratio",
    turnStartAltitude: "m",
    turnStartVelocity: "m/s"
  }
};
var GENERATED_TYPE_SHAPES = {};
var GENERATED_TOPIC_SHAPES = {};
var GENERATED_TYPE_ENUMS = {
  "MechJebEditorAscent": {
    guidance: null
  }
};
var GENERATED_TOPIC_ENUMS = {
  "mechjeb.editorAscent": {
    guidance: null
  }
};
var GENERATED_TYPE_STATICS = {};
var GENERATED_TOPIC_STATICS = {};
var GENERATED_ENUM_MEMBERS = {};
var GENERATED_CONTRACT_TAGS = {
  topics: {},
  names: {},
  reckonable: []
};

// src/uplink.ts
var UPLINK_VERSION = "1.1.0";
var MECHJEB = defineUplinkClient({
  id: "mechjeb",
  version: UPLINK_VERSION,
  name: "MechJeb",
  description: "Integrates MechJeb controls into the dashboard.",
  tags: GENERATED_CONTRACT_TAGS
});

// src/MechJeb/index.tsx
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
var DEFAULT_ASCENT_ALTITUDE_KM = 100;
var mechjebActions = [
  {
    id: "engage-ascent",
    label: "Engage ascent autopilot",
    accepts: ["button"],
    description: "Commands the ascent autopilot to fly to the set target altitude."
  },
  {
    id: "execute-node",
    label: "Execute next node",
    accepts: ["button"],
    description: "Commands execution of the next maneuver node."
  },
  {
    id: "land-at-target",
    label: "Land at target",
    accepts: ["button"],
    description: "Commands an autopilot landing at the selected target."
  }
];
function unavailableReason(roster) {
  const entry = roster?.uplinks.find((u) => u.id === MECHJEB.id);
  if (entry == null || entry.health.state !== "unavailable") {
    return null;
  }
  return entry.health.detail ?? entry.reason ?? "MechJeb2 is not reachable from the mod.";
}
function OneWayDelay({ seconds }) {
  return seconds < 1 ? /* @__PURE__ */ jsx(Countdown, { value: value("s", seconds), precise: true }) : /* @__PURE__ */ jsx(Unit, { value: value("s", Math.round(seconds)) });
}
function CommandRow({
  label,
  command,
  unavailable,
  onPressReady
}) {
  return /* @__PURE__ */ jsx(
    Button,
    {
      command,
      unavailable,
      onPressReady,
      "aria-label": label,
      children: label
    }
  );
}
function AscentControls({
  config,
  unavailable,
  onPressReady
}) {
  const engage = useCommand("mechjeb.engageAscentAutopilot");
  const [altitudeText, setAltitudeText] = useState(
    String(config?.defaultAscentAltitudeKm ?? DEFAULT_ASCENT_ALTITUDE_KM)
  );
  const altitudeInputId = useId();
  const altitudeNoteId = useId();
  const parsedAltitude = Number(altitudeText);
  const altitudeKm = altitudeText.trim() !== "" && Number.isFinite(parsedAltitude) && parsedAltitude > 0 ? parsedAltitude : void 0;
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsxs(Field, { children: [
      /* @__PURE__ */ jsx(FieldLabel, { htmlFor: altitudeInputId, children: "Target altitude (km)" }),
      /* @__PURE__ */ jsx(
        Input,
        {
          id: altitudeInputId,
          type: "number",
          min: 0,
          step: 5,
          value: altitudeText,
          "aria-invalid": altitudeKm == null ? true : void 0,
          "aria-describedby": altitudeKm == null ? altitudeNoteId : void 0,
          onChange: (e) => setAltitudeText(e.target.value)
        }
      )
    ] }),
    altitudeKm == null ? /* @__PURE__ */ jsx(Text, { id: altitudeNoteId, tone: "warn", size: "xs", children: "No target altitude read from the field, so there is nothing to engage to" }) : null,
    /* @__PURE__ */ jsx(
      CommandRow,
      {
        label: "Engage ascent autopilot",
        command: engage.with(
          { targetAltitudeKm: altitudeKm ?? 0 },
          {
            label: altitudeKm == null ? "Engage ascent" : `Engage ascent to ${writeQuantity(value("km", altitudeKm))}`
          }
        ),
        unavailable: unavailable ?? (altitudeKm == null ? "No target altitude read from the field" : null),
        onPressReady
      }
    )
  ] });
}
function ExecuteNodeRow({ unavailable, onPressReady }) {
  const executeNode = useCommand("mechjeb.executeNextNode");
  return /* @__PURE__ */ jsx(
    CommandRow,
    {
      label: "Execute next node",
      command: executeNode.with({}, { label: "Execute next node" }),
      unavailable,
      onPressReady
    }
  );
}
function LandRow({ unavailable, onPressReady }) {
  const land = useCommand("mechjeb.landAtTarget");
  return /* @__PURE__ */ jsx(
    CommandRow,
    {
      label: "Land at target",
      command: land.with({}, { label: "Land at target" }),
      unavailable,
      onPressReady
    }
  );
}
function LockedAlone({
  label,
  children
}) {
  return /* @__PURE__ */ jsx(
    LockScope,
    {
      fallback: (lock) => /* @__PURE__ */ jsx(
        Button,
        {
          disabled: true,
          disabledReason: lock.hint === void 0 ? lock.reason : `${lock.reason}. ${lock.hint}`,
          children: label
        }
      ),
      children
    }
  );
}
function MechJebComponent({ config }) {
  const delay = useTelemetry("comms.delay");
  const oneWay = delay.state === "observed" ? delay.value.oneWaySeconds : void 0;
  const healthReading = useStream("system.uplinkHealth");
  const unavailable = unavailableReason(
    healthReading.state === "observed" || healthReading.state === "held" ? healthReading.value : void 0
  );
  const presses = useRef({});
  const pressReady = (id) => (press) => {
    presses.current[id] = press;
  };
  const firePress = (id) => presses.current[id]?.();
  useActionInput({
    "engage-ascent": (payload) => {
      if (payload.kind === "button" && payload.value !== true) return void 0;
      firePress("engage");
      return void 0;
    },
    "execute-node": (payload) => {
      if (payload.kind === "button" && payload.value !== true) return void 0;
      firePress("execute");
      return void 0;
    },
    "land-at-target": (payload) => {
      if (payload.kind === "button" && payload.value !== true) return void 0;
      firePress("land");
      return void 0;
    }
  });
  return /* @__PURE__ */ jsx(
    Panel,
    {
      panelTitle: "MechJeb",
      sections: [
        /* The link caption qualifies every command below it rather than sitting
           beside one, so it spans the section grid. */
        /* @__PURE__ */ jsxs(Section, { full: true, children: [
          /* @__PURE__ */ jsx(Text, { level: "faint", size: "xs", children: oneWay != null ? /* @__PURE__ */ jsxs(Fragment, { children: [
            "Remote autopilot (",
            /* @__PURE__ */ jsx(OneWayDelay, { seconds: oneWay.magnitude }),
            " ",
            "one-way delay)"
          ] }) : "Remote autopilot" }),
          unavailable != null ? /* @__PURE__ */ jsxs("span", { role: "status", "aria-live": "polite", children: [
            /* @__PURE__ */ jsx(Badge, { tone: "nogo", size: "sm", children: "MECHJEB NOT REACHABLE" }),
            /* @__PURE__ */ jsx(Text, { tone: "warn", size: "xs", children: unavailable })
          ] }) : null
        ] }, "link"),
        /* @__PURE__ */ jsx(Section, { title: "Ascent", children: /* @__PURE__ */ jsx(
          AscentControls,
          {
            config,
            unavailable,
            onPressReady: pressReady("engage")
          }
        ) }, "ascent"),
        /* @__PURE__ */ jsxs(Section, { title: "Maneuvers", children: [
          /* @__PURE__ */ jsx(LockedAlone, { label: "Execute next node", children: /* @__PURE__ */ jsx(
            ExecuteNodeRow,
            {
              unavailable,
              onPressReady: pressReady("execute")
            }
          ) }),
          /* @__PURE__ */ jsx(LockedAlone, { label: "Land at target", children: /* @__PURE__ */ jsx(
            LandRow,
            {
              unavailable,
              onPressReady: pressReady("land")
            }
          ) })
        ] }, "maneuvers")
      ]
    }
  );
}
registerComponent({
  id: "mechjeb",
  name: "MechJeb",
  description: "Engage MechJeb's ascent autopilot, node execution or landing.",
  tags: ["control"],
  defaultSize: { w: 5, h: 7 },
  minSize: { w: 4, h: 5 },
  component: MechJebComponent,
  // Command-only widget: MechJeb readouts are derivable, so the only READ is
  // comms.delay (for the delay-context subtitle). The mechjeb.* COMMAND topics
  // route through the command layer, not dataRequirements.
  dataRequirements: ["comms.delay"],
  defaultConfig: { defaultAscentAltitudeKm: DEFAULT_ASCENT_ALTITUDE_KM },
  actions: mechjebActions,
  owner: MECHJEB
});

// src/commands.ts
import { registerUplinkCommand } from "@ksp-gonogo/sitrep-sdk";

// src/__generated__/command-map.ts
var GENERATED_COMMAND_RAIL = {
  "mechjeb.engageAscentAutopilot": { replies: true, delayed: true },
  "mechjeb.executeNextNode": { replies: true, delayed: true },
  "mechjeb.landAtTarget": { replies: true, delayed: true }
};
var GENERATED_COMMAND_IDS = [
  "mechjeb.engageAscentAutopilot",
  "mechjeb.executeNextNode",
  "mechjeb.landAtTarget"
];

// src/commands.ts
for (const id of GENERATED_COMMAND_IDS) {
  registerUplinkCommand(id, GENERATED_COMMAND_RAIL[id]);
}

// src/topics.ts
import {
  registerEnumMembers,
  registerTopicUnits,
  registerTypeUnits,
  registerUplinkTopic
} from "@ksp-gonogo/sitrep-sdk";
var MECHJEB_EDITOR_ASCENT_TOPIC = "mechjeb.editorAscent";
registerUplinkTopic(MECHJEB_EDITOR_ASCENT_TOPIC);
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

// src/ascentStep.ts
import { value as value3 } from "@ksp-gonogo/sitrep-sdk";

// node_modules/@ksp-gonogo/sitrep-sdk/dist/unit-system/definitions.js
var STANDARD_GRAVITY = 9.80665;
var UNIT_DEFINITIONS = {
  // ── Length ───────────────────────────────────────────────────────────────
  /** Metres, the base of length. */
  m: { dim: { m: 1 }, ratio: 1, kind: "length", ladder: "length" },
  /** Kilometres. */
  km: { dim: { m: 1 }, ratio: 1e3, kind: "length", ladder: "length" },
  /** Megametres. */
  Mm: { dim: { m: 1 }, ratio: 1e6, kind: "length", ladder: "length" },
  /** Gigametres. */
  Gm: { dim: { m: 1 }, ratio: 1e9, kind: "length", ladder: "length" },
  /** Terametres. */
  Tm: { dim: { m: 1 }, ratio: 1e12, kind: "length", ladder: "length" },
  /** Square metres. */
  "m\xB2": { dim: { m: 2 }, ratio: 1, kind: "area" },
  /** Cubic metres. */
  "m\xB3": { dim: { m: 3 }, ratio: 1, kind: "volume" },
  // ── Time ─────────────────────────────────────────────────────────────────
  // A KSP day is 21600s (Kerbin), not 86400. Four widgets divided by the Earth
  // figure before a guard caught it; `d` exists so nobody has to write either.
  /** Seconds, the base of duration. */
  s: { dim: { s: 1 }, ratio: 1, kind: "time" },
  // An INSTANT, not an interval. Same dimension as `s` on purpose, so a UT
  // plus a duration is still a UT and the algebra keeps working; the `kind`
  // is what separates them, and `kind` never gates arithmetic (see this
  // field's own doc in `UnitDefinition`). It is what lets `<Countdown>` refuse
  // a UT while `<MissionDate>` demands one.
  // `alias` because `s` was registered first: a COMPUTED `{s:1}` renders as a
  // duration, which is right, since the only arithmetic that lands there is
  // one duration plus another, or one instant minus another. `ut` is a thing
  // the contract DECLARES a field to be, never something a calculation
  // produces.
  /** Universal time: an instant on the game clock, in seconds. A duration is `s`. */
  ut: {
    dim: { s: 1 },
    ratio: 1,
    kind: "universalTime",
    alias: true,
    affineVector: "time"
  },
  // A PERFORMANCE figure, not a length of time. Seconds by dimension, because
  // an exhaust velocity divided by standard gravity is seconds, and every
  // engine in the game is quoted this way; but nobody reads a 320 s engine as
  // five minutes and twenty seconds. Same construction as `ut` one entry up and
  // for the same reason: the dimension has to stay `{s:1}` so the algebra keeps
  // working, and the `kind` is what stops the duration ladder claiming it.
  // `alias` because `s` was registered first, and because no calculation
  // produces an Isp: it is a thing the contract DECLARES a field to be.
  /** Specific impulse, quoted in seconds but not a length of time. */
  isp: {
    dim: { s: 1 },
    ratio: 1,
    kind: "specificImpulse",
    alias: true
  },
  /** Minutes, 60 seconds. */
  min: { dim: { s: 1 }, ratio: 60, kind: "time" },
  /** Hours, 3,600 seconds. */
  h: { dim: { s: 1 }, ratio: 3600, kind: "time" },
  /** Game days, 21,600 seconds on Kerbin's calendar. */
  d: { dim: { s: 1 }, ratio: 21600, kind: "time" },
  // The duration ladder's top tier. It renders in every mission clock that
  // runs past a Kerbin year, and having no entry here left it the one tier
  // symbol with no kind: `kindOfUnit("y")` answered `undefined`, so a field
  // declared in years missed the duration branch and rendered as a bare
  // number. Like `min`, `h` and `d` it is a display and arithmetic unit
  // rather than a contract token, and like them its size is the calendar's
  // to decide, not this table's.
  /** Game years, 426 game days. */
  y: { dim: { s: 1 }, ratio: 426 * 21600, kind: "time" },
  // ── Speed ────────────────────────────────────────────────────────────────
  /** Metres per second, the base of speed. */
  "m/s": { dim: { m: 1, s: -1 }, ratio: 1, kind: "speed" },
  /** Kilometres per second. */
  "km/s": { dim: { m: 1, s: -1 }, ratio: 1e3, kind: "speed" },
  /** Kilometres per hour. */
  "km/h": { dim: { m: 1, s: -1 }, ratio: 1 / 3.6, kind: "speed" },
  // ── Angle ────────────────────────────────────────────────────────────────
  /** Radians, the base of plane angle. */
  rad: { dim: { rad: 1 }, ratio: 1, kind: "planeAngle" },
  /** Degrees. */
  "\xB0": { dim: { rad: 1 }, ratio: Math.PI / 180, kind: "planeAngle" },
  /** Revolutions per minute, an angular speed. */
  rpm: {
    dim: { rad: 1, s: -1 },
    ratio: 2 * Math.PI / 60,
    kind: "angularSpeed"
  },
  /*
   * Angle per second at base scale: what a mean motion is, and what
   * `rad.per(s)` produces. No payload carries one. Spelled with the exponent
   * because `rad/s` is the dose rate below. This entry has to exist: with no
   * ratio-1 unit of its own, a computed angular speed is named after its
   * dimension, which spells `rad/s` and so reads back as a dose.
   */
  /** Radians per second, the base of angular speed; what a mean motion is. */
  "rad\xB7s\u207B\xB9": { dim: { rad: 1, s: -1 }, ratio: 1, kind: "angularSpeed" },
  // ── Mass, force, energy, power, pressure ─────────────────────────────────
  /** Kilograms, the base of mass. */
  kg: { dim: { kg: 1 }, ratio: 1, kind: "mass", ladder: "mass" },
  // Propellant consumption. Declared outright rather than left to decompose out
  // of mass-per-time, so it renders under its own kind instead of borrowing
  // whichever kind the algebra happened to reach for.
  /** Kilograms per second, a mass flow such as propellant consumption. */
  "kg/s": { dim: { kg: 1, s: -1 }, ratio: 1, kind: "massFlow" },
  /** Tonnes, 1,000 kilograms. */
  t: { dim: { kg: 1 }, ratio: 1e3, kind: "mass", ladder: "mass" },
  // The astronomical rungs are GRAM-based symbols on a KILOGRAM base: 1 Yg is
  // 1e24 g, which is 1e21 kg. Stating the ratio in kg is not a convenience, it
  // makes a real bug unrepresentable, and it is the bug TrackingStation shipped:
  // gram thresholds applied to a kilogram value labelled Kerbin one whole
  // prefix tier too small.
  /** Kilotonnes. */
  kt: { dim: { kg: 1 }, ratio: 1e6, kind: "mass", ladder: "mass" },
  /** Teragrams, a million tonnes. */
  Tg: { dim: { kg: 1 }, ratio: 1e9, kind: "mass", ladder: "mass" },
  /** Petagrams. */
  Pg: { dim: { kg: 1 }, ratio: 1e12, kind: "mass", ladder: "mass" },
  /** Exagrams. */
  Eg: { dim: { kg: 1 }, ratio: 1e15, kind: "mass", ladder: "mass" },
  /** Zettagrams. */
  Zg: { dim: { kg: 1 }, ratio: 1e18, kind: "mass", ladder: "mass" },
  /** Yottagrams. */
  Yg: { dim: { kg: 1 }, ratio: 1e21, kind: "mass", ladder: "mass" },
  /** Newtons, the base of force. */
  N: { dim: { kg: 1, m: 1, s: -2 }, ratio: 1, kind: "force", ladder: "force" },
  /** Kilonewtons. */
  kN: {
    dim: { kg: 1, m: 1, s: -2 },
    ratio: 1e3,
    kind: "force",
    ladder: "force"
  },
  /** Meganewtons. */
  MN: {
    dim: { kg: 1, m: 1, s: -2 },
    ratio: 1e6,
    kind: "force",
    ladder: "force"
  },
  /** Joules, the base of energy. */
  J: {
    dim: { kg: 1, m: 2, s: -2 },
    ratio: 1,
    kind: "energy",
    coincidentWith: "torque"
  },
  // Same dimension as J, different quantity, so the two are declared
  // COINCIDENTAL and refuse each other additively. `force.times(distance)`
  // still lands here: `times` is deliberately outside the refusal, because a
  // torque times an angle is work. `format="N·m"` is how a torque keeps
  // reading as a torque.
  // `alias` because J was registered first and is what a computed
  // {kg:1,m:2,s:-2} renders as; see the flag's own doc on UnitDefinition.
  /*
   * U+00B7 is an identifier character only from ES2015 on, so how this name is
   * spelled in the emitted declarations decides whether a consumer on a lower
   * target can parse them. Quoting it here does not carry: this table's type is
   * synthesised, so tsc regenerates the name, and the formatter unquotes it
   * again. `scripts/quote-downlevel-declaration-names.mjs` is what settles it.
   */
  /** Newton metres, torque. Shares a dimension with energy but cannot be added to it. */
  "N\xB7m": {
    dim: { kg: 1, m: 2, s: -2 },
    ratio: 1,
    kind: "torque",
    alias: true,
    coincidentWith: "energy"
  },
  /** Watts, the base of power. */
  W: { dim: { kg: 1, m: 2, s: -3 }, ratio: 1, kind: "power", ladder: "power" },
  // A declared alias for the same dimension. It parses, and it never renders:
  // the ratio-1 entry registered first (W) is what a computed power shows as.
  /** Joules per second, a second name for watts that is never shown. */
  "J/s": {
    dim: { kg: 1, m: 2, s: -3 },
    ratio: 1,
    kind: "power",
    alias: true,
    ladder: "power"
  },
  /** Kilowatts. */
  kW: {
    dim: { kg: 1, m: 2, s: -3 },
    ratio: 1e3,
    kind: "power",
    ladder: "power"
  },
  // Descends below the base unit: the upper atmosphere runs to fractions of a pascal.
  /** Millipascals, for the thinnest air. */
  mPa: {
    dim: { kg: 1, m: -1, s: -2 },
    ratio: 1e-3,
    kind: "pressure",
    ladder: "pressure"
  },
  /** Pascals, the base of pressure. */
  Pa: {
    dim: { kg: 1, m: -1, s: -2 },
    ratio: 1,
    kind: "pressure",
    ladder: "pressure"
  },
  /** Kilopascals. */
  kPa: {
    dim: { kg: 1, m: -1, s: -2 },
    ratio: 1e3,
    kind: "pressure",
    ladder: "pressure"
  },
  // Descends below the base unit for the same reason mPa does: air density falls from about a kilogram per cubic metre at sea level to grams and less.
  /** Grams per cubic metre, for thin air. */
  "g/m\xB3": {
    dim: { kg: 1, m: -3 },
    ratio: 1e-3,
    kind: "density",
    ladder: "density"
  },
  /** Kilograms per cubic metre, the base of density. */
  "kg/m\xB3": {
    dim: { kg: 1, m: -3 },
    ratio: 1,
    kind: "density",
    ladder: "density"
  },
  // Multiples of standard gravity, the convention KSP's own geeForce reports.
  /** Multiples of standard gravity, as KSP reports g-force. */
  g: { dim: { m: 1, s: -2 }, ratio: STANDARD_GRAVITY, kind: "acceleration" },
  /** Metres per second squared, the base of acceleration. */
  "m/s\xB2": { dim: { m: 1, s: -2 }, ratio: 1, kind: "acceleration" },
  /** Cubic metres per second squared, the unit of a gravitational parameter. */
  "m\xB3/s\xB2": { dim: { m: 3, s: -2 }, ratio: 1, kind: "gravParameter" },
  /** Watts per square metre, irradiance. */
  "W/m\xB2": { dim: { kg: 1, s: -3 }, ratio: 1, kind: "irradiance" },
  // ── Temperature ──────────────────────────────────────────────────────────
  // Kelvin only. Celsius is a PRESENTATION unit the client asks for by name;
  // leaving the token out means the mistake cannot be spelled.
  /** Kelvin, the only temperature unit; Celsius is a presentation choice. */
  K: { dim: { K: 1 }, ratio: 1, kind: "temperature" },
  // ── Data, level, radiation ───────────────────────────────────────────────
  /**
   * The base of the data dimension, and the only data unit core declares.
   *
   * Rungs and families belong to whoever models them: an antenna mod deals in
   * bits and a life-support mod in bytes, and neither has to know the other
   * exists. What they cannot do is agree on an axis by accident. `Dimension`
   * is an open string map, so a mod writing `{ bits: 1 }` instead of
   * `{ bit: 1 }` would silently get a separate dimension, and a file size
   * would stop being convertible with a link budget with nothing going red.
   * Declaring the base here makes the axis name authoritative and spellable
   * rather than a convention every mod retypes.
   *
   * Rates are not declared anywhere: `bit/s` and friends compose at lookup
   * time from a data unit and `s`, so a family gets its per-second forms for
   * free rather than one atom per rung.
   */
  bit: { dim: { bit: 1 }, ratio: 1, kind: "data", ladder: "data" },
  // The one rate core declares, so the data-rate dimension has a name to
  // render as. Rungs above it belong to whoever models them.
  /** Bits per second, the data rate. */
  "bit/s": {
    dim: { bit: 1, s: -1 },
    ratio: 1,
    kind: "dataRate",
    ladder: "dataRate"
  },
  /**
   * Hertz, a frequency or a symbol rate. Its base is `cycle`, not the `rad` of
   * plane angle and not a bare count: `s⁻¹` alone would decompose against
   * `rad/s` and `count/s`, which are unrelated quantities.
   */
  Hz: {
    dim: { cycle: 1, s: -1 },
    ratio: 1,
    kind: "frequency",
    ladder: "frequency"
  },
  /** Mits, KSP's own unit of science data volume. */
  Mit: { dim: { Mit: 1 }, ratio: 1, kind: "scienceData" },
  /** Decibels, a logarithmic level that is never prefix-scaled. */
  dB: { dim: { dB: 1 }, ratio: 1, kind: "level", log: true },
  // Absorbed dose. Its base is `radDose`, NOT the `rad` of plane angle: they
  // are unrelated quantities that collide on a glyph. Declaring the compound
  // outright is what stops it decomposing into angle-per-second, which is a
  // real dimension (rpm's) and would have compared equal.
  /** Absorbed radiation dose per second, as the mod reports it. Unrelated to the angle unit radian. */
  "rad/s": {
    dim: { radDose: 1, s: -1 },
    ratio: 1,
    kind: "doseRate",
    ladder: "doseRate"
  },
  // The scale a dose rate is READ at. The mod reports rad/s; an operator reads
  // rad/h, and that conversion was a bare `* 3600` at the one widget that
  // needed it. Same dimension, different scale, which is what `ratio` is for.
  /** Absorbed radiation dose per hour, the scale an operator reads. */
  "rad/h": {
    dim: { radDose: 1, s: -1 },
    ratio: 1 / 3600,
    kind: "doseRate",
    ladder: "doseRate"
  },
  // ── Career currencies ────────────────────────────────────────────────────
  // Three separate bases, not one "amount": they are not interchangeable, and a
  // formatter that treats reputation like funds thousands-separates a number
  // that never exceeds a few hundred.
  /** Career funds. */
  funds: { dim: { funds: 1 }, ratio: 1, kind: "funds" },
  /** Career science points. */
  science: { dim: { science: 1 }, ratio: 1, kind: "science" },
  // Per GAME-day, so the ratio is Kerbin's 21600s.
  /** Science points per game day. */
  "science/day": {
    dim: { science: 1, s: -1 },
    ratio: 1 / 21600,
    kind: "scienceRate"
  },
  /** Career reputation. */
  rep: { dim: { rep: 1 }, ratio: 1, kind: "reputation" },
  // Money and standing as RATES, for the career models that make them flow
  // rather than sit: a funding subsidy arriving and a standing cost leaving,
  // both continuously, and a reputation that falls a little every day.
  //
  // Same game-day denominator, and the same caveat, as `science/day` above: the
  // ratio here is Kerbin's day because the calendar is a property of the
  // install rather than of the token, and a solar-system replacement moves it
  // to 86400s. The number an operator READS is per day either way; only a
  // conversion into another unit of this dimension is out, by the ratio of the
  // two calendars.
  // Spelled with the funds SYMBOL, like `rep/day` below it: `f` is what a
  // balance renders as, and a rate that spelled the dimension out made the same
  // quantity read two ways ("289,848f" against "980.0 funds/day").
  /** Funds per game day. */
  "f/day": {
    dim: { funds: 1, s: -1 },
    ratio: 1 / 21600,
    kind: "fundsRate"
  },
  /** Reputation per game day. */
  "rep/day": {
    dim: { rep: 1, s: -1 },
    ratio: 1 / 21600,
    kind: "reputationRate"
  },
  // ── Non-physical, but still quantities ───────────────────────────────────
  // A count is its own base. Adding three crew to a 0.5 ratio is nonsense, and
  // collapsing them into dimensionless is what would have allowed it.
  /** A whole number of things, its own base so it cannot be added to a ratio. */
  count: { dim: { count: 1 }, ratio: 1, kind: "count" },
  /** Units of a resource, as the game counts them. */
  units: { dim: { resource: 1 }, ratio: 1, kind: "resourceUnits" },
  /** Units of a resource per second. */
  "units/s": { dim: { resource: 1, s: -1 }, ratio: 1, kind: "resourceFlow" },
  // Dimensionless, three ways. All add correctly to each other, and each
  // renders differently: a ratio is x100 with a %, a percentage must never be,
  // and a dimensionless number is shown bare. Confusing ratio and percent
  // yields either 0.62% or 6250%, both plausible enough on screen to go
  // unnoticed, which is why they are separate.
  /** A dimensionless number, shown bare. */
  "1": { dim: {}, ratio: 1, kind: "dimensionless" },
  // `alias` because "1" was registered first: `m.per(m)` renders as `1`.
  /** A fraction, drawn multiplied by 100 with a percent sign. */
  ratio: { dim: {}, ratio: 1, kind: "ratio", alias: true },
  /** A percentage already multiplied by 100. */
  "%": { dim: {}, ratio: 0.01, kind: "percent" },
  // ── Real time, a DIFFERENT dimension from game time ──────────────────────
  // A second is a second, but the calendars diverge above an hour: a KSP day
  // is 6h and a real one is 24h. Kind cannot hold that distinction, because
  // kind does not gate arithmetic, so game seconds and real seconds would add.
  // Its own base symbol is what makes that an error.
  //
  // The `irl:` prefix is an internal key, never a rendered glyph: an IRL
  // duration displays as "s" / "min" / "h" / "d" like any other, and what
  // differs is what it will combine with. "In one hour IRL, how much game time
  // passes?" is realDuration.times(warpRate), not an addition, and forbidding
  // the addition is what stops an answer that is only right at 1x warp.
  /** Real-world seconds, a different dimension from game seconds. */
  "irl:s": { dim: { irlS: 1 }, ratio: 1, kind: "irlTime" },
  /** Real-world minutes. */
  "irl:min": { dim: { irlS: 1 }, ratio: 60, kind: "irlTime" },
  /** Real-world hours. */
  "irl:h": { dim: { irlS: 1 }, ratio: 60 * 60, kind: "irlTime" },
  // Written as hours rather than as a literal because the literal is the one
  // this codebase gets wrong: a KSP day is 21,600s and `styleguide-earth-day`
  // exists to catch the 86,400 that a hand reaches for. THIS is the one place
  // the 24-hour day is the right answer, and spelling it out says why.
  /** Real-world days of 24 hours. */
  "irl:d": { dim: { irlS: 1 }, ratio: 24 * 60 * 60, kind: "irlTime" }
};

// node_modules/@ksp-gonogo/sitrep-sdk/dist/unit-system/dimension.js
var DIMENSIONLESS = Object.freeze({});
function key(dimension) {
  return Object.keys(dimension).sort().map((base) => `${base}^${dimension[base]}`).join(" ");
}

// node_modules/@ksp-gonogo/sitrep-sdk/dist/unit-system/registry.js
var registry = /* @__PURE__ */ new Map();
var byDimension = /* @__PURE__ */ new Map();
var listeners = /* @__PURE__ */ new Set();
var accepted = [];
function index(symbol, definition) {
  registry.set(symbol, definition);
  const dimensionKey = key(definition.dim);
  const existing = byDimension.get(dimensionKey) ?? [];
  if (!existing.includes(symbol)) {
    existing.push(symbol);
  }
  byDimension.set(dimensionKey, existing);
}
function resetUnitRegistry() {
  registry.clear();
  accepted.length = 0;
  byDimension.clear();
  for (const [symbol, definition] of Object.entries(UNIT_DEFINITIONS)) {
    index(symbol, definition);
  }
}
resetUnitRegistry();
index("EC/s", {
  dim: { resource: 1, s: -1 },
  ratio: 1,
  kind: "resourceFlow",
  alias: true
});
accept({
  symbol: "EC/s",
  kind: "resourceFlow",
  dimension: { resource: 1, s: -1 },
  ratio: 1,
  word: "electric charge per second"
});
function accept(unit) {
  accepted.push(unit);
  for (const listener of listeners)
    listener(unit);
}

// node_modules/@ksp-gonogo/sitrep-sdk/dist/unit-system/calendar.js
var STOCK_KERBIN_CALENDAR = {
  minute: 60,
  hour: 3600,
  day: 21600,
  year: 426 * 21600
};

// node_modules/@ksp-gonogo/sitrep-sdk/dist/__generated__/contract.js
var GameMode;
(function(GameMode2) {
  GameMode2[GameMode2["Sandbox"] = 0] = "Sandbox";
  GameMode2[GameMode2["Career"] = 1] = "Career";
  GameMode2[GameMode2["Science"] = 2] = "Science";
  GameMode2[GameMode2["Unknown"] = 3] = "Unknown";
})(GameMode || (GameMode = {}));
var UnreachableReason;
(function(UnreachableReason2) {
  UnreachableReason2[UnreachableReason2["NoLongerExists"] = 0] = "NoLongerExists";
  UnreachableReason2[UnreachableReason2["NoLongerCentre"] = 1] = "NoLongerCentre";
})(UnreachableReason || (UnreachableReason = {}));
var UnlockKind;
(function(UnlockKind2) {
  UnlockKind2[UnlockKind2["Tech"] = 0] = "Tech";
  UnlockKind2[UnlockKind2["Facility"] = 1] = "Facility";
})(UnlockKind || (UnlockKind = {}));
var CommsControlSource;
(function(CommsControlSource2) {
  CommsControlSource2[CommsControlSource2["None"] = 0] = "None";
  CommsControlSource2[CommsControlSource2["Partial"] = 1] = "Partial";
  CommsControlSource2[CommsControlSource2["Full"] = 2] = "Full";
  CommsControlSource2[CommsControlSource2["Unknown"] = 3] = "Unknown";
})(CommsControlSource || (CommsControlSource = {}));
var SignalQuantity;
(function(SignalQuantity2) {
  SignalQuantity2[SignalQuantity2["Unknown"] = 0] = "Unknown";
  SignalQuantity2[SignalQuantity2["RangeFraction"] = 1] = "RangeFraction";
  SignalQuantity2[SignalQuantity2["DataRateHeadroom"] = 2] = "DataRateHeadroom";
  SignalQuantity2[SignalQuantity2["NoModel"] = 3] = "NoModel";
})(SignalQuantity || (SignalQuantity = {}));
var CommsControlStateKind;
(function(CommsControlStateKind2) {
  CommsControlStateKind2[CommsControlStateKind2["None"] = 0] = "None";
  CommsControlStateKind2[CommsControlStateKind2["PartialManoeuvre"] = 1] = "PartialManoeuvre";
  CommsControlStateKind2[CommsControlStateKind2["Full"] = 2] = "Full";
  CommsControlStateKind2[CommsControlStateKind2["Unknown"] = 3] = "Unknown";
})(CommsControlStateKind || (CommsControlStateKind = {}));
var CommsHopKind;
(function(CommsHopKind2) {
  CommsHopKind2[CommsHopKind2["Home"] = 0] = "Home";
  CommsHopKind2[CommsHopKind2["Relay"] = 1] = "Relay";
  CommsHopKind2[CommsHopKind2["Vessel"] = 2] = "Vessel";
})(CommsHopKind || (CommsHopKind = {}));
var CommsDelaySource;
(function(CommsDelaySource2) {
  CommsDelaySource2[CommsDelaySource2["None"] = 0] = "None";
  CommsDelaySource2[CommsDelaySource2["SignalDelay"] = 1] = "SignalDelay";
  CommsDelaySource2[CommsDelaySource2["NoCommsModel"] = 2] = "NoCommsModel";
})(CommsDelaySource || (CommsDelaySource = {}));
var JourneyEventKind;
(function(JourneyEventKind2) {
  JourneyEventKind2[JourneyEventKind2["Held"] = 0] = "Held";
  JourneyEventKind2[JourneyEventKind2["Departed"] = 1] = "Departed";
  JourneyEventKind2[JourneyEventKind2["Expired"] = 2] = "Expired";
  JourneyEventKind2[JourneyEventKind2["Cancelled"] = 3] = "Cancelled";
  JourneyEventKind2[JourneyEventKind2["Waiting"] = 4] = "Waiting";
  JourneyEventKind2[JourneyEventKind2["Discarded"] = 5] = "Discarded";
  JourneyEventKind2[JourneyEventKind2["CancelStored"] = 6] = "CancelStored";
  JourneyEventKind2[JourneyEventKind2["CancelLate"] = 7] = "CancelLate";
  JourneyEventKind2[JourneyEventKind2["CancelLateHere"] = 8] = "CancelLateHere";
  JourneyEventKind2[JourneyEventKind2["Ran"] = 9] = "Ran";
  JourneyEventKind2[JourneyEventKind2["LostOnLanding"] = 10] = "LostOnLanding";
})(JourneyEventKind || (JourneyEventKind = {}));
var CrewStanding;
(function(CrewStanding2) {
  CrewStanding2[CrewStanding2["Unknown"] = 0] = "Unknown";
  CrewStanding2[CrewStanding2["Applicant"] = 1] = "Applicant";
  CrewStanding2[CrewStanding2["Available"] = 2] = "Available";
  CrewStanding2[CrewStanding2["Assigned"] = 3] = "Assigned";
  CrewStanding2[CrewStanding2["Resting"] = 4] = "Resting";
  CrewStanding2[CrewStanding2["Dead"] = 5] = "Dead";
  CrewStanding2[CrewStanding2["Missing"] = 6] = "Missing";
})(CrewStanding || (CrewStanding = {}));
var FlightEndReason;
(function(FlightEndReason2) {
  FlightEndReason2[FlightEndReason2["Recovered"] = 0] = "Recovered";
  FlightEndReason2[FlightEndReason2["Crashed"] = 1] = "Crashed";
  FlightEndReason2[FlightEndReason2["Reverted"] = 2] = "Reverted";
  FlightEndReason2[FlightEndReason2["Destroyed"] = 3] = "Destroyed";
  FlightEndReason2[FlightEndReason2["Terminated"] = 4] = "Terminated";
  FlightEndReason2[FlightEndReason2["Docked"] = 5] = "Docked";
})(FlightEndReason || (FlightEndReason = {}));
var GameAlarmKind;
(function(GameAlarmKind2) {
  GameAlarmKind2[GameAlarmKind2["Time"] = 0] = "Time";
  GameAlarmKind2[GameAlarmKind2["TransferWindow"] = 1] = "TransferWindow";
  GameAlarmKind2[GameAlarmKind2["SoiChange"] = 2] = "SoiChange";
  GameAlarmKind2[GameAlarmKind2["Apoapsis"] = 3] = "Apoapsis";
  GameAlarmKind2[GameAlarmKind2["Periapsis"] = 4] = "Periapsis";
  GameAlarmKind2[GameAlarmKind2["Maneuver"] = 5] = "Maneuver";
  GameAlarmKind2[GameAlarmKind2["Other"] = 6] = "Other";
})(GameAlarmKind || (GameAlarmKind = {}));
var GameAlarmWarp;
(function(GameAlarmWarp2) {
  GameAlarmWarp2[GameAlarmWarp2["Nothing"] = 0] = "Nothing";
  GameAlarmWarp2[GameAlarmWarp2["StopWarp"] = 1] = "StopWarp";
  GameAlarmWarp2[GameAlarmWarp2["Pause"] = 2] = "Pause";
})(GameAlarmWarp || (GameAlarmWarp = {}));
var KspRosterStatus;
(function(KspRosterStatus2) {
  KspRosterStatus2[KspRosterStatus2["Available"] = 0] = "Available";
  KspRosterStatus2[KspRosterStatus2["Assigned"] = 1] = "Assigned";
  KspRosterStatus2[KspRosterStatus2["Dead"] = 2] = "Dead";
  KspRosterStatus2[KspRosterStatus2["Missing"] = 3] = "Missing";
})(KspRosterStatus || (KspRosterStatus = {}));
var KspParameterState;
(function(KspParameterState2) {
  KspParameterState2[KspParameterState2["Incomplete"] = 0] = "Incomplete";
  KspParameterState2[KspParameterState2["Complete"] = 1] = "Complete";
  KspParameterState2[KspParameterState2["Failed"] = 2] = "Failed";
})(KspParameterState || (KspParameterState = {}));
var KspContractPrestige;
(function(KspContractPrestige2) {
  KspContractPrestige2[KspContractPrestige2["Trivial"] = 0] = "Trivial";
  KspContractPrestige2[KspContractPrestige2["Significant"] = 1] = "Significant";
  KspContractPrestige2[KspContractPrestige2["Exceptional"] = 2] = "Exceptional";
})(KspContractPrestige || (KspContractPrestige = {}));
var KspPartCategory;
(function(KspPartCategory2) {
  KspPartCategory2[KspPartCategory2["Propulsion"] = 0] = "Propulsion";
  KspPartCategory2[KspPartCategory2["Control"] = 1] = "Control";
  KspPartCategory2[KspPartCategory2["Structural"] = 2] = "Structural";
  KspPartCategory2[KspPartCategory2["Aero"] = 3] = "Aero";
  KspPartCategory2[KspPartCategory2["Utility"] = 4] = "Utility";
  KspPartCategory2[KspPartCategory2["Science"] = 5] = "Science";
  KspPartCategory2[KspPartCategory2["Pods"] = 6] = "Pods";
  KspPartCategory2[KspPartCategory2["FuelTank"] = 7] = "FuelTank";
  KspPartCategory2[KspPartCategory2["Engine"] = 8] = "Engine";
  KspPartCategory2[KspPartCategory2["Communication"] = 9] = "Communication";
  KspPartCategory2[KspPartCategory2["Electrical"] = 10] = "Electrical";
  KspPartCategory2[KspPartCategory2["Ground"] = 11] = "Ground";
  KspPartCategory2[KspPartCategory2["Thermal"] = 12] = "Thermal";
  KspPartCategory2[KspPartCategory2["Payload"] = 13] = "Payload";
  KspPartCategory2[KspPartCategory2["Coupling"] = 14] = "Coupling";
  KspPartCategory2[KspPartCategory2["Cargo"] = 15] = "Cargo";
  KspPartCategory2[KspPartCategory2["Robotics"] = 16] = "Robotics";
  KspPartCategory2[KspPartCategory2["none"] = -1] = "none";
})(KspPartCategory || (KspPartCategory = {}));
var KspActionGroup;
(function(KspActionGroup2) {
  KspActionGroup2[KspActionGroup2["None"] = 0] = "None";
  KspActionGroup2[KspActionGroup2["Stage"] = 1] = "Stage";
  KspActionGroup2[KspActionGroup2["Gear"] = 2] = "Gear";
  KspActionGroup2[KspActionGroup2["Light"] = 4] = "Light";
  KspActionGroup2[KspActionGroup2["RCS"] = 8] = "RCS";
  KspActionGroup2[KspActionGroup2["SAS"] = 16] = "SAS";
  KspActionGroup2[KspActionGroup2["Brakes"] = 32] = "Brakes";
  KspActionGroup2[KspActionGroup2["Abort"] = 64] = "Abort";
  KspActionGroup2[KspActionGroup2["Custom01"] = 128] = "Custom01";
  KspActionGroup2[KspActionGroup2["Custom02"] = 256] = "Custom02";
  KspActionGroup2[KspActionGroup2["Custom03"] = 512] = "Custom03";
  KspActionGroup2[KspActionGroup2["Custom04"] = 1024] = "Custom04";
  KspActionGroup2[KspActionGroup2["Custom05"] = 2048] = "Custom05";
  KspActionGroup2[KspActionGroup2["Custom06"] = 4096] = "Custom06";
  KspActionGroup2[KspActionGroup2["Custom07"] = 8192] = "Custom07";
  KspActionGroup2[KspActionGroup2["Custom08"] = 16384] = "Custom08";
  KspActionGroup2[KspActionGroup2["Custom09"] = 32768] = "Custom09";
  KspActionGroup2[KspActionGroup2["Custom10"] = 65536] = "Custom10";
  KspActionGroup2[KspActionGroup2["REPLACEWITHDEFAULT"] = -1] = "REPLACEWITHDEFAULT";
})(KspActionGroup || (KspActionGroup = {}));
var KspEditorFacility;
(function(KspEditorFacility2) {
  KspEditorFacility2[KspEditorFacility2["None"] = 0] = "None";
  KspEditorFacility2[KspEditorFacility2["VAB"] = 1] = "VAB";
  KspEditorFacility2[KspEditorFacility2["SPH"] = 2] = "SPH";
})(KspEditorFacility || (KspEditorFacility = {}));
var KspSpaceCenterFacility;
(function(KspSpaceCenterFacility2) {
  KspSpaceCenterFacility2[KspSpaceCenterFacility2["Administration"] = 0] = "Administration";
  KspSpaceCenterFacility2[KspSpaceCenterFacility2["AstronautComplex"] = 1] = "AstronautComplex";
  KspSpaceCenterFacility2[KspSpaceCenterFacility2["LaunchPad"] = 2] = "LaunchPad";
  KspSpaceCenterFacility2[KspSpaceCenterFacility2["MissionControl"] = 3] = "MissionControl";
  KspSpaceCenterFacility2[KspSpaceCenterFacility2["ResearchAndDevelopment"] = 4] = "ResearchAndDevelopment";
  KspSpaceCenterFacility2[KspSpaceCenterFacility2["Runway"] = 5] = "Runway";
  KspSpaceCenterFacility2[KspSpaceCenterFacility2["TrackingStation"] = 6] = "TrackingStation";
  KspSpaceCenterFacility2[KspSpaceCenterFacility2["SpaceplaneHangar"] = 7] = "SpaceplaneHangar";
  KspSpaceCenterFacility2[KspSpaceCenterFacility2["VehicleAssemblyBuilding"] = 8] = "VehicleAssemblyBuilding";
})(KspSpaceCenterFacility || (KspSpaceCenterFacility = {}));
var KspResourceFlowMode;
(function(KspResourceFlowMode2) {
  KspResourceFlowMode2[KspResourceFlowMode2["NO_FLOW"] = 0] = "NO_FLOW";
  KspResourceFlowMode2[KspResourceFlowMode2["ALL_VESSEL"] = 1] = "ALL_VESSEL";
  KspResourceFlowMode2[KspResourceFlowMode2["STAGE_PRIORITY_FLOW"] = 2] = "STAGE_PRIORITY_FLOW";
  KspResourceFlowMode2[KspResourceFlowMode2["STACK_PRIORITY_SEARCH"] = 3] = "STACK_PRIORITY_SEARCH";
  KspResourceFlowMode2[KspResourceFlowMode2["ALL_VESSEL_BALANCE"] = 4] = "ALL_VESSEL_BALANCE";
  KspResourceFlowMode2[KspResourceFlowMode2["STAGE_PRIORITY_FLOW_BALANCE"] = 5] = "STAGE_PRIORITY_FLOW_BALANCE";
  KspResourceFlowMode2[KspResourceFlowMode2["STAGE_STACK_FLOW"] = 6] = "STAGE_STACK_FLOW";
  KspResourceFlowMode2[KspResourceFlowMode2["STAGE_STACK_FLOW_BALANCE"] = 7] = "STAGE_STACK_FLOW_BALANCE";
  KspResourceFlowMode2[KspResourceFlowMode2["NULL"] = 8] = "NULL";
})(KspResourceFlowMode || (KspResourceFlowMode = {}));
var KspTankFlowMode;
(function(KspTankFlowMode2) {
  KspTankFlowMode2[KspTankFlowMode2["None"] = 0] = "None";
  KspTankFlowMode2[KspTankFlowMode2["Out"] = 1] = "Out";
  KspTankFlowMode2[KspTankFlowMode2["In"] = 2] = "In";
  KspTankFlowMode2[KspTankFlowMode2["Both"] = 3] = "Both";
})(KspTankFlowMode || (KspTankFlowMode = {}));
var Quality;
(function(Quality2) {
  Quality2[Quality2["OnRails"] = 0] = "OnRails";
  Quality2[Quality2["Loaded"] = 1] = "Loaded";
})(Quality || (Quality = {}));
var Staleness;
(function(Staleness2) {
  Staleness2[Staleness2["Fresh"] = 0] = "Fresh";
  Staleness2[Staleness2["Held"] = 1] = "Held";
  Staleness2[Staleness2["LastBeforeBlackout"] = 2] = "LastBeforeBlackout";
  Staleness2[Staleness2["Recorded"] = 3] = "Recorded";
})(Staleness || (Staleness = {}));
var MissionObjectiveState;
(function(MissionObjectiveState2) {
  MissionObjectiveState2[MissionObjectiveState2["Pending"] = 0] = "Pending";
  MissionObjectiveState2[MissionObjectiveState2["Active"] = 1] = "Active";
  MissionObjectiveState2[MissionObjectiveState2["Reached"] = 2] = "Reached";
  MissionObjectiveState2[MissionObjectiveState2["Failed"] = 3] = "Failed";
})(MissionObjectiveState || (MissionObjectiveState = {}));
var TransferJobState;
(function(TransferJobState2) {
  TransferJobState2[TransferJobState2["Running"] = 0] = "Running";
  TransferJobState2[TransferJobState2["Ended"] = 1] = "Ended";
})(TransferJobState || (TransferJobState = {}));
var TransferEndReason;
(function(TransferEndReason2) {
  TransferEndReason2[TransferEndReason2["AmountMoved"] = 0] = "AmountMoved";
  TransferEndReason2[TransferEndReason2["DestinationsFull"] = 1] = "DestinationsFull";
  TransferEndReason2[TransferEndReason2["SourcesEmpty"] = 2] = "SourcesEmpty";
  TransferEndReason2[TransferEndReason2["Stopped"] = 3] = "Stopped";
  TransferEndReason2[TransferEndReason2["PartsLeft"] = 4] = "PartsLeft";
  TransferEndReason2[TransferEndReason2["VesselLeft"] = 5] = "VesselLeft";
  TransferEndReason2[TransferEndReason2["SceneLeft"] = 6] = "SceneLeft";
})(TransferEndReason || (TransferEndReason = {}));
var ScetAlarmConditionKind;
(function(ScetAlarmConditionKind2) {
  ScetAlarmConditionKind2[ScetAlarmConditionKind2["Time"] = 0] = "Time";
  ScetAlarmConditionKind2[ScetAlarmConditionKind2["Threshold"] = 1] = "Threshold";
  ScetAlarmConditionKind2[ScetAlarmConditionKind2["ContractParameter"] = 2] = "ContractParameter";
  ScetAlarmConditionKind2[ScetAlarmConditionKind2["TopicInstant"] = 3] = "TopicInstant";
})(ScetAlarmConditionKind || (ScetAlarmConditionKind = {}));
var ScetAlarmThresholdOp;
(function(ScetAlarmThresholdOp2) {
  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2["GreaterThan"] = 0] = "GreaterThan";
  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2["GreaterThanOrEqual"] = 1] = "GreaterThanOrEqual";
  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2["LessThan"] = 2] = "LessThan";
  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2["LessThanOrEqual"] = 3] = "LessThanOrEqual";
  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2["Equal"] = 4] = "Equal";
  ScetAlarmThresholdOp2[ScetAlarmThresholdOp2["NotEqual"] = 5] = "NotEqual";
})(ScetAlarmThresholdOp || (ScetAlarmThresholdOp = {}));
var ScetAlarmState;
(function(ScetAlarmState2) {
  ScetAlarmState2[ScetAlarmState2["Armed"] = 0] = "Armed";
  ScetAlarmState2[ScetAlarmState2["Fired"] = 1] = "Fired";
  ScetAlarmState2[ScetAlarmState2["Unreachable"] = 2] = "Unreachable";
  ScetAlarmState2[ScetAlarmState2["Cancelled"] = 3] = "Cancelled";
  ScetAlarmState2[ScetAlarmState2["DeletedInGame"] = 4] = "DeletedInGame";
})(ScetAlarmState || (ScetAlarmState = {}));
var ScetAlarmActionKind;
(function(ScetAlarmActionKind2) {
  ScetAlarmActionKind2[ScetAlarmActionKind2["ActionGroup"] = 0] = "ActionGroup";
  ScetAlarmActionKind2[ScetAlarmActionKind2["Stage"] = 1] = "Stage";
  ScetAlarmActionKind2[ScetAlarmActionKind2["Sas"] = 2] = "Sas";
  ScetAlarmActionKind2[ScetAlarmActionKind2["Rcs"] = 3] = "Rcs";
  ScetAlarmActionKind2[ScetAlarmActionKind2["Lights"] = 4] = "Lights";
  ScetAlarmActionKind2[ScetAlarmActionKind2["Gear"] = 5] = "Gear";
  ScetAlarmActionKind2[ScetAlarmActionKind2["Brakes"] = 6] = "Brakes";
  ScetAlarmActionKind2[ScetAlarmActionKind2["Abort"] = 7] = "Abort";
})(ScetAlarmActionKind || (ScetAlarmActionKind = {}));
var DeployedOffReason;
(function(DeployedOffReason2) {
  DeployedOffReason2[DeployedOffReason2["Completed"] = 0] = "Completed";
  DeployedOffReason2[DeployedOffReason2["InvalidSituation"] = 1] = "InvalidSituation";
  DeployedOffReason2[DeployedOffReason2["Unknown"] = 2] = "Unknown";
})(DeployedOffReason || (DeployedOffReason = {}));
var DeployedPowerState;
(function(DeployedPowerState2) {
  DeployedPowerState2[DeployedPowerState2["Powered"] = 0] = "Powered";
  DeployedPowerState2[DeployedPowerState2["Unpowered"] = 1] = "Unpowered";
  DeployedPowerState2[DeployedPowerState2["ControllerDisabled"] = 2] = "ControllerDisabled";
  DeployedPowerState2[DeployedPowerState2["Disabled"] = 3] = "Disabled";
  DeployedPowerState2[DeployedPowerState2["NotConnected"] = 4] = "NotConnected";
  DeployedPowerState2[DeployedPowerState2["NotDeployed"] = 5] = "NotDeployed";
})(DeployedPowerState || (DeployedPowerState = {}));
var SettingsPersistenceState;
(function(SettingsPersistenceState2) {
  SettingsPersistenceState2[SettingsPersistenceState2["Saved"] = 0] = "Saved";
  SettingsPersistenceState2[SettingsPersistenceState2["MemoryOnly"] = 1] = "MemoryOnly";
  SettingsPersistenceState2[SettingsPersistenceState2["Recovered"] = 2] = "Recovered";
  SettingsPersistenceState2[SettingsPersistenceState2["Defaults"] = 3] = "Defaults";
  SettingsPersistenceState2[SettingsPersistenceState2["Unreadable"] = 4] = "Unreadable";
})(SettingsPersistenceState || (SettingsPersistenceState = {}));
var RosterCommsControlSource;
(function(RosterCommsControlSource2) {
  RosterCommsControlSource2[RosterCommsControlSource2["None"] = 0] = "None";
  RosterCommsControlSource2[RosterCommsControlSource2["Partial"] = 1] = "Partial";
  RosterCommsControlSource2[RosterCommsControlSource2["Full"] = 2] = "Full";
  RosterCommsControlSource2[RosterCommsControlSource2["Unknown"] = 3] = "Unknown";
})(RosterCommsControlSource || (RosterCommsControlSource = {}));
var RosterPlaceSource;
(function(RosterPlaceSource2) {
  RosterPlaceSource2[RosterPlaceSource2["Heard"] = 0] = "Heard";
  RosterPlaceSource2[RosterPlaceSource2["Seen"] = 1] = "Seen";
})(RosterPlaceSource || (RosterPlaceSource = {}));
var CatalogContact;
(function(CatalogContact2) {
  CatalogContact2[CatalogContact2["InContact"] = 0] = "InContact";
  CatalogContact2[CatalogContact2["Silent"] = 1] = "Silent";
  CatalogContact2[CatalogContact2["Overdue"] = 2] = "Overdue";
  CatalogContact2[CatalogContact2["Lost"] = 3] = "Lost";
  CatalogContact2[CatalogContact2["Gone"] = 4] = "Gone";
})(CatalogContact || (CatalogContact = {}));
var CatalogEnd;
(function(CatalogEnd2) {
  CatalogEnd2[CatalogEnd2["Destroyed"] = 0] = "Destroyed";
  CatalogEnd2[CatalogEnd2["Terminated"] = 1] = "Terminated";
})(CatalogEnd || (CatalogEnd = {}));
var CatalogCrew;
(function(CatalogCrew2) {
  CatalogCrew2[CatalogCrew2["Known"] = 0] = "Known";
  CatalogCrew2[CatalogCrew2["Unknown"] = 1] = "Unknown";
  CatalogCrew2[CatalogCrew2["PresumedLost"] = 2] = "PresumedLost";
  CatalogCrew2[CatalogCrew2["Lost"] = 3] = "Lost";
})(CatalogCrew || (CatalogCrew = {}));
var TargetKnowledge;
(function(TargetKnowledge2) {
  TargetKnowledge2[TargetKnowledge2["InRange"] = 0] = "InRange";
  TargetKnowledge2[TargetKnowledge2["DirectLink"] = 1] = "DirectLink";
  TargetKnowledge2[TargetKnowledge2["CommandCentre"] = 2] = "CommandCentre";
})(TargetKnowledge || (TargetKnowledge = {}));
var GateOutcome;
(function(GateOutcome2) {
  GateOutcome2[GateOutcome2["Pass"] = 0] = "Pass";
  GateOutcome2[GateOutcome2["Fail"] = 1] = "Fail";
  GateOutcome2[GateOutcome2["Abstain"] = 2] = "Abstain";
  GateOutcome2[GateOutcome2["Unknown"] = 3] = "Unknown";
  GateOutcome2[GateOutcome2["Advise"] = 4] = "Advise";
})(GateOutcome || (GateOutcome = {}));
var SettingKind;
(function(SettingKind2) {
  SettingKind2[SettingKind2["Text"] = 0] = "Text";
  SettingKind2[SettingKind2["Bool"] = 1] = "Bool";
  SettingKind2[SettingKind2["Number"] = 2] = "Number";
})(SettingKind || (SettingKind = {}));
var ControlState;
(function(ControlState2) {
  ControlState2[ControlState2["None"] = 0] = "None";
  ControlState2[ControlState2["Probe"] = 1] = "Probe";
  ControlState2[ControlState2["Kerbal"] = 2] = "Kerbal";
  ControlState2[ControlState2["Partial"] = 3] = "Partial";
  ControlState2[ControlState2["Full"] = 4] = "Full";
  ControlState2[ControlState2["ProbeNone"] = 5] = "ProbeNone";
  ControlState2[ControlState2["ProbePartial"] = 6] = "ProbePartial";
  ControlState2[ControlState2["ProbeFull"] = 7] = "ProbeFull";
  ControlState2[ControlState2["KerbalNone"] = 8] = "KerbalNone";
  ControlState2[ControlState2["KerbalPartial"] = 9] = "KerbalPartial";
  ControlState2[ControlState2["KerbalFull"] = 10] = "KerbalFull";
  ControlState2[ControlState2["Unknown"] = 11] = "Unknown";
})(ControlState || (ControlState = {}));
var SpeedDisplayMode;
(function(SpeedDisplayMode2) {
  SpeedDisplayMode2[SpeedDisplayMode2["Orbit"] = 0] = "Orbit";
  SpeedDisplayMode2[SpeedDisplayMode2["Surface"] = 1] = "Surface";
  SpeedDisplayMode2[SpeedDisplayMode2["Target"] = 2] = "Target";
})(SpeedDisplayMode || (SpeedDisplayMode = {}));
var SasMode;
(function(SasMode2) {
  SasMode2[SasMode2["StabilityAssist"] = 0] = "StabilityAssist";
  SasMode2[SasMode2["Prograde"] = 1] = "Prograde";
  SasMode2[SasMode2["Retrograde"] = 2] = "Retrograde";
  SasMode2[SasMode2["Normal"] = 3] = "Normal";
  SasMode2[SasMode2["Antinormal"] = 4] = "Antinormal";
  SasMode2[SasMode2["RadialIn"] = 5] = "RadialIn";
  SasMode2[SasMode2["RadialOut"] = 6] = "RadialOut";
  SasMode2[SasMode2["Target"] = 7] = "Target";
  SasMode2[SasMode2["AntiTarget"] = 8] = "AntiTarget";
  SasMode2[SasMode2["Maneuver"] = 9] = "Maneuver";
  SasMode2[SasMode2["Unknown"] = 10] = "Unknown";
})(SasMode || (SasMode = {}));
var DockingPortState;
(function(DockingPortState2) {
  DockingPortState2[DockingPortState2["Ready"] = 0] = "Ready";
  DockingPortState2[DockingPortState2["Acquire"] = 1] = "Acquire";
  DockingPortState2[DockingPortState2["PreAttached"] = 2] = "PreAttached";
  DockingPortState2[DockingPortState2["Docked"] = 3] = "Docked";
  DockingPortState2[DockingPortState2["Disengage"] = 4] = "Disengage";
  DockingPortState2[DockingPortState2["Disabled"] = 5] = "Disabled";
})(DockingPortState || (DockingPortState = {}));
var Situation;
(function(Situation2) {
  Situation2[Situation2["Landed"] = 0] = "Landed";
  Situation2[Situation2["Splashed"] = 1] = "Splashed";
  Situation2[Situation2["PreLaunch"] = 2] = "PreLaunch";
  Situation2[Situation2["Orbiting"] = 3] = "Orbiting";
  Situation2[Situation2["Escaping"] = 4] = "Escaping";
  Situation2[Situation2["Flying"] = 5] = "Flying";
  Situation2[Situation2["SubOrbital"] = 6] = "SubOrbital";
  Situation2[Situation2["Docked"] = 7] = "Docked";
  Situation2[Situation2["Unknown"] = 8] = "Unknown";
})(Situation || (Situation = {}));
var VesselType;
(function(VesselType2) {
  VesselType2[VesselType2["Ship"] = 0] = "Ship";
  VesselType2[VesselType2["Station"] = 1] = "Station";
  VesselType2[VesselType2["Lander"] = 2] = "Lander";
  VesselType2[VesselType2["Probe"] = 3] = "Probe";
  VesselType2[VesselType2["Rover"] = 4] = "Rover";
  VesselType2[VesselType2["Base"] = 5] = "Base";
  VesselType2[VesselType2["Relay"] = 6] = "Relay";
  VesselType2[VesselType2["EVA"] = 7] = "EVA";
  VesselType2[VesselType2["Flag"] = 8] = "Flag";
  VesselType2[VesselType2["Debris"] = 9] = "Debris";
  VesselType2[VesselType2["SpaceObject"] = 10] = "SpaceObject";
  VesselType2[VesselType2["DeployedScienceController"] = 11] = "DeployedScienceController";
  VesselType2[VesselType2["DeployedSciencePart"] = 12] = "DeployedSciencePart";
  VesselType2[VesselType2["DroppedPart"] = 13] = "DroppedPart";
  VesselType2[VesselType2["Unknown"] = 14] = "Unknown";
  VesselType2[VesselType2["Plane"] = 15] = "Plane";
  VesselType2[VesselType2["DeployedGroundPart"] = 16] = "DeployedGroundPart";
})(VesselType || (VesselType = {}));
var TransitionType;
(function(TransitionType2) {
  TransitionType2[TransitionType2["Initial"] = 0] = "Initial";
  TransitionType2[TransitionType2["Final"] = 1] = "Final";
  TransitionType2[TransitionType2["Encounter"] = 2] = "Encounter";
  TransitionType2[TransitionType2["Escape"] = 3] = "Escape";
  TransitionType2[TransitionType2["Maneuver"] = 4] = "Maneuver";
  TransitionType2[TransitionType2["Collision"] = 5] = "Collision";
  TransitionType2[TransitionType2["Unknown"] = 6] = "Unknown";
})(TransitionType || (TransitionType = {}));
var ManeuverFrame;
(function(ManeuverFrame2) {
  ManeuverFrame2[ManeuverFrame2["RadialNormalPrograde"] = 0] = "RadialNormalPrograde";
  ManeuverFrame2[ManeuverFrame2["Unknown"] = 1] = "Unknown";
})(ManeuverFrame || (ManeuverFrame = {}));
var PropagationHorizonKind;
(function(PropagationHorizonKind2) {
  PropagationHorizonKind2[PropagationHorizonKind2["Unspecified"] = 0] = "Unspecified";
  PropagationHorizonKind2[PropagationHorizonKind2["Unbounded"] = 1] = "Unbounded";
  PropagationHorizonKind2[PropagationHorizonKind2["Until"] = 2] = "Until";
})(PropagationHorizonKind || (PropagationHorizonKind = {}));
var TrajectoryKind;
(function(TrajectoryKind2) {
  TrajectoryKind2[TrajectoryKind2["Unspecified"] = 0] = "Unspecified";
  TrajectoryKind2[TrajectoryKind2["Analytic"] = 1] = "Analytic";
  TrajectoryKind2[TrajectoryKind2["Integrated"] = 2] = "Integrated";
})(TrajectoryKind || (TrajectoryKind = {}));
var PhysicsMode;
(function(PhysicsMode2) {
  PhysicsMode2[PhysicsMode2["OnRails"] = 0] = "OnRails";
  PhysicsMode2[PhysicsMode2["Packed"] = 1] = "Packed";
  PhysicsMode2[PhysicsMode2["Unpacked"] = 2] = "Unpacked";
  PhysicsMode2[PhysicsMode2["Unknown"] = 3] = "Unknown";
})(PhysicsMode || (PhysicsMode = {}));
var TargetKind;
(function(TargetKind2) {
  TargetKind2[TargetKind2["Vessel"] = 0] = "Vessel";
  TargetKind2[TargetKind2["Body"] = 1] = "Body";
  TargetKind2[TargetKind2["Other"] = 2] = "Other";
  TargetKind2[TargetKind2["Position"] = 3] = "Position";
  TargetKind2[TargetKind2["Part"] = 4] = "Part";
})(TargetKind || (TargetKind = {}));
var WarpMode;
(function(WarpMode2) {
  WarpMode2[WarpMode2["High"] = 0] = "High";
  WarpMode2[WarpMode2["Low"] = 1] = "Low";
  WarpMode2[WarpMode2["Unknown"] = 2] = "Unknown";
})(WarpMode || (WarpMode = {}));
var PropagationCertification;
(function(PropagationCertification2) {
  PropagationCertification2[PropagationCertification2["Unspecified"] = 0] = "Unspecified";
  PropagationCertification2[PropagationCertification2["Unbounded"] = 1] = "Unbounded";
  PropagationCertification2[PropagationCertification2["CertifiedOnly"] = 2] = "CertifiedOnly";
})(PropagationCertification || (PropagationCertification = {}));
var PathSpacing;
(function(PathSpacing2) {
  PathSpacing2[PathSpacing2["Unspecified"] = 0] = "Unspecified";
  PathSpacing2[PathSpacing2["EvenTime"] = 1] = "EvenTime";
  PathSpacing2[PathSpacing2["EvenAnomaly"] = 2] = "EvenAnomaly";
})(PathSpacing || (PathSpacing = {}));
var ControlFrameKind;
(function(ControlFrameKind2) {
  ControlFrameKind2[ControlFrameKind2["Unspecified"] = 0] = "Unspecified";
  ControlFrameKind2[ControlFrameKind2["BodyCentredInertial"] = 1] = "BodyCentredInertial";
  ControlFrameKind2[ControlFrameKind2["BodyCentredBodyDirection"] = 2] = "BodyCentredBodyDirection";
  ControlFrameKind2[ControlFrameKind2["BarycentricRotating"] = 3] = "BarycentricRotating";
  ControlFrameKind2[ControlFrameKind2["RotatingPulsating"] = 4] = "RotatingPulsating";
  ControlFrameKind2[ControlFrameKind2["BodySurface"] = 5] = "BodySurface";
})(ControlFrameKind || (ControlFrameKind = {}));

// src/pilot/vector.ts
var DEG = Math.PI / 180;

// src/pilot/ascentRun.ts
var ASCENT_STEP = "mechjeb.ascent";

// src/ascentStep.ts
var MECHJEB_ASCENT_KIND = {
  id: ASCENT_STEP,
  name: "MechJeb ascent",
  group: "MechJeb",
  inputs: {
    altitude: { label: "Orbit altitude", default: value3("km", 100) },
    inclination: { label: "Inclination", default: value3("\xB0", 0) }
  },
  covers: ["launch", "reach-orbit"]
};
MECHJEB.registerContribution({
  id: "mechjeb-ascent-step",
  contributes: "flight-plan.steps",
  compute: () => [MECHJEB_ASCENT_KIND]
});

// src/ascentPilot.ts
import { registerPilot } from "@ksp-gonogo/sitrep-sdk";

// src/pilot/profile.ts
var MODELLED = /^2\.15\./;
function settingsFrom(profile) {
  if (!MODELLED.test(profile.version))
    return {
      kind: "unmodelled",
      reason: `MechJeb ${profile.version || "of an unknown version"} settings are not modelled`
    };
  if (profile.guidance !== "classic")
    return {
      kind: "unmodelled",
      reason: `MechJeb's ${profile.guidance} ascent guidance is not modelled`
    };
  return { kind: "profile", profile };
}

// src/ascentPilot.ts
var figure = (v) => typeof v === "number" ? v : Number(v);
function profileOf(payload) {
  return {
    version: payload.mechJebVersion ?? "",
    guidance: payload.guidance ?? "",
    autoPath: payload.autoPath,
    autoTurnPercent: figure(payload.autoTurnPercent),
    autoTurnSpeedFactor: figure(payload.autoTurnSpeedFactor),
    turnStartAltitude: figure(payload.turnStartAltitude),
    turnStartVelocity: figure(payload.turnStartVelocity),
    turnEndAltitude: figure(payload.turnEndAltitude),
    turnEndAngle: figure(payload.turnEndAngle),
    turnShapeExponent: figure(payload.turnShapeExponent),
    correctiveSteering: payload.correctiveSteering,
    correctiveSteeringGain: figure(payload.correctiveSteeringGain),
    limitQaEnabled: payload.limitQaEnabled,
    limitQa: figure(payload.limitQa),
    limitAoA: payload.limitAoA,
    maxAoA: figure(payload.maxAoA),
    aoaLimitFadeoutPressure: figure(payload.aoaLimitFadeoutPressure) * 1e3,
    skipCircularization: payload.skipCircularization,
    autostage: payload.autostage,
    autostagePreDelay: figure(payload.autostagePreDelay),
    autostagePostDelay: figure(payload.autostagePostDelay),
    autostageLimit: figure(payload.autostageLimit)
  };
}
registerPilot({
  id: "mechjeb.ascent",
  steps: [ASCENT_STEP],
  module: { export: "mechjebAscentPilot" },
  deps: ["mechjeb.editorAscent"],
  settings: ({ "mechjeb.editorAscent": payload }) => payload ? settingsFrom(profileOf(payload)) : null
});
export {
  MECHJEB_EDITOR_ASCENT_TOPIC,
  MechJebComponent,
  GENERATED_COMMAND_IDS as UPLINK_COMMAND_IDS
};
