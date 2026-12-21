import type {
  PredictionBodyThermal,
  PredictionCondition,
  PredictionConsequence,
  PredictionEnvironment,
  PredictionFactor,
  PredictionGap,
  PredictionGate,
  PredictionGateTerm,
  PredictionModel,
  PredictionProcess,
  PredictionResourceRate,
  PredictionSwitch,
  TopicPayload,
} from "@ksp-gonogo/sitrep-sdk";
import { PREDICTION_DATA_TO_SEND } from "@ksp-gonogo/sitrep-sdk";

/** The id of Kerbalism's model of a craft in the vehicle editor. */
export const KERBALISM_PLAN_MODEL = "kerbalism.supplies";

/** The stock electric model's gap that the craft's antennas draw nothing, which this model settles wherever it bills them. */
export const STOCK_TRANSMISSION_GAP = "transmission-draw";

/** The RealAntennas Uplink's model of its antennas' idle draw, which this model stands in for wherever it bills the antennas: with Kerbalism installed the game bills that draw through Kerbalism alone. */
export const REALANTENNAS_IDLE_MODEL = "realantennas.idle";

/** The mark a supply that kills the crew leaves where the crew is lost, before ", <cause>". */
export const CREW_LOST = "Crew lost";
/** The marks of a rule that ends in a random breakdown, at its warning and danger levels and at its threshold, where the game makes one happen. */
export const STRESS_RISING = "Stress rising, breakdowns possible";
export const STRESS_HIGH = "High stress, breakdowns likely";
export const STRESS_LIMIT = "Stress at its limit, a breakdown follows";
/** The store of data waiting to be sent, which sending draws down. */
const FLAGGED_DATA = "kerbalism.drive.flagged";
/** A store that is empty until something on the craft first records and full from then on, which the sending at the most end runs by. */
const SENDING_BEGUN = "kerbalism.sending.begun";
/** What the plan says where the craft's transmit device is off. */
export const SENDING_DEVICE_OFF =
  "Data is not sent while the transmit device is off, and the plan does not switch it on";
/** What the plan says of sending data home in flight, where the sending draw is above the idle draw. */
const NO_SENDING_COST = "the antennas' sending draw is below their idle draw";
/** What the plan says it leaves out of stress in flight: a spinning habitat's firm floor, which lowers it. */
export const SPIN_NOT_COUNTED =
  "A spinning habitat's firm floor is not counted in stress, so stress may be lower than predicted";
/** The marks of a crew rule at its warning and danger levels, before ", <cause>". */
export const CREW_WARNING = "Crew warning";
export const CREW_DANGER = "Crew in danger";

/**
 * A sentence about the crew for one kerbal, with the kerbal's name first and
 * a colon, and the words after it in lower case: "Valentina Kerman: crew lost,
 * no Water for drinking". With no name (the editor's average crew) the words
 * stand as they are.
 */
export function aboutKerbal(kerbal: string | undefined, words: string): string {
  return kerbal
    ? `${kerbal}: ${words.charAt(0).toLowerCase()}${words.slice(1)}`
    : words;
}

type EditorPart = TopicPayload<"editor.parts">["parts"][number];
type KerbalismExperiment = NonNullable<TopicPayload<"kerbalism.editorPlan">["experiments"]>[number];
type KerbalismDevice = NonNullable<TopicPayload<"kerbalism.editorPlan">["devices"]>[number];
type KerbalismRule = NonNullable<TopicPayload<"kerbalism.profile">["rules"]>[number];
/** How often a recipe runs and the game time it is counted from, as the prediction reads it on a process. */
type Interval = { seconds: number; lastUt?: number };
/* Named here as well as in the SDK, so the model builds against an SDK from before the prediction read `every`. */
type TimedProcess = PredictionProcess & { every?: Interval };
/* A factor that applies only while the route home carries data, or only while it does not, named here for the same reason. A prediction from before it read these would apply both factors of a pair at once, so the model that uses them ships only with an app that reads them. */
type ContactFactor = PredictionFactor & {
  inContact?: boolean;
  whileContactNotKnown?: "in-contact" | "no-contact";
};

/* Rule.cs Execute: at each update that does not build a rule's problem, it falls to 1 / (1 + max(interval, 1) * steps * 0.002) of itself, where steps is seconds for a rule with no interval and whole intervals for one with. */
const RECOVERY = 0.002;

/* TimeWarp.updateRate sets Time.fixedDeltaTime to 0.02 s at 1x, the step Kerbalism runs its rules at without warp. */
const PHYSICS_STEP = 0.02;

/* KerbalismScansat.cs FixedUpdate: a scanning scanner stops itself once the charge left is under 0.9 of what it needs for the step, and starts again once the craft holds a quarter of its charge capacity. */
const SCANNER_STOPS_BELOW_NEED = 0.9;
const SCANNER_RESTARTS_AT = 0.25;

/** The id every Uplink names one device of a part by: the module's class and which module of that class on the part it is. */
const deviceId = (partId: string, module: string, ordinal: number) =>
  `device:${partId}:${module}:${ordinal}`;

/* VesselHabitatInfo.cs: a craft's poisoning is its habitats' WasteAtmosphere over their Atmosphere capacity. */
const WASTE_AIR = "WasteAtmosphere";

const finite = (v: unknown): number | undefined => {
  if (v === null || v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * The part that carries the crew's draw: the first with a command module, so
 * the draw stops when that part leaves the craft, else the first part.
 */
function crewPart(parts: readonly EditorPart[]): EditorPart | undefined {
  return (
    parts.find((p) => p.modules.some((m) => /command/i.test(m))) ?? parts[0]
  );
}

/**
 * What a recipe's modifier keywords come to for this craft: the conditions it
 * runs under, the factor its rates are multiplied by, and any keyword the
 * model cannot evaluate. Kerbalism multiplies by each keyword in turn:
 * `zerog`, `landed`, `breathable` and `non_breathable` are conditions of where
 * the craft is, `per_capita` divides by the crew (at least one), `volume` and
 * `surface` are the craft's habitat capacities, a pseudo-resource named with a
 * leading underscore is a process controller's capacity (folded in per part
 * elsewhere), and any other name is the amount of that resource on the craft,
 * or its inverse with an `inv:` prefix. `temperature` is the difference of the
 * craft's surroundings from the survival temperature, which the prediction
 * works out when the profile carries the surroundings figures. `radiation`,
 * `shielding`, `living_space`, `comfort`, `pressure` and `poisoning` depend on
 * the craft in flight (its hull, the radiation and the habitat's air) and are
 * not evaluated.
 */
function modifiersOf(
  tokens: readonly string[] | null | undefined,
  craft: {
    crew: number;
    volume: number;
    surface: number;
    amountOf: (resource: string) => number;
    /** The factor a `temperature` keyword becomes, absent when the surroundings are not known. */
    temperature?: PredictionFactor;
  },
  skip?: string,
): { factors: PredictionFactor[]; scale: number; unsupported: string[] } {
  const factors: PredictionFactor[] = [];
  const unsupported: string[] = [];
  let scale = 1;
  for (const token of tokens ?? []) {
    if (token === skip || token.startsWith("_")) continue;
    switch (token) {
      case "zerog":
        factors.push({ kind: "zero-g" });
        break;
      case "landed":
        factors.push({ kind: "landed" });
        break;
      case "breathable":
        factors.push({ kind: "breathable" });
        break;
      case "non_breathable":
        factors.push({ kind: "breathable", invert: true });
        break;
      case "per_capita":
        scale /= Math.max(craft.crew, 1);
        break;
      case "volume":
        scale *= craft.volume;
        break;
      case "surface":
        scale *= craft.surface;
        break;
      case "temperature":
        if (craft.temperature) factors.push(craft.temperature);
        else unsupported.push(token);
        break;
      case "radiation":
      case "shielding":
      case "living_space":
      case "comfort":
      case "pressure":
      case "poisoning":
        unsupported.push(token);
        break;
      default: {
        if (token.startsWith("inv:")) {
          const amount = craft.amountOf(token.slice(4));
          scale *= amount > Number.EPSILON ? 1 / amount : 0;
        } else scale *= craft.amountOf(token);
      }
    }
  }
  return { factors, scale, unsupported };
}

const titled = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/**
 * What a craft in the editor draws and makes through a predicted flight under
 * Kerbalism's rules, as its own planner and resolver have them:
 *
 * - each crew rule for the crew assigned, from the command part: a rule with
 *   an output is a recipe whose output is always thrown overboard, one without
 *   is a plain draw
 * - each process controller that is switched on, sized by the controller's
 *   pseudo-resource capacity, and each profile process that no controller
 *   gates (it runs on the whole craft), under their modifier keywords
 * - a mark where a hidden capacity a process uses up runs out, such as a
 *   radioisotope generator's, under the process's own title
 * - a mark where each supply the crew consumes runs out, and where the crew
 *   is lost after it: the rule's problem builds while the supply is gone, at
 *   its degeneration times its modifier keywords, so a temperature difference
 *   speeds it, and falls away while it is not, until it reaches the fatal
 *   threshold. Electric charge has no mark of its own here, as the stock power
 *   model marks it
 * - a rule that consumes nothing but builds while the habitat's waste air is
 *   over the profile's poisoning threshold, such as CO2 poisoning, marked
 *   where the crew is lost to it
 * - each process controller and sickbay as a device the plan and action
 *   groups switch, on or off as the craft has it, and not known where it
 *   could not be read
 * - each shield, charge drain and gravity ring as such a device, drawing its
 *   set rate of charge while on
 * - each scanner's charge, which Kerbalism draws in place of SCANsat, while
 *   the scanner is on, with the scanner stopping itself when the charge runs
 *   out and starting again at a quarter of the capacity
 * - every solar panel making its rating by the star's flux, as Kerbalism's
 *   panel module has it, where the profile carries the star's figures
 *
 * A recipe whose modifiers include a keyword that cannot be evaluated is left
 * out and named in the model's gaps. `null` while the profile, the craft or
 * the crew has not been read.
 */
type SuppliesTopics = {
  "kerbalism.profile"?: TopicPayload<"kerbalism.profile">;
  "editor.parts"?: TopicPayload<"editor.parts">;
  "kerbalism.editorPlan"?: TopicPayload<"kerbalism.editorPlan">;
  "editor.physics"?: TopicPayload<"editor.physics">;
  "vessel.parts"?: TopicPayload<"vessel.parts">;
  "kerbalism.crew"?: TopicPayload<"kerbalism.crew">;
  "kerbalism.transmission"?: TopicPayload<"kerbalism.transmission">;
};

/** The Topic that says the SCANsat Uplink's mod is in the game, read by name as that Uplink need not be installed. With it, the coverage each scanner gains along a flight is worked out. */
export const SCANSAT_AVAILABLE = "scansat.available";

/** The store the SCANsat Uplink makes a scan type's newly covered percent of the body into, by SCANsat's bit for the type. */
const scanCovered = (bit: number) => `scansat.covered.${bit}`;

/** Which end of an unread figure a build takes, such as a kerbal's draw of a supply, or the experience level of a crew not yet assigned: its least, its most, or the middle the model itself is built at. */
type DrawEnd = "least" | "nominal" | "most";

/**
 * The prediction model of the craft's supplies. Where a kerbal's own draw of a
 * supply was not read but the rule's spread is, the draw lies between one minus
 * and one plus that spread (Rule.cs), so the model is built at the middle and
 * carries the two ends as its `bounds`, and the prediction flies all three.
 * Where the craft sends home what its experiments record, the model also
 * carries the variant the prediction flies once it knows the data rate of the
 * route home along the flight, with its own two ends for where it does not.
 */
export function buildSuppliesModel(
  topics: SuppliesTopics,
): PredictionModel | null {
  const spread = { used: false };
  const nominal = buildAt(topics, "nominal", spread, false);
  if (!nominal) return nominal;
  const least = spread.used && buildAt(topics, "least", { used: false }, false);
  const most = spread.used && buildAt(topics, "most", { used: false }, false);
  const model = least && most ? { ...nominal, bounds: { least, most } } : nominal;
  /* The variant for a flight that knows the route home: with the data it sends where it sends any, and otherwise only where the crew's comfort follows the route. */
  const variant = (data: boolean) => {
    const contact = { used: false };
    const centre = buildAt(topics, "nominal", { used: false }, data, contact);
    if (!centre || !(data || contact.used)) return undefined;
    const low = buildAt(topics, "least", { used: false }, data, { used: false });
    const high = buildAt(topics, "most", { used: false }, data, { used: false });
    return low && high ? { ...centre, bounds: { least: low, most: high } } : undefined;
  };
  const linked = (spread.used ? variant(true) : undefined) ?? variant(false);
  return linked ? { ...model, linked } : model;
}

/**
 * The model at one end of what was not read. With `linked` it is the variant
 * for a flight that knows the link's rate: what the experiments record waits
 * in one store and is sent at that rate. It is `null` where the craft has no
 * such variant.
 */
function buildAt(
  topics: SuppliesTopics,
  end: DrawEnd,
  spread: { used: boolean },
  linked: boolean,
  contact?: { used: boolean },
): PredictionModel | null {
  const profile = topics["kerbalism.profile"];
  const plan = topics["kerbalism.editorPlan"];
  /* A plan read in flight is of the active vessel, whose parts are on vessel.parts under the same ids. */
  const parts =
    plan?.scene === "flight"
      ? topics["vessel.parts"]?.parts
      : topics["editor.parts"]?.parts;
  if (!profile || !parts || parts.length === 0 || !plan) return null;
  /* The narrowed readings, for the functions below that are hoisted and so forget the guard above. */
  const knownProfile = profile;
  const knownPlan = plan;
  const knownParts = parts;

  const resources: PredictionResourceRate[] = [];
  const processes: PredictionProcess[] = [];
  const gaps = new Map<string, PredictionGap>();
  let antennasBilled = false;
  let idleOwned = false;
  /* For the linked variant: whether some experiment's megabytes are not predicted, and whether the sending recipe was made. */
  let dataUnpredicted = false;
  let linkedSends = false;
  /* What the crew consumes is watched whatever the craft carries, as an empty store is the finding. A process's input is watched only where the craft stores it: an input made by another process is never in a tank. */
  const watched = new Set<string>();
  const totals = new Map<string, { amount: number; capacity: number }>();
  for (const p of parts)
    for (const [name, held] of Object.entries(p.resources ?? {})) {
      const seen = totals.get(name) ?? { amount: 0, capacity: 0 };
      seen.amount += finite(held.amount) ?? 0;
      seen.capacity += finite(held.maxAmount) ?? 0;
      totals.set(name, seen);
    }
  const stored = new Set(
    [...totals].flatMap(([name, t]) => (t.capacity > 0 ? [name] : [])),
  );
  /** What loses the crew once a resource is gone: one entry for the crew as an average, or one for each kerbal aboard in flight, named. */
  const lethal = new Map<
    string,
    {
      kerbal?: string;
      cause: string;
      after: Omit<PredictionConsequence, "mark">;
    }[]
  >();
  const conditions: PredictionCondition[] = [];
  const switches: PredictionSwitch[] = [];
  const gates: PredictionGate[] = [];
  const stores: NonNullable<PredictionModel["stores"]>[number][] = [];

  const turning = { used: false };
  const environment = environmentOf(
    profile.environment,
    plan.scene === "flight" ? plan.thermal : null,
    end,
    turning,
  );
  const crew = finite(plan.crewCount) ?? 0;
  /* In flight each kerbal aboard has their own figures. In the editor nobody is assigned yet, so the crew is an average of kerbals with no variance. */
  const roster =
    plan.scene === "flight" && (topics["kerbalism.crew"]?.length ?? 0) > 0
      ? (topics["kerbalism.crew"] ?? [])
      : undefined;
  const carrier = crewPart(parts);
  const craft = {
    crew,
    /* The habitat's air capacity is in litres and its shielding capacity is its surface in square metres. */
    volume: (totals.get("Atmosphere")?.capacity ?? 0) / 1e3,
    surface: totals.get("Shielding")?.capacity ?? 0,
    amountOf: (resource: string) => totals.get(resource)?.amount ?? 0,
    temperature: environment
      ? ({
          kind: "temperature-difference",
          survival: environment.survivalTemperature,
          range: finite(profile.environment?.survivalRange) ?? 0,
        } satisfies PredictionFactor)
      : undefined,
  };
  /** A resource as the game shows it, by its display name on the profile. */
  const shown = (resource: string) =>
    profile.resources?.[resource]?.displayName || resource;
  /**
   * What a crew rule's marks are about, from the profile's own data and the
   * resources' display names as the game shows them. A rule that degrades
   * while its input is missing is "no <input> for <the rule's verb>". A rule
   * with no input that monitors a level, which is the poisoning keyword's share
   * of the habitat's air that is waste, is "<that resource> is too high": the
   * rule builds only while the level is above the profile's threshold. Absent
   * for a rule of neither kind.
   */
  const causeOf = (rule: KerbalismRule): string | undefined => {
    if (rule.input)
      return `no ${shown(rule.input)} for ${(rule.title || rule.name || "the crew").toLowerCase()}`;
    if (rule.input === "" && rule.modifiers?.includes("poisoning"))
      return `${shown(WASTE_AIR)} is too high`;
    return undefined;
  };
  const unpredicted = (name: string | null | undefined) => {
    const label = `${titled(name ?? "A recipe")} is not predicted`;
    gaps.set(label, { id: `not-predicted.${name}`, label });
  };

  /** A kerbal's level of a rule as a share of its fatal threshold, absent where the crew's readings are not known. */
  const levelOf = (
    kerbal: NonNullable<typeof roster>[number] | undefined,
    name: string | null | undefined,
    fatal: number,
  ) => {
    const problem = finite(
      kerbal?.rules?.find((r) => r.name === name)?.problem,
    );
    return problem === undefined ? undefined : Math.min(1, problem / fatal);
  };

  /** The store that holds a kerbal's level of a rule through the flight, from 0 to 1 of the rule's fatal threshold, declared on first use. */
  const levelStore = (rule: string | null | undefined, kerbal: string | null | undefined) => {
    const resource = `kerbalism.level.${rule}.${kerbal}`;
    if (!stores.some((s) => s.resource === resource)) stores.push({ resource, capacity: 1 });
    return resource;
  };

  /* What a rule builds toward its fatal threshold: once per interval for a rule with one, else each second, times its modifiers' product (Rule.cs Execute). */
  const buildsTo = (
    rule: KerbalismRule,
    k: { factors: PredictionFactor[]; scale: number },
    kerbal?: NonNullable<typeof roster>[number],
    gain = 1,
  ): Omit<PredictionConsequence, "mark"> | undefined => {
    const degeneration = finite(rule.degeneration);
    const fatal = finite(rule.fatalThreshold);
    const interval = finite(rule.interval) ?? 0;
    const every = interval > 0 ? interval : 1;
    if (
      rule.breakdown ||
      degeneration === undefined ||
      degeneration <= 0 ||
      fatal === undefined ||
      fatal <= 0 ||
      k.scale <= 0
    )
      return undefined;
    const warning = finite(rule.warningThreshold);
    const danger = finite(rule.dangerThreshold);
    const cause = causeOf(rule);
    const marks =
      cause === undefined
        ? []
        : [
            ...(warning !== undefined && warning > 0 && warning < fatal
              ? [{ at: warning / fatal, mark: aboutKerbal(kerbal?.name ?? undefined, `${CREW_WARNING}, ${cause}`) }]
              : []),
            ...(danger !== undefined && danger > 0 && danger < fatal
              ? [{ at: danger / fatal, mark: aboutKerbal(kerbal?.name ?? undefined, `${CREW_DANGER}, ${cause}`) }]
              : []),
          ];
    const level = levelOf(kerbal, rule.name, fatal);
    return {
      afterSeconds: (fatal / (degeneration * k.scale * gain)) * every,
      ...(k.factors.length > 0 ? { scaledBy: k.factors } : {}),
      recoversPerStep: RECOVERY,
      ...(interval > 0 ? { recoveryStepAtLeast: interval } : {}),
      ...(marks.length > 0 ? { marks } : {}),
      ...(level !== undefined
        ? { startsAt: level, store: levelStore(rule.name, kerbal?.name) }
        : {}),
    };
  };

  /**
   * The crew's draw of a rule's input as a number of kerbals: the crew count in
   * the editor, and in flight the sum of each kerbal's own multiplier. Where a
   * kerbal's multiplier was not read it lies within one plus or minus the
   * rule's individuality (Rule.cs: one plus the spread times a hash taken
   * across minus one to one), so it is taken at the end the build is for, and
   * the build says a spread was used. Absent, and the rule left out as a named
   * gap, where the rule's individuality was not read either.
   */
  const drawOf = (
    rule: KerbalismRule,
    kerbal: NonNullable<typeof roster>[number],
  ): number | undefined => {
    const factor = finite(
      kerbal.rules?.find((r) => r.name === rule.name)?.drawFactor,
    );
    if (factor !== undefined) return factor;
    const individuality = finite(rule.individuality);
    if (individuality === undefined) return undefined;
    spread.used = true;
    return end === "least"
      ? 1 - individuality
      : end === "most"
        ? 1 + individuality
        : 1;
  };

  /** The crew's draw of a rule's input as a number of kerbals, absent where a kerbal's share is not known. */
  const drawers = (rule: KerbalismRule): number | undefined => {
    if (!roster) return crew;
    let total = 0;
    for (const kerbal of roster) {
      const factor = drawOf(rule, kerbal);
      if (factor === undefined) return undefined;
      total += factor;
    }
    return total;
  };

  /**
   * A rule with an interval as the recipes that run once each interval
   * (Rule.cs Execute: each kerbal counts the seconds since their own last time
   * and takes a whole interval's worth when the count reaches the interval).
   * In the editor nobody has a count yet, so the crew is one recipe counted
   * from the start of the flight. In flight each kerbal is a recipe counted
   * from their own last time. Absent where a kerbal's draw or last time was
   * not read, with the gap named.
   */
  const taken = (
    rule: KerbalismRule,
    interval: number,
    perKerbal: number,
  ): { draw: number; every: Interval }[] | undefined => {
    if (!roster) return [{ draw: perKerbal * crew, every: { seconds: interval } }];
    const each: { draw: number; every: Interval }[] = [];
    for (const kerbal of roster) {
      const factor = drawOf(rule, kerbal);
      if (factor === undefined) {
        const label = `${titled(rule.title || rule.name || "A rule")} is not known, as a kerbal's own draw and the rule's spread were not read`;
        gaps.set(label, { id: `draw-not-read.${rule.name}`, label });
        return undefined;
      }
      const last = finite(
        kerbal.rules?.find((r) => r.name === rule.name)?.lastTakenUt,
      );
      if (last === undefined) {
        const label =
          rule.name === "eating"
            ? "Food use is not known, as when each kerbal last ate was not read"
            : rule.name === "drinking"
              ? "Water use is not known, as when each kerbal last drank was not read"
              : `${titled(rule.title || rule.name || "A rule")} is not known, as when each kerbal last did it was not read`;
        gaps.set(label, { id: `last-taken-not-read.${rule.name}`, label });
        return undefined;
      }
      /*
       * Every time the kerbal took the rule is a whole number of intervals
       * from every other, so the earliest one at or after game time 0 says
       * when the next is due as well as the last one does, and it is the same
       * number before and after each time. The model then stays the same
       * model across a meal. A hundredth of a second keeps the rounding of
       * the game's own count out of it.
       */
      const phase = last - Math.floor(last / interval) * interval;
      each.push({
        draw: perKerbal * factor,
        every: { seconds: interval, lastUt: Math.round(phase * 100) / 100 },
      });
    }
    return each;
  };

  /** What a rule builds toward its fatal threshold for the crew as an average in the editor, or for each kerbal in flight, where a kerbal whose own gain was not read is a named gap and is left out. */
  const consequencesOf = (
    rule: KerbalismRule,
    k: { factors: PredictionFactor[]; scale: number },
  ): {
    kerbal?: string;
    cause: string;
    after: Omit<PredictionConsequence, "mark">;
  }[] => {
    const cause = causeOf(rule);
    if (cause === undefined) return [];
    if (!roster) {
      const after = buildsTo(rule, k);
      return after ? [{ cause, after }] : [];
    }
    return roster.flatMap((kerbal) => {
      const gain = finite(
        kerbal.rules?.find((r) => r.name === rule.name)?.gainFactor,
      );
      if (gain === undefined || gain <= 0) {
        const label = `${titled(rule.title || rule.name || "A rule")} for ${kerbal.name ?? "a kerbal"} is not predicted`;
        gaps.set(label, { id: `not-predicted.${rule.name}.${kerbal.name}`, label });
        return [];
      }
      const after = buildsTo(rule, k, kerbal, gain);
      return after
        ? [{ kerbal: kerbal.name ?? undefined, cause, after }]
        : [];
    });
  };

  if (crew > 0 && carrier)
    for (const rule of profile.rules ?? []) {
      if (rule.input === null || rule.input === undefined) {
        const label = `${titled(rule.title || rule.name || "A rule")} is not known, as its input was not read`;
        gaps.set(label, { id: `input-not-read.${rule.name}`, label });
        continue;
      }
      if (!rule.input) {
        poisoning(rule);
        continue;
      }
      const rate = finite(rule.ratePerSecond);
      if (rate === undefined || rate <= 0) continue;
      /* A rule scaled by the habitat's volume draws nothing on a craft with no habitat, so there is nothing to predict or to leave out. */
      if (rule.modifiers?.includes("volume") && craft.volume <= 0) continue;
      const k = modifiersOf(rule.modifiers, craft);
      if (k.unsupported.length > 0) {
        unpredicted(rule.title || rule.name);
        continue;
      }
      const ratio = finite(rule.ratio);
      if (rule.output && ratio === undefined) {
        const label = `${titled(rule.title || rule.name || "A rule")} is not known, as what it makes of its input was not read`;
        gaps.set(label, { id: `ratio-not-read.${rule.name}`, label });
        continue;
      }
      const interval = finite(rule.interval) ?? 0;
      if (interval > 0) {
        const runs = taken(rule, interval, rate * k.scale);
        if (runs === undefined) continue;
        const made = rule.output && ratio !== undefined && ratio > 0 ? ratio : 0;
        for (const run of runs) {
          const recipe: TimedProcess = {
            partId: carrier.id,
            inputs: { [rule.input]: run.draw },
            outputs: made > 0 && rule.output ? { [rule.output]: run.draw * made } : {},
            ...(made > 0 && rule.output ? { dumps: [rule.output] } : {}),
            ...(k.factors.length > 0 ? { factors: k.factors } : {}),
            every: run.every,
          };
          processes.push(recipe);
        }
        watched.add(rule.input);
        const builds = consequencesOf(rule, k);
        if (builds.length > 0 && !lethal.has(rule.input))
          lethal.set(rule.input, builds);
        continue;
      }
      const drawing = drawers(rule);
      if (drawing === undefined) {
        const label = `${titled(rule.title || rule.name || "A rule")} is not known, as a kerbal's own draw and the rule's spread were not read`;
        gaps.set(label, { id: `draw-not-read.${rule.name}`, label });
        continue;
      }
      const draw = rate * drawing * k.scale;
      if (rule.output && ratio !== undefined && ratio > 0)
        /* A rule with an output is a recipe whose output is always thrown overboard, and is still made for the recipes after it. */
        processes.push({
          partId: carrier.id,
          inputs: { [rule.input]: draw },
          outputs: { [rule.output]: draw * ratio },
          dumps: [rule.output],
          ...(k.factors.length > 0 ? { factors: k.factors } : {}),
        });
      else if (k.factors.length > 0)
        processes.push({
          partId: carrier.id,
          inputs: { [rule.input]: draw },
          outputs: {},
          factors: k.factors,
        });
      else
        resources.push({
          partId: carrier.id,
          resource: rule.input,
          perSecond: -draw,
        });
      watched.add(rule.input);
      const builds = consequencesOf(rule, k);
      if (builds.length > 0 && !lethal.has(rule.input))
        lethal.set(rule.input, builds);
    }

  /**
   * A rule that ends in a random breakdown and never a death, such as stress,
   * as a level the crew's stress climbs through, so the plan can say when it
   * is rising, high or at its limit. Nothing is said where the save has
   * breakdowns off, as the rule then does nothing at all. Its rate is the
   * rule's degeneration times its keywords (Modifiers.cs): the living space
   * (the habitat's air volume for each kerbal over the save's ideal, from 0.1
   * to 1, divides the rate), the comfort (0.1 plus what each of firm ground,
   * company, a link home, exercise, a panorama and plants adds, from 0.1 to 1,
   * divides it; firm ground is where the craft stands on the ground, which a
   * factor takes per step) and the pressure (the profile's factor, unless a
   * pressure control is running or the air is breathable, multiplies it). A
   * figure of the save or the craft that was not read leaves the stress not
   * known, never low.
   */
  function stress(rule: KerbalismRule): void {
    const environment = knownProfile.environment;
    const name = titled(rule.title || rule.name || "A rule");
    const notKnown = (what: string, verb: "was" | "were" = "was") => {
      const label = `${name} is not known, as ${what} ${verb} not read`;
      gaps.set(label, { id: `stress-not-known.${what}`, label });
    };
    if (environment?.stressBreakdowns === false) return;
    if (environment?.stressBreakdowns === undefined || environment.stressBreakdowns === null)
      return notKnown("the save's breakdown setting");
    const tokens = rule.modifiers ?? [];
    const k = modifiersOf(
      tokens.filter(
        (t) => t !== "living_space" && t !== "comfort" && t !== "pressure",
      ),
      craft,
    );
    if (k.unsupported.length > 0) return unpredicted(rule.title || rule.name);
    let scale = k.scale;
    const factors: PredictionFactor[] = [...k.factors];

    if (tokens.includes("living_space")) {
      const ideal = finite(environment.comfortLivingSpace);
      if (ideal === undefined || ideal <= 0)
        return notKnown("the save's ideal living space");
      const kerbals = Math.max(roster?.length ?? crew, 1);
      scale /= Math.min(1, Math.max(0.1, craft.volume / kerbals / ideal));
    }

    if (tokens.includes("comfort")) {
      const weights = {
        firmGround: finite(environment.comfortFirmGround),
        notAlone: finite(environment.comfortNotAlone),
        callHome: finite(environment.comfortCallHome),
        exercise: finite(environment.comfortExercise),
        panorama: finite(environment.comfortPanorama),
        plants: finite(environment.comfortPlants),
      };
      if (Object.values(weights).some((w) => w === undefined))
        return notKnown("the save's comfort settings", "were");
      const bonuses = knownPlan.comfortBonuses;
      const hasComms = knownPlan.hasComms;
      const ring = knownPlan.gravityRingDeployed;
      if (!bonuses || hasComms === undefined || hasComms === null || ring === undefined || ring === null)
        return notKnown("the craft's comfort modules", "were");
      const has = (b: string) => bonuses.includes(b);
      const callHome = weights.callHome ?? 0;
      const apart =
        0.1 +
        ((roster?.length ?? crew) > 1 ? (weights.notAlone ?? 0) : 0) +
        (has("exercise") ? (weights.exercise ?? 0) : 0) +
        (has("panorama") ? (weights.panorama ?? 0) : 0) +
        (has("plants") ? (weights.plants ?? 0) : 0);
      const base = apart + (hasComms || has("call-home") ? callHome : 0);
      const clamp = (c: number) => Math.min(1, Math.max(0.1, c));
      const firm = has("firm-ground") || ring === true;
      const flying = clamp(base + (firm ? (weights.firmGround ?? 0) : 0));
      if (contact && !has("call-home") && callHome > 0) {
        /*
         * Comfort is one over a sum, so the call home and the firm floor do
         * not multiply apart: each case of the route gets a factor of its own
         * that holds the landed and the flying figure for that case. Where the
         * route is not known the model itself goes by the reading's flag, and
         * the two ends by no call home and by one throughout.
         */
        contact.used = true;
        const whileContactNotKnown =
          end === "least" || (end === "nominal" && !hasComms) ? "no-contact" : "in-contact";
        for (const inContact of [true, false]) {
          const sum = apart + (inContact ? callHome : 0);
          const landed = 1 / clamp(sum + (weights.firmGround ?? 0));
          const factor: ContactFactor = {
            kind: "landed",
            valueWhere: landed,
            valueElsewhere: firm ? landed : 1 / clamp(sum),
            inContact,
            whileContactNotKnown,
          };
          factors.push(factor);
        }
      } else if (firm) scale /= flying;
      else
        factors.push({
          kind: "landed",
          valueWhere: 1 / clamp(base + (weights.firmGround ?? 0)),
          valueElsewhere: 1 / flying,
        });
    }

    if (tokens.includes("pressure")) {
      const factor = finite(environment.pressureFactor);
      if (factor === undefined) return notKnown("the profile's pressure factor");
      /* Kerbalism's own planner calls a craft pressurised when a running process makes Atmosphere, and goes by the process as it stands. */
      const makesAir = (knownProfile.processes ?? []).some((d) => {
        if (!((finite(d.outputs?.Atmosphere) ?? 0) > 0)) return false;
        const gate = d.modifiers?.find((m) => m.startsWith("_"));
        if (!gate) return true;
        return (knownPlan.processes ?? []).some(
          (r) =>
            r.resource === gate &&
            r.running === true &&
            (finite(
              knownParts.find((p) => p.id === r.partId)?.resources?.[gate]?.maxAmount,
            ) ?? 0) > 0,
        );
      });
      if (!makesAir)
        factors.push({
          kind: "breathable",
          valueWhere: 1,
          valueElsewhere: factor,
        });
    }

    /*
     * A breakdown rule's gain is divided by one plus the kerbal's level times
     * the save's bonus. In flight the game's own figure per kerbal has it in.
     * In the editor nobody is assigned, so the level is not known: the build
     * takes it at an end (0 or 5, the levels a kerbal has) or the middle.
     */
    const bonus = finite(environment.stressExperienceBonus);
    if (!roster && bonus === undefined)
      return notKnown("the save's stress experience bonus");
    const experience = end === "least" ? 0 : end === "most" ? 5 : 2.5;
    const resistance = roster ? 1 : 1 + experience * (bonus ?? 0);
    if (!roster && (bonus ?? 0) > 0) spread.used = true;
    /* A spinning habitat can give the crew a firm floor in flight, which the game works out from the craft's spin and this prediction does not follow. */
    if (roster && tokens.includes("comfort")) {
      const label = SPIN_NOT_COUNTED;
      gaps.set(label, { id: "stress-spin-firm-ground", label });
    }
    const degeneration = finite(rule.degeneration);
    const fatal = finite(rule.fatalThreshold);
    const warning = finite(rule.warningThreshold);
    const danger = finite(rule.dangerThreshold);
    /* Built once per interval for a rule with one, else each second, as buildsTo counts it. */
    const interval = finite(rule.interval) ?? 0;
    const every = interval > 0 ? interval : 1;
    if (
      degeneration === undefined ||
      degeneration <= 0 ||
      fatal === undefined ||
      fatal <= 0 ||
      scale <= 0
    )
      return unpredicted(rule.title || rule.name);
    const entries: { kerbal?: string; gain: number; level?: number }[] = [];
    if (roster)
      for (const kerbal of roster) {
        const gain = finite(
          kerbal.rules?.find((r) => r.name === rule.name)?.gainFactor,
        );
        if (gain === undefined || gain <= 0) {
          const label = `${name} for ${kerbal.name ?? "a kerbal"} is not known, as the kerbal's own gain was not read`;
          gaps.set(label, { id: `stress-gain.${kerbal.name}`, label });
          continue;
        }
        entries.push({
          kerbal: kerbal.name ?? undefined,
          gain,
          level: levelOf(kerbal, rule.name, fatal),
        });
      }
    else entries.push({ gain: 1 / resistance });
    for (const { kerbal, gain, level } of entries) {
      const said = (words: string) => aboutKerbal(kerbal, words);
      conditions.push({
        id: kerbal ? `stress.${kerbal}` : "stress",
        /* No resource is behind it: it holds at every moment of the flight. */
        resource: "_stress",
        atOrAbove: -1,
        atOrBelow: 1e18,
        effects: [],
        followedBy: {
          afterSeconds: (fatal / (degeneration * scale * gain)) * every,
          ...(factors.length > 0 ? { scaledBy: factors } : {}),
          ...(level !== undefined
            ? { startsAt: level, store: levelStore(rule.name, kerbal) }
            : {}),
          marks: [
            ...(warning !== undefined && warning > 0 && warning < fatal
              ? [{ at: warning / fatal, mark: said(STRESS_RISING) }]
              : []),
            ...(danger !== undefined && danger > 0 && danger < fatal
              ? [{ at: danger / fatal, mark: said(STRESS_HIGH) }]
              : []),
          ],
          mark: said(STRESS_LIMIT),
          /* A breakdown is not the crew lost, so the limit is a caution. */
          tone: "caution",
        },
      });
    }
  }

  /**
   * A rule with no input that builds under the `poisoning` keyword: while the
   * habitat's waste air is over the profile's threshold share of its air
   * capacity, where the keyword is 1, and not below it, where it is the
   * profile's factor, which must be 0 for the threshold to be the whole rule
   * (Modifiers.cs). It never builds where no habitat can hold pressure, and is
   * named as not predicted where only some can or that was not read. Any other
   * rule with no input is a breakdown, which kills nobody, or is named as not
   * predicted.
   */
  function poisoning(rule: KerbalismRule): void {
    if (rule.breakdown) {
      stress(rule);
      return;
    }
    if (!rule.modifiers?.includes("poisoning")) {
      unpredicted(rule.title || rule.name);
      return;
    }
    const air = totals.get("Atmosphere")?.capacity ?? 0;
    /* Kerbalism's poisoning is 0 on a craft with no habitat air (VesselHabitatInfo.cs), so the rule never builds there. */
    if (air <= 0) return;
    /*
     * Kerbalism counts the waste air of a habitat that can hold pressure and
     * never that of one that cannot (VesselHabitatInfo.cs), so poisoning stays
     * 0 on a craft with only the second kind. A craft with both shares its
     * waste air between them in a way the wire does not give.
     */
    const sealed = knownPlan.habitats?.map((h) => h.pressurizable);
    if (sealed?.length && sealed.every((can) => can === false)) return;
    if (!sealed || sealed.some((can) => can !== true)) {
      unpredicted(rule.title || rule.name);
      return;
    }
    const threshold = finite(profile?.environment?.poisoningThreshold);
    const factor = finite(profile?.environment?.poisoningFactor);
    const k = modifiersOf(rule.modifiers, craft, "poisoning");
    const builds = consequencesOf(rule, k);
    if (
      threshold === undefined ||
      factor !== 0 ||
      k.unsupported.length > 0 ||
      builds.length === 0
    ) {
      if (builds.length === 0 && roster && k.unsupported.length === 0) return;
      unpredicted(rule.title || rule.name);
      return;
    }
    const over = threshold * air;
    for (const { kerbal, cause, after } of builds)
      conditions.push({
        id: kerbal ? `poisoned.${rule.name}.${kerbal}` : `poisoned.${rule.name}`,
        resource: WASTE_AIR,
        atOrBelow: Math.max(totals.get(WASTE_AIR)?.capacity ?? 0, over),
        atOrAbove: over,
        effects: [],
        followedBy: {
          ...after,
          mark: aboutKerbal(kerbal, `${CREW_LOST}, ${cause}`),
        },
      });
  }

  const recipe = (
    definition: NonNullable<typeof profile.processes>[number],
    partId: string,
    capacity: number,
    valveIndex: number,
    token?: string,
    device?: string,
  ) => {
    const k = modifiersOf(definition.modifiers, craft, token);
    if (k.unsupported.length > 0) {
      unpredicted(definition.title || definition.name);
      return;
    }
    const scaled = (rates: typeof definition.inputs) =>
      Object.fromEntries(
        Object.entries(rates ?? {}).flatMap(([resource, rate]) => {
          const perUnit = finite(rate);
          return perUnit ? [[resource, perUnit * capacity * k.scale]] : [];
        }),
      );
    const inputs = scaled(definition.inputs);
    const outputs = scaled(definition.outputs);
    /* Kerbalism's DumpSpecs: every output when always dumped, else the combination the part's valve selects, none by default. */
    const valve = definition.dumpValves?.[valveIndex];
    const dumps = definition.dumpAlways
      ? Object.keys(outputs)
      : valve
        ? valve.split("&")
        : [];
    processes.push({
      partId,
      inputs,
      outputs,
      dumps,
      ...(k.factors.length > 0 ? { factors: k.factors } : {}),
      ...(device ? { switch: device } : {}),
    });
    for (const resource of Object.keys(inputs))
      if (stored.has(resource)) watched.add(resource);
  };

  for (const running of plan.processes ?? []) {
    if (!running.partId || !running.resource) continue;
    const part = parts.find((p) => p.id === running.partId);
    const capacity = finite(part?.resources?.[running.resource]?.maxAmount);
    const definition = (profile.processes ?? []).find((p) =>
      p.modifiers?.includes(running.resource ?? ""),
    );
    if (!part || !capacity || capacity <= 0 || !definition) continue;
    /* ProcessController's one action toggles it (ProcessController.cs), and the label is the game's own, localised. */
    const device = deviceId(
      part.id,
      running.module || "ProcessController",
      Number(running.ordinal ?? 0),
    );
    switches.push({
      id: device,
      partId: part.id,
      label: definition.title || titled(definition.name ?? running.resource),
      ...(typeof running.running === "boolean"
        ? { initially: running.running }
        : {}),
      ...(running.actionLabel
        ? { actions: [{ label: running.actionLabel, sets: "toggle" as const }] }
        : {}),
    });
    recipe(
      definition,
      part.id,
      capacity,
      Number(running.valveIndex ?? 0),
      running.resource,
      device,
    );
  }
  /* A process no controller gates has no capacity keyword, so it runs on the whole craft whenever its other keywords allow. */
  if (carrier)
    for (const definition of profile.processes ?? [])
      if (!definition.modifiers?.some((m) => m.startsWith("_")))
        recipe(definition, carrier.id, 1, 0);
  for (const device of plan.devices ?? []) {
    const part = parts.find((p) => p.id === device.partId);
    if (!part || !device.module) continue;
    const draw = finite(device.ecRate);
    const label = device.title || device.module;
    const ordinal = finite(device.ordinal);
    if (draw === undefined || !device.device || ordinal === undefined) {
      unpredicted(label);
      continue;
    }
    if (draw <= 0) continue;
    const id = deviceId(part.id, device.device, ordinal);
    const scanner = device.module === "KerbalismScansat";
    if (device.module === "Deploy") {
      gearWhileMoving(device, part.id, label, id, draw);
      continue;
    }
    switches.push({
      id,
      partId: part.id,
      label,
      ...(typeof device.running === "boolean"
        ? { initially: device.running }
        : {}),
      ...(device.actionLabel
        ? { actions: [{ label: device.actionLabel, sets: "toggle" as const }] }
        : {}),
      ...(scanner
        ? {
            stopsWhenShort: {
              resource: "ElectricCharge",
              stopsAtOrBelow: SCANNER_STOPS_BELOW_NEED * draw * PHYSICS_STEP,
              restartsAtShare: SCANNER_RESTARTS_AT,
            },
          }
        : {}),
      /*
       * KerbalismScansat.cs HaltForStorage: a scanner whose megabytes do not
       * fit on the drives is stopped, and does not hear a stop meanwhile. What
       * did not fit stays owed (ScanCoverageStore's pending size) and goes
       * onto the drives as they empty, and the scanner starts again once none
       * is owed. The drives' data is counted only in the variant flown with
       * the link's rate.
       */
      ...(scanner && linked
        ? {
            stopsWhenFull: {
              resource: PREDICTION_DATA_TO_SEND,
              ...(finite(device.scanType) === undefined
                ? {}
                : { owed: scanCovered(finite(device.scanType) ?? 0) }),
            },
          }
        : {}),
      ...(scanner
        ? {
            stopsBecause: {
              short: "not enough charge",
              ...(linked ? { full: "drives full" } : {}),
            },
          }
        : {}),
    });
    if (device.module === "Harvester") {
      drill(device, part.id, label, id, draw);
      continue;
    }
    if (device.module === "Greenhouse") {
      /* Greenhouse.cs: the lamps draw only while the habitat's radiation is under the greenhouse's tolerance, which is not predicted, and the crop needs it too. */
      processes.push({
        partId: part.id,
        inputs: { ElectricCharge: draw },
        outputs: {},
        switch: id,
        notKnownWhile: [],
      });
      gaps.set("greenhouse", {
        id: "kerbalism.greenhouse",
        label: "Greenhouse crops are not predicted",
      });
      continue;
    }
    if (device.module === "Laboratory") {
      /* Laboratory.cs: a running lab draws only with its researcher in the lab part and a sample to analyse. Without the researcher it draws nothing; with one, whether a sample is there is not known. */
      if (device.researcherAboard !== false)
        processes.push({
          partId: part.id,
          inputs: { ElectricCharge: draw },
          outputs: {},
          switch: id,
          notKnownWhile: [],
        });
      continue;
    }
    resources.push({
      partId: part.id,
      resource: "ElectricCharge",
      perSecond: -draw,
      switch: id,
    });
  }

  /**
   * A drill's charge (Harvester.cs DetectIssue and ResourceUpdate): it draws
   * only while running and deployed where its kind can harvest, the ground
   * while landed, an ocean below the datum, the air above its least pressure,
   * or the space above the air, and only where the ground, sea or air holds
   * enough of its resource, which is not known. An ocean drill runs only on
 * a body with an ocean (Harvester.cs, `body.ocean`). So it is not known wherever
   * it could run, and draws nothing anywhere else. One that harvests an
   * asteroid or comet needs one attached, which no craft in the editor has.
   */
  /** The bodies with an ocean, by the profile's figures; `undefined` where any body's flag is not known. */
  function oceans(): string[] | undefined {
    const bodies = Object.entries(profile?.environment?.bodies ?? {});
    if (bodies.length === 0 || bodies.some(([, b]) => typeof b.ocean !== "boolean"))
      return undefined;
    return bodies.flatMap(([name, b]) => (b.ocean ? [name] : []));
  }

  function drill(
    device: KerbalismDevice,
    partId: string,
    label: string,
    id: string,
    draw: number,
  ): void {
    const kind = finite(device.harvestType);
    const minPressure = finite(device.minPressure) ?? 0;
    const where: PredictionGateTerm | undefined =
      kind === 0
        ? { landed: true }
        : kind === 1
          ? oceans() === undefined
            ? undefined
            : { bodyIn: oceans(), altitudeMax: 0 }
          : kind === 2
            ? { inAtmosphere: true, staticPressureMin: minPressure }
            : kind === 3
              ? { inAtmosphere: false }
              : undefined;
    if (kind === 4) return;
    if (!where) {
      unpredicted(label);
      return;
    }
    const deployOrdinal = finite(device.deployOrdinal);
    const deploy =
      device.deployDevice && deployOrdinal !== undefined
        ? deviceId(partId, device.deployDevice, deployOrdinal)
        : undefined;
    if (deploy)
      switches.push({
        id: deploy,
        partId,
        label,
        ...(typeof device.deployed === "boolean"
          ? { initially: device.deployed }
          : {}),
        ...((device.deployActions ?? []).length > 0
          ? {
              actions: (device.deployActions ?? []).flatMap((a) =>
                a.label && (a.sets === "on" || a.sets === "off" || a.sets === "toggle")
                  ? [{ label: a.label, sets: a.sets }]
                  : [],
              ),
            }
          : {}),
      });
    const gate = `drill.${id}`;
    gates.push({ id: gate, label, anyOf: [where] });
    processes.push({
      partId,
      inputs: { ElectricCharge: draw },
      outputs: {},
      switch: id,
      ...(deploy ? { alsoSwitches: [deploy] } : {}),
      gate,
      notKnownWhile: [],
    });
  }

  /**
   * Landing gear's charge while it moves (LandingGearEC: extra_Deploy a second
   * while the gear reads deploying or retracting), for the seconds the wheel
   * takes to move on editor.physics. Named as not predicted where those
   * seconds are not known or differ between deploying and retracting.
   */
  function gearWhileMoving(
    device: KerbalismDevice,
    partId: string,
    label: string,
    id: string,
    draw: number,
  ): void {
    const wheel = topics["editor.physics"]?.parts?.find(
      (p) => p.id === partId,
    )?.wheel;
    const deploy = finite(wheel?.deploySeconds);
    const retract = finite(wheel?.retractSeconds);
    if (deploy === undefined || retract === undefined || deploy !== retract) {
      unpredicted(label);
      return;
    }
    switches.push({
      id,
      partId,
      label,
      ...(typeof device.running === "boolean"
        ? { initially: device.running }
        : {}),
      whileChanging: {
        resource: "ElectricCharge",
        perSecond: -draw,
        seconds: deploy,
      },
    });
  }

  for (const experiment of plan.experiments ?? [])
    experimentDraw(experiment);

  /**
   * An experiment's charge and data (Experiment.cs). It records at its data
   * rate while its situation, body and requirements hold, into the science
   * subject of where the craft is, and draws its charge while it records. It
   * stops when its subject holds what is left to collect, which for a forced
   * run is one full result whatever the career has, or when the craft's
   * drives are full. Each subject and the drives are stores, so a full one
   * stops it. A body with no figures is not known, named, and the rest of the
   * experiment goes on. A subject the experiment splits by biome has a store for each
   * biome: the biome of the body's map is named by the step the craft is in,
   * and Kerbalism's own hemispheres by the craft's latitude. What depends on
   * radiation or reentry, and a requirement the prediction cannot evaluate,
   * are not known and are named.
   */
  function experimentDraw(experiment: KerbalismExperiment): void {
    const part = parts?.find((p) => p.id === experiment.partId);
    const draw = finite(experiment.ecRate);
    const ordinal = finite(experiment.ordinal);
    const label = experiment.title || "Experiment";
    if (!part || ordinal === undefined) return;
    if (draw === undefined) {
      unpredicted(label);
      return;
    }
    const id = deviceId(part.id, "Experiment", ordinal);
    const state = experiment.state;
    switches.push({
      id,
      partId: part.id,
      label,
      ...(state === "Stopped" || state === "Broken"
        ? { initially: false }
        : state === "Running" || state === "Forced"
          ? { initially: true }
          : {}),
      ...((experiment.actions ?? []).length > 0
        ? {
            actions: (experiment.actions ?? []).flatMap((a) =>
              a.label && (a.sets === "on" || a.sets === "off")
                ? [{ label: a.label, sets: a.sets }]
                : [],
            ),
          }
        : {}),
    });
    if (state === "Broken") return;
    const notKnown = (why: string) => {
      dataUnpredicted = true;
      gaps.set(`experiment.${id}`, {
        id: `kerbalism.experiment.${id}`,
        label: `${label} needs ${why}, which is not predicted`,
      });
      processes.push({
        partId: part.id,
        inputs: { ElectricCharge: Math.max(draw, 0) },
        outputs: {},
        switch: id,
        notKnownWhile: [],
      });
    };
    const needs = requirementFacts(experiment);
    if (needs.unknown.length > 0) {
      notKnown(needs.unknown.join(", "));
      return;
    }
    const size = finite(experiment.dataSize);
    const seconds = finite(experiment.fullResultSeconds);
    const subjects = experiment.subjects;
    if (!subjects || size === undefined || seconds === undefined || seconds <= 0) {
      notKnown("its science subjects");
      return;
    }
    if (needs.never) return;
    const drive = driveStore(experiment.isSample === true);
    if (drive === undefined) {
      notKnown("the space on the craft's drives");
      return;
    }
    const rate = size / seconds;
    let split = false;
    const noFigures = new Set<string>();
    for (const subject of subjects) {
      if (!subject.body || !subject.situation) continue;
      const where = situationTerm(subject.situation, subject.body);
      if (where === null) continue;
      if (where === undefined) {
        /* One body without figures leaves what the experiment does about that body not known, named, and the rest carries on. */
        const body = subject.body;
        if (!noFigures.has(body)) {
          dataUnpredicted = true;
          noFigures.add(body);
          const unknownGate = `experiment.${id}.${body}.figures`;
          gates.push({ id: unknownGate, label, anyOf: [{ bodyIn: [body] }] });
          processes.push({
            partId: part.id,
            inputs: { ElectricCharge: Math.max(draw, 0) },
            outputs: {},
            switch: id,
            gate: unknownGate,
            notKnownWhile: [],
          });
          gaps.set(unknownGate, {
            id: `kerbalism.experiment.${id}.${body}.figures`,
            label: `${label} needs the figures of ${body}, which are not predicted`,
          });
        }
        continue;
      }
      const anyOf = needs.alternatives.map((alt) => ({ ...where, ...needs.all, ...alt }));
      const gate = `experiment.${id}.${subject.body}.${subject.situation}`;
      gates.push({ id: gate, label, anyOf });
      if (subject.biomeSplit !== false) {
        const rows = subject.biomes;
        const kind = subject.biomeKind;
        if (!rows || (kind !== "map" && kind !== "virtual")) {
          split = true;
          dataUnpredicted = true;
          processes.push({
            partId: part.id,
            inputs: { ElectricCharge: draw },
            outputs: {},
            switch: id,
            gate,
            notKnownWhile: [],
          });
          continue;
        }
        const hemisphere =
          kind === "virtual"
            ? virtualHemispheres(subject.situation, rows)
            : undefined;
        if (kind === "virtual" && hemisphere === undefined) {
          notKnown(
            `Kerbalism's biomes for ${subject.body} ${subject.situation}, which depend on radiation or reentry`,
          );
          return;
        }
        const biomeStore = (biome: string) =>
          `kerbalism.subject.${id}.${subject.body}.${subject.situation}.${biome}`;
        const dataLabel = (biome: string) => `${label} data in ${subject.body} ${biome}`;
        /* One store for each biome, holding what is left to record there: a forced run records a whole result in each, a running one what the career has left of that biome's subject (Experiment.cs). */
        const filled: string[] = [];
        for (const row of rows) {
          if (!row.biome) continue;
          const remaining = finite(row.scienceRemaining);
          const max = finite(row.scienceMax);
          const toRecord =
            state === "Forced"
              ? size
              : remaining !== undefined && max !== undefined && max > 0
                ? (size * remaining) / max
                : undefined;
          if (toRecord === undefined) {
            notKnown(`the science left in ${row.biome} of ${subject.body}`);
            return;
          }
          if (toRecord <= 0) continue;
          stores.push({
            resource: biomeStore(row.biome),
            capacity: toRecord,
            label: dataLabel(row.biome),
          });
          filled.push(row.biome);
        }
        if (filled.length === 0) continue;
        const intoDrive = drive ? { [drive]: rate } : {};
        if (kind === "map") {
          /* The biome of the body's map under the craft picks the store: not known where the map or the craft's place is not. */
          processes.push({
            partId: part.id,
            inputs: { ElectricCharge: draw },
            outputs: { [biomeStore("{biome}")]: rate, ...intoDrive },
            switch: id,
            gate,
          });
          continue;
        }
        for (const h of hemisphere ?? []) {
          if (!filled.includes(h.biome)) continue;
          const holds = `${gate}.${h.biome}`;
          gates.push({
            id: holds,
            label,
            anyOf: anyOf.map((term) => ({ ...term, ...h.term })),
          });
          processes.push({
            partId: part.id,
            inputs: { ElectricCharge: draw },
            outputs: { [biomeStore(h.biome)]: rate, ...intoDrive },
            switch: id,
            gate: holds,
          });
        }
        if (hemisphere?.some((h) => h.unrecorded)) {
          dataUnpredicted = true;
          const holds = `${gate}.elsewhere`;
          gates.push({
            id: holds,
            label,
            anyOf: anyOf.map((term) => ({
              ...term,
              ...hemisphere?.find((h) => h.unrecorded)?.term,
            })),
          });
          processes.push({
            partId: part.id,
            inputs: { ElectricCharge: draw },
            outputs: {},
            switch: id,
            gate: holds,
            notKnownWhile: [],
          });
          gaps.set(`experiment.${id}.${subject.body}.${subject.situation}`, {
            id: `kerbalism.experiment.${id}.${subject.body}.${subject.situation}`,
            label: `${label} records into the biome of the map in the hemisphere it does not list, which is not predicted`,
          });
        }
        continue;
      }
      const remaining = finite(subject.scienceRemaining);
      const max = finite(subject.scienceMax);
      /* Experiment.cs: a running experiment records what is left of the subject's science, a forced one a whole result (#832). */
      const toRecord =
        state === "Forced"
          ? size
          : remaining !== undefined && max !== undefined && max > 0
            ? (size * remaining) / max
            : undefined;
      if (toRecord === undefined) {
        notKnown(`the science left in ${subject.body}`);
        return;
      }
      if (toRecord <= 0) continue;
      const store = `kerbalism.subject.${id}.${subject.body}.${subject.situation}`;
      stores.push({ resource: store, capacity: toRecord, label: `${label} data` });
      processes.push({
        partId: part.id,
        inputs: { ElectricCharge: draw },
        outputs: { [store]: rate, ...(drive ? { [drive]: rate } : {}) },
        switch: id,
        gate,
      });
    }
    if (split)
      gaps.set(`experiment.${id}.biomes`, {
        id: `kerbalism.experiment.${id}.biomes`,
        label: `${label} records each biome apart, which is not predicted`,
      });
  }

  /**
   * Where a subject split by Kerbalism's own biomes records, for the ones the
   * prediction can tell: the hemisphere the craft is in and no biome at all.
   * Kerbalism picks the first of the craft's own biomes the experiment lists
   * (VesselSituations.GetExperimentSituation), which for a craft with nothing
   * else to say is its hemisphere and then none. A craft on the ground or in
   * air is north by `(latitude + 270) % 90 > 0`, and one in space by
   * `latitude > 0`, which differ only at 0 and the poles. `undefined` where
   * the experiment lists a biome that depends on radiation or reentry, or
   * where the situation does not say which rule applies. An entry marked
   * `unrecorded` is the hemisphere the experiment does not list and no none
   * stands in for, where Kerbalism falls back to the map's biome.
   */
  function virtualHemispheres(
    situation: string,
    rows: readonly { biome?: string | null }[],
  ):
    | { biome: string; term: PredictionGateTerm; unrecorded?: boolean }[]
    | undefined {
    const listed = rows.flatMap((r) => (r.biome ? [r.biome] : []));
    const known = ["NorthernHemisphere", "SouthernHemisphere", "NoBiome"];
    if (listed.length === 0 || listed.some((b) => !known.includes(b)))
      return undefined;
    const space = situation.startsWith("InSpace") || situation === "Space";
    const ground =
      situation.startsWith("Srf") ||
      situation === "Surface" ||
      situation.startsWith("Flying");
    if (!space && !ground) return undefined;
    const north: PredictionGateTerm = space
      ? { latitudeAbove: 0 }
      : { latitudeNotMultipleOf: 90 };
    const south: PredictionGateTerm = space
      ? { latitudeAtOrBelow: 0 }
      : { latitudeMultipleOf: 90 };
    const hasNorth = listed.includes("NorthernHemisphere");
    const hasSouth = listed.includes("SouthernHemisphere");
    const none = listed.includes("NoBiome");
    const out: { biome: string; term: PredictionGateTerm; unrecorded?: boolean }[] = [];
    if (hasNorth) out.push({ biome: "NorthernHemisphere", term: north });
    if (hasSouth) out.push({ biome: "SouthernHemisphere", term: south });
    if (none && hasNorth && !hasSouth)
      out.push({ biome: "NoBiome", term: south });
    else if (none && hasSouth && !hasNorth)
      out.push({ biome: "NoBiome", term: north });
    else if (none && !hasNorth && !hasSouth)
      out.push({ biome: "NoBiome", term: {} });
    if (!none && hasNorth !== hasSouth)
      out.push({
        biome: hasNorth ? "SouthernHemisphere" : "NorthernHemisphere",
        term: hasNorth ? south : north,
        unrecorded: true,
      });
    return out;
  }

  /**
   * What sending data home costs a loaded craft, as Kerbalism bills it each
   * step (Science.Update): the antennas' idle draw always, and while there is
   * data flagged to send, a link, and the transmit device on, the antennas'
   * sending draw less their idle draw, scaled by the share of the link the data
   * takes: all of it while the drive holds more than a step's worth, none once
   * it is empty. The link over the flight is not known, so the sending is taken
   * as a range: none at the least end, and at the most end the link up for the
   * whole flight. Where nothing on the craft records more and the link rate is
   * known, the data on the drives drains, in the model itself as at the most
   * end. Where something does, or the rate is not known, what is sent is not
   * predicted: the most end draws the whole difference and the model itself
   * the idle draw alone. On a craft that holds no data the most end draws it
   * from the moment a scanner or an experiment is first switched on, and to
   * the end of the flight, since what it recorded waits on the drives for as
   * long as the link takes. An input that was not read leaves the charge not
   * known, never 0.
   */
  function transmission(): void {
    if (!carrier) return;
    /* Every way out of here but the two with no antenna on the craft has dealt with the antennas' draw, so stock's line that they draw nothing would contradict it. */
    antennasBilled = true;
    const unknown = (what: string, verb: "was" | "were" = "was") => {
      const label = `Data sent home is not known, as ${what} ${verb} not read`;
      gaps.set(label, { id: `transmission-not-known.${what}`, label });
      processes.push({
        partId: carrier.id,
        inputs: { ElectricCharge: 0 },
        outputs: {},
        notKnownWhile: [],
      });
    };
    const inFlight = knownPlan.scene === "flight";
    const t = topics["kerbalism.transmission"];
    let idle: number | undefined;
    let active: number | undefined;
    let device: boolean | null | undefined;
    let flagged: number | undefined;
    let linkRate: number | undefined;
    /* The sending draw of the cheapest antenna that could send, where the antennas differ. */
    let leastCost: number | undefined;
    if (inFlight) {
      if (!t) return unknown("the craft's transmission figures", "were");
      idle = finite(t.ecIdle);
      active = finite(t.ecActive);
      device = t.deviceTransmit;
      flagged = finite(t.flaggedData);
      linkRate = finite(t.dataRate);
    } else {
      /* In the editor a craft's stock antennas are summed from the parts as Kerbalism's handler sums them, the two settings applied; a new craft holds no data and has the transmit device on, as the game starts it. */
      if (knownPlan.antennasNotRead) {
        const label = `Data sent home is not known, as ${knownPlan.antennasNotRead}`;
        gaps.set(label, { id: "transmission-not-known.antennas", label });
        processes.push({
          partId: carrier.id,
          inputs: { ElectricCharge: 0 },
          outputs: {},
          notKnownWhile: [],
        });
        return;
      }
      const raIdle = finite(knownPlan.realAntennasIdleDraw);
      if (raIdle !== undefined) {
        /* RealAntennas bills its antennas to Kerbalism itself, taken as given with neither setting: every enabled antenna idles, and the one sending home adds its own draw. Which antenna sends is chosen in flight, so the most end takes the costliest. */
        const most = finite(knownPlan.realAntennasSendingDrawMost);
        if (most === undefined) {
          /* No RealAntennas antenna on the craft is enabled: nothing is drawn or sent. */
          if (raIdle === 0) {
            antennasBilled = false;
            idleOwned = true;
            return;
          }
          return unknown("the antennas' sending draw");
        }
        idle = raIdle;
        active = raIdle + most;
        leastCost = finite(knownPlan.realAntennasSendingDrawLeast);
        device = true;
        flagged = 0;
      } else {
        const sending = finite(knownPlan.antennaSendingDraw);
        const internal = finite(knownPlan.antennaInternalDraw);
        const env = knownProfile.environment;
        const activeFactor = finite(env?.transmitterActiveEcFactor);
        const passiveFactor = finite(env?.transmitterPassiveEcFactor);
        if (sending === undefined || internal === undefined)
          return unknown("the antennas' draw");
        /* No antenna on the craft: nothing is drawn or sent, whatever the settings. */
        if (sending === 0 && internal === 0) {
          antennasBilled = false;
          return;
        }
        if (activeFactor === undefined || passiveFactor === undefined)
          return unknown("the save's antenna draw settings", "were");
        idle = (internal + sending) * passiveFactor;
        active = sending * activeFactor;
        device = true;
        flagged = 0;
      }
    }
    if (idle === undefined) return unknown("the antennas' idle draw");
    if (active === undefined) return unknown("the antennas' sending draw");
    if (idle > 0)
      resources.push({
        partId: carrier.id,
        resource: "ElectricCharge",
        perSecond: -idle,
      });
    if (device === false) {
      gaps.set("transmission.off", {
        id: "transmission.off",
        label: SENDING_DEVICE_OFF,
      });
      return;
    }
    if (device === null || device === undefined)
      return unknown("whether the transmit device is on");
    const scanners = (knownPlan.devices ?? []).filter(
      (d) => d.module === "KerbalismScansat",
    );
    const producers = scanners.length > 0 || (knownPlan.experiments?.length ?? 0) > 0;
    /* Nothing waits to be sent and nothing on the craft records more, so there is nothing to pay for whatever the link does. */
    if (flagged === 0 && !producers) return;
    const cost = active - idle;
    if (cost < 0) {
      const label = `Data sent home is not known, as ${NO_SENDING_COST}`;
      gaps.set(label, { id: "transmission-not-known.cost", label });
      processes.push({
        partId: carrier.id,
        inputs: { ElectricCharge: 0 },
        outputs: {},
        notKnownWhile: [],
      });
      return;
    }
    spread.used = true;
    if (linked) {
      /* A craft in flight holds files this store does not count. */
      if (
        inFlight ||
        flagged !== 0 ||
        knownProfile.environment?.transmitScience !== true
      )
        return;
      /* KerbalismScansat.cs and ScanCoverageStore.cs: a scanning scanner owes its experiment's whole-body megabytes times the share of the body newly covered, so each percent is a hundredth of them. What is covered while it is off is owed when it is next on. */
      const recorded = scanners.map((d) => {
        const ordinal = finite(d.ordinal);
        const size = finite(d.scanDataSize);
        const type = finite(d.scanType);
        return d.partId && d.device && ordinal !== undefined && size !== undefined && size > 0 && type !== undefined && type > 0
          ? { partId: d.partId, id: deviceId(d.partId, d.device, ordinal), size, type }
          : undefined;
      });
      if (
        scanners.length > 0 &&
        ((topics as Record<string, unknown>)[SCANSAT_AVAILABLE] !== true ||
          recorded.some((r) => r === undefined))
      )
        return;
      if (driveStore(false) !== PREDICTION_DATA_TO_SEND) return;
      for (const r of recorded)
        if (r)
          processes.push({
            partId: r.partId,
            inputs: { [scanCovered(r.type)]: 1 },
            outputs: { [PREDICTION_DATA_TO_SEND]: r.size / 100 },
            switch: r.id,
          });
      /* Science.cs bills the sending draw times the share of the link the data took: the recipe is held back by the data that waits, drawn at the megabytes a second the link carries. Where that rate is not known the least end sends nothing and the most end draws it all. */
      processes.push({
        partId: carrier.id,
        inputs: {
          ElectricCharge: end === "least" ? (leastCost ?? cost) : cost,
          [PREDICTION_DATA_TO_SEND]: 1,
        },
        /* A recipe that only draws is not held back by what it draws from, so it is given an output of nothing. */
        outputs: { ElectricCharge: 0 },
        inContact: true,
        perLinkRate: [PREDICTION_DATA_TO_SEND],
        whileRateNotKnown: end === "most" ? "full" : "stopped",
      });
      linkedSends = true;
      return;
    }
    if (end === "least") return;
    /* The link's rate is megabytes a second, and the wire gives it in bits. */
    if (
      !producers &&
      flagged !== undefined &&
      linkRate !== undefined &&
      linkRate > 0
    ) {
      /* The store only drains, so its size holds nothing back: it is the drives' own where that is read and holds what waits, which does not change as the data is sent. */
      const drives = finite(plan?.driveFileCapacity);
      if (!stores.some((s) => s.resource === FLAGGED_DATA))
        stores.push({
          resource: FLAGGED_DATA,
          capacity:
            plan?.driveFileUnlimited !== true && drives !== undefined && drives >= flagged
              ? drives
              : Number.MAX_SAFE_INTEGER,
          amount: flagged,
          label: "Data waiting to be sent",
        });
      processes.push({
        partId: carrier.id,
        inputs: { ElectricCharge: cost, [FLAGGED_DATA]: linkRate / 8_000_000 },
        outputs: {},
      });
      return;
    }
    /* Here what is sent is not predicted, so the drives only fill: only the most end pays for sending, and the model itself draws the idle draw alone. */
    if (end !== "most") return;
    const recorders = [
      ...scanners.map((d) => ({ partId: d.partId, device: d.device, ordinal: finite(d.ordinal) })),
      ...(knownPlan.experiments ?? []).map((e) => ({
        partId: e.partId,
        device: "Experiment",
        ordinal: finite(e.ordinal),
      })),
    ].map((r) =>
      r.partId && r.device && r.ordinal !== undefined
        ? switches.find((s) => s.id === deviceId(r.partId as string, r.device as string, r.ordinal as number))
        : undefined,
    );
    const started = recorders.filter((r) => r !== undefined);
    /* Data already waiting, or not read, may be sent from the start, and so may what a recorder with no switch records. */
    if (flagged !== 0 || started.length < recorders.length) {
      processes.push({
        partId: carrier.id,
        inputs: { ElectricCharge: cost },
        outputs: {},
      });
      return;
    }
    stores.push({
      resource: SENDING_BEGUN,
      capacity: 1,
      label: "Whether sending home has started",
    });
    /* Each recorder fills the store within its first second on, and nothing empties it. */
    for (const recorder of started)
      processes.push({
        partId: recorder.partId,
        inputs: {},
        outputs: { [SENDING_BEGUN]: 1 },
        switch: recorder.id,
      });
    /* The store is named as an input of nothing a second so that a recorder whose switch is not known leaves the charge not known. */
    processes.push({
      partId: carrier.id,
      inputs: { ElectricCharge: cost, [SENDING_BEGUN]: 0 },
      outputs: {},
      scaledBy: SENDING_BEGUN,
    });
  }

  /**
   * The store for the craft's drives, file or sample space as an experiment
   * records it, the first time it is asked for; `null` where the drives hold
   * unlimited space, `undefined` where their space is not known. Data sent
   * home would empty it, which is not predicted, so it only fills.
   */
  function driveStore(sample: boolean): string | null | undefined {
    const resource = sample ? "kerbalism.drive.samples" : "kerbalism.drive.files";
    const unlimited = sample ? plan?.driveSampleUnlimited : plan?.driveFileUnlimited;
    const capacity = finite(sample ? plan?.driveSampleCapacity : plan?.driveFileCapacity);
    if (linked && !sample) {
      if (unlimited !== true && capacity === undefined) return undefined;
      if (!stores.some((s) => s.resource === PREDICTION_DATA_TO_SEND))
        stores.push({
          resource: PREDICTION_DATA_TO_SEND,
          capacity: unlimited === true ? Number.MAX_SAFE_INTEGER : (capacity as number),
          label: "Data waiting to be sent",
        });
      return PREDICTION_DATA_TO_SEND;
    }
    if (unlimited === true) return null;
    if (capacity === undefined) return undefined;
    if (!stores.some((s) => s.resource === resource)) {
      stores.push({
        resource,
        capacity,
        label: sample ? "Samples on the drives" : "Data on the drives",
      });
      gaps.set("kerbalism.transmit", {
        id: "kerbalism.transmit",
        label: "Data sent home is not predicted, so the drives only fill",
      });
    }
    return resource;
  }

  /**
   * One situation over one body as a gate term, from Kerbalism's own split of
   * where a craft is (VesselSituations.cs): landed is SrfLanded, or
   * SrfSplashed on a body with an ocean below 5 m under the datum; in a
   * body's air it flies low below the body's flying threshold and high above
   * it; outside the air it is in space, low below the space threshold and
   * high above it. `null` for a situation the body cannot have, `undefined`
   * where the body's figures are not known.
   */
  function situationTerm(
    situation: string,
    name: string,
  ): PredictionGateTerm | null | undefined {
    const body = profile?.environment?.bodies?.[name];
    if (!body) return undefined;
    const bodyIn = [name];
    const depth = finite(body.atmosphereDepth);
    const air = depth === undefined ? undefined : depth > 0;
    const flying = finite(body.flyingAltitudeThreshold);
    const space = finite(body.spaceAltitudeThreshold);
    switch (situation) {
      case "SrfLanded":
        if (typeof body.ocean !== "boolean") return undefined;
        return body.ocean
          ? { bodyIn, landed: true, altitudeMin: -5 }
          : { bodyIn, landed: true };
      case "SrfSplashed":
        if (typeof body.ocean !== "boolean") return undefined;
        return body.ocean ? { bodyIn, landed: true, altitudeMax: -5 } : null;
      case "Surface":
        return { bodyIn, landed: true };
      case "FlyingLow":
      case "FlyingHigh":
        if (air === undefined) return undefined;
        if (!air) return null;
        if (flying === undefined) return undefined;
        return {
          bodyIn,
          landed: false,
          inAtmosphere: true,
          ...(situation === "FlyingLow" ? { altitudeMax: flying } : { altitudeMin: flying }),
        };
      case "Flying":
        if (air === undefined) return undefined;
        return air ? { bodyIn, landed: false, inAtmosphere: true } : null;
      case "InSpaceLow":
      case "InSpaceHigh":
        if (space === undefined) return undefined;
        return {
          bodyIn,
          landed: false,
          inAtmosphere: false,
          ...(situation === "InSpaceLow" ? { altitudeMax: space } : { altitudeMin: space }),
        };
      case "Space":
        return { bodyIn, landed: false, inAtmosphere: false };
      case "BodyGlobal":
        return { bodyIn };
      default:
        return undefined;
    }
  }

  /**
   * An experiment's requirements (ExperimentRequirements.cs TestRequirements):
   * those of where the craft is become gate facts, those of the craft itself
   * are settled here from the editor, and the rest are named as not known.
   * `alternatives` are terms any one of which must hold as well, for a part
   * the craft has more than one of.
   */
  function requirementFacts(experiment: KerbalismExperiment): {
    all: PredictionGateTerm;
    alternatives: PredictionGateTerm[];
    never: boolean;
    unknown: string[];
  } {
    const all: Record<string, unknown> = {};
    let alternatives: PredictionGateTerm[] = [{}];
    let never = false;
    const unknown: string[] = [];
    const facts: Record<string, string> = {
      AltitudeMin: "altitudeMin",
      AltitudeMax: "altitudeMax",
      AtmosphereAltMin: "atmosphereShareMin",
      AtmosphereAltMax: "atmosphereShareMax",
      TemperatureMin: "temperatureMin",
      TemperatureMax: "temperatureMax",
      AngularVelocityMax: "angularVelocityMax",
      SpeedMin: "airSpeedMin",
      SpeedMax: "airSpeedMax",
      SurfaceSpeedMin: "airSpeedMin",
      SurfaceSpeedMax: "airSpeedMax",
      VerticalSpeedMin: "verticalSpeedMin",
      VerticalSpeedMax: "verticalSpeedMax",
      DynamicPressureMin: "dynamicPressureMin",
      DynamicPressureMax: "dynamicPressureMax",
      StaticPressureMin: "staticPressureMin",
      StaticPressureMax: "staticPressureMax",
      AtmDensityMin: "densityMin",
      AtmDensityMax: "densityMax",
      OrbitMinInclination: "inclinationMin",
      OrbitMaxInclination: "inclinationMax",
      OrbitMinEccentricity: "eccentricityMin",
      OrbitMaxEccentricity: "eccentricityMax",
      OrbitMinArgOfPeriapsis: "argumentOfPeriapsisMin",
      OrbitMaxArgOfPeriapsis: "argumentOfPeriapsisMax",
    };
    const capacity = finite(plan?.crewCapacity);
    for (const requirement of experiment.requirements ?? []) {
      const name = requirement.name ?? "";
      const value = finite(requirement.value);
      const fact = facts[name];
      if (fact && value !== undefined) {
        all[fact] = value;
        continue;
      }
      switch (name) {
        case "Sunlight":
          all.sunlit = true;
          continue;
        case "Shadow":
          all.sunlit = false;
          continue;
        case "CrewMin":
          if (value !== undefined && crew < value) never = true;
          continue;
        case "CrewMax":
          if (value !== undefined && crew > value) never = true;
          continue;
        case "CrewCapacityMin":
          if (value !== undefined && capacity !== undefined) {
            if (capacity < value) never = true;
            continue;
          }
          break;
        case "CrewCapacityMax":
          if (value !== undefined && capacity !== undefined) {
            if (capacity > value) never = true;
            continue;
          }
          break;
        case "VolumePerCrewMin":
        case "VolumePerCrewMax":
          if (value !== undefined) {
            const perCrew = craft.volume / Math.max(crew, 1);
            if (name.endsWith("Min") ? perCrew < value : perCrew > value)
              never = true;
            continue;
          }
          break;
        case "Greenhouse":
          if (!(plan?.devices ?? []).some((d) => d.module === "Greenhouse"))
            never = true;
          continue;
        case "Module":
          if (
            requirement.text &&
            !(parts ?? []).some((p) => p.modules.includes(requirement.text ?? ""))
          )
            never = true;
          if (requirement.text) continue;
          break;
        case "Part": {
          /* Lib.HasPart: a part whose name starts with the requirement's. */
          const ids = (parts ?? [])
            .filter((p) => requirement.text && p.name.startsWith(requirement.text))
            .map((p) => p.id);
          if (ids.length === 0) never = true;
          alternatives = alternatives.flatMap((alt) =>
            ids.map((id) => ({
              ...alt,
              partsAboard: [...(alt.partsAboard ?? []), id],
            })),
          );
          continue;
        }
      }
      unknown.push(name);
    }
    return { all: all as PredictionGateTerm, alternatives, never, unknown };
  }

  transmission();

  if (linked && (!linkedSends || dataUnpredicted)) return null;

  if (
    resources.length === 0 &&
    processes.length === 0 &&
    switches.length === 0 &&
    gaps.size === 0
  )
    return null;

  for (const resource of watched) {
    const entries = crew > 0 ? (lethal.get(resource) ?? []) : [];
    const followed = (e: (typeof entries)[number]) => ({
      ...e.after,
      mark: aboutKerbal(e.kerbal, `${CREW_LOST}, ${e.cause}`),
    });
    const perKerbal = entries.some((e) => e.kerbal !== undefined);
    const single = perKerbal ? undefined : entries[0];
    /* Charge has its own mark from the stock power model, which also says what losing it costs, so here it carries only what it does to the crew. */
    if (resource === "ElectricCharge") {
      for (const e of entries)
        conditions.push({
          id: e.kerbal ? `out.${resource}.${e.kerbal}` : `out.${resource}`,
          resource,
          atOrBelow: 0,
          effects: [],
          followedBy: followed(e),
        });
      continue;
    }
    /* Only a supply runs out: a store the profile declares as no supply, such as a waste, starts empty and fills, so reaching nothing is where it begins and not an event. */
    const hidden = resource.startsWith("_");
    const supply = !hidden && profile.resources?.[resource]?.isSupply !== false;
    /* A hidden capacity has no name an operator knows, so its running out goes by the process that uses it up, and only where the craft held some to use. */
    const spender =
      hidden && (totals.get(resource)?.amount ?? 0) > 0
        ? (profile.processes ?? []).find((p) => p.inputs && resource in p.inputs)
        : undefined;
    const ranOut = supply
      ? shown(resource)
      : titled(spender?.title || spender?.name || "") || undefined;
    if (ranOut || single)
      conditions.push({
        id: `out.${resource}`,
        resource,
        atOrBelow: 0,
        effects: [],
        ...(ranOut ? { mark: `${ranOut} out` } : {}),
        ...(single ? { followedBy: followed(single) } : {}),
      });
    if (perKerbal)
      for (const e of entries)
        conditions.push({
          id: `out.${resource}.${e.kerbal}`,
          resource,
          atOrBelow: 0,
          effects: [],
          followedBy: followed(e),
        });
  }

  /* The range of areas the craft can show is a range of the forecast only where something follows the craft's temperature. */
  const byTemperature = (factors: readonly PredictionFactor[] | undefined) =>
    factors?.some((f) => f.kind === "temperature-difference") === true;
  if (
    turning.used &&
    (processes.some((p) => byTemperature(p.factors)) ||
      conditions.some((c) => byTemperature(c.followedBy?.scaledBy)))
  )
    spread.used = true;

  /* The pinned sitrep-sdk does not declare `settles` on PredictionModel yet, so the model is typed with it added. */
  const model: PredictionModel & { settles?: readonly string[] } = {
    id: KERBALISM_PLAN_MODEL,
    ...(antennasBilled ? { settles: [STOCK_TRANSMISSION_GAP] } : {}),
    ...(antennasBilled || idleOwned ? { replaces: [REALANTENNAS_IDLE_MODEL] } : {}),
    resources,
    processes,
    conditions,
    gaps: [...gaps.values()],
    ...(switches.length > 0 ? { switches } : {}),
    ...(gates.length > 0 ? { gates } : {}),
    ...(stores.length > 0 ? { stores } : {}),
    ...(environment
      ? {
          environment,
          /* SolarPanelFixer.cs: a panel makes its rating times the star's flux over the flux at the home body's distance. */
          panelFlux: { referenceDistance: environment.starFluxDistance },
        }
      : {}),
  };
  return model;
}

/*
 * The pinned sitrep-sdk does not declare the craft's shape or the air's
 * density on the environment yet, so both are typed with them added.
 */
type CraftShape = {
  solarCrossSection: number;
  bodyCrossSection: number;
  surfaceArea: number;
  emissivity: number;
};
type BodyThermal = PredictionBodyThermal & { airDensity?: readonly number[] };
type Environment = PredictionEnvironment & {
  bodies: Readonly<Record<string, BodyThermal>>;
  craft?: CraftShape;
};

/**
 * The craft's shape as Kerbalism measured it in flight, or `undefined` unless
 * every figure was read. Kerbalism works a loaded craft's temperature from the
 * area it shows the body now, never the orbit's average, and the forecast is
 * of the active craft, which is loaded.
 *
 * The area a craft shows the star and the body moves as it turns, and the
 * forecast cannot know how it will be turned later. Where the area was
 * measured over every direction, the forecast takes the mean toward both, and
 * the least and the most at the two `end`s, which marks `turning` as used.
 * Those figures hold for the craft as built, so a craft that turns stays the
 * same model. Where they were not read, the areas are the ones it shows now.
 */
function craftShape(
  thermal: TopicPayload<"kerbalism.editorPlan">["thermal"],
  end: "nominal" | "least" | "most",
  turning: { used: boolean },
): CraftShape | undefined {
  if (!thermal) return undefined;
  const surfaceArea = finite(thermal.surfaceArea);
  const emissivity = finite(thermal.emissivity);
  if (surfaceArea === undefined || emissivity === undefined) return undefined;
  const least = finite(thermal.crossSectionLeast);
  const most = finite(thermal.crossSectionMost);
  const mean = finite(thermal.crossSectionMean);
  if (
    least !== undefined &&
    most !== undefined &&
    mean !== undefined &&
    least > 0 &&
    least <= mean &&
    mean <= most
  ) {
    turning.used = true;
    const area = end === "least" ? least : end === "most" ? most : mean;
    return {
      solarCrossSection: area,
      bodyCrossSection: area,
      surfaceArea,
      emissivity,
    };
  }
  const solarCrossSection = finite(thermal.solarCrossSection);
  const bodyCrossSection = finite(thermal.bodyCrossSection);
  if (solarCrossSection === undefined || bodyCrossSection === undefined)
    return undefined;
  return { solarCrossSection, bodyCrossSection, surfaceArea, emissivity };
}

/**
 * The surroundings figures of the profile as the prediction takes them, or
 * `undefined` unless every figure the temperature is worked from was read:
 * a missing one would otherwise be a flux of zero. With the craft's measured
 * `thermal` shape, read in flight, the temperature is the craft's own.
 */
function environmentOf(
  env: TopicPayload<"kerbalism.profile">["environment"],
  thermal: TopicPayload<"kerbalism.editorPlan">["thermal"],
  end: "nominal" | "least" | "most",
  turning: { used: boolean },
): Environment | undefined {
  if (!env) return undefined;
  const survivalTemperature = finite(env.survivalTemperature);
  const starFlux = finite(env.starFlux);
  const starFluxDistance = finite(env.starFluxDistance);
  const backgroundFlux = finite(env.backgroundFlux);
  const stefanBoltzmann = finite(env.stefanBoltzmann);
  if (
    survivalTemperature === undefined ||
    starFlux === undefined ||
    starFluxDistance === undefined ||
    backgroundFlux === undefined ||
    stefanBoltzmann === undefined ||
    !env.homeBody
  )
    return undefined;
  const bodies: Record<string, BodyThermal> = {};
  for (const [name, b] of Object.entries(env.bodies ?? {})) {
    const albedo = finite(b.albedo);
    const atmosphereDepth = finite(b.atmosphereDepth);
    const bodyFlux = finite(b.bodyFlux);
    if (
      albedo === undefined ||
      atmosphereDepth === undefined ||
      bodyFlux === undefined
    )
      continue;
    const surfaceTemperature = finite(b.surfaceTemperature);
    const heights = (b.airAltitudes ?? []).map(finite);
    const temps = (b.airTemperatures ?? []).map(finite);
    /* The curve is used only when every row of both columns was read. */
    const curve =
      heights.length > 1 &&
      heights.length === temps.length &&
      [...heights, ...temps].every((v) => v !== undefined);
    const densities = (b.airDensities ?? []).map(finite);
    /* The density is used only alongside the curve and only when every row of it was read. */
    const dense =
      curve &&
      densities.length === heights.length &&
      densities.every((v) => v !== undefined);
    bodies[name] = {
      albedo,
      atmosphereDepth,
      bodyFlux,
      ...(surfaceTemperature !== undefined ? { surfaceTemperature } : {}),
      ...(curve
        ? {
            airAltitude: heights as number[],
            airTemperature: temps as number[],
          }
        : {}),
      ...(dense ? { airDensity: densities as number[] } : {}),
    };
  }
  const craft = craftShape(thermal, end, turning);
  return {
    survivalTemperature,
    homeBody: env.homeBody,
    starFlux,
    starFluxDistance,
    backgroundFlux,
    stefanBoltzmann,
    bodies,
    ...(craft ? { craft } : {}),
  };
}
