// The rp1.* Topic registrations, both halves.
//
//   TYPE: a `declare module "@ksp-gonogo/sitrep-sdk"` augmentation adds each
//   Topic to `TopicPayloadMap`, so `useTelemetry("rp1.buildQueue")` resolves to
//   `Rp1BuildItemEntry[]` in any program that statically imports this module.
//
//   RUNTIME: `registerUplinkTopic` feeds the SDK's runtime registry, so
//   `isTopicId` and the replay recorder know these strings without the SDK ever
//   naming one, and `registerTopicUnits` feeds the decode-time unit lookup that
//   turns a bare number on the wire into the `Value<"bp">` the type promises.
//
// `rp1.available` is a bare JSON boolean with no payload type, so it never
// flows through codegen and is declared by hand here, same as every other
// Domain presence gate.
import {
  type TopicPayload,
  registerUplinkTopic,
  registerDynamicTopicPrefix,
  registerEnumMembers,
  registerTopicUnits,
  registerTypeUnits,
} from "@ksp-gonogo/sitrep-sdk";
import type {
  Rp1Avionics,
  Rp1EditorAvionics,
  Rp1Budget,
  Rp1BudgetBreakdown,
  Rp1BuildableCraftEntry,
  Rp1BuildCost,
  Rp1BuildItemEntry,
  Rp1CareerEvents,
  Rp1CareerLedger,
  Rp1CentreEntry,
  Rp1ComplexEntry,
  Rp1Confidence,
  Rp1ConstructionEntry,
  Rp1ConstructionRates,
  Rp1CrewEntry,
  Rp1CrewProgram,
  Rp1FacilityEntry,
  Rp1FundingCurveEntry,
  Rp1FundTarget,
  Rp1LcPricing,
  Rp1LeaderEntry,
  Rp1NextCompletion,
  Rp1OperationEntry,
  Rp1PadEntry,
  Rp1Personnel,
  Rp1ProgramEntry,
  Rp1ProgramSlots,
  Rp1ResearchEntry,
  Rp1ResearchRates,
  Rp1RushTerms,
  Rp1Simulation,
  Rp1Tooling,
  Rp1TrainingCourseEntry,
  Rp1TrainingTemplateEntry,
  Rp1WarehouseItemEntry,
} from "./__generated__/contract.js";
import {
  GENERATED_ENUM_MEMBERS,
  GENERATED_TOPIC_ENUMS,
  GENERATED_TOPIC_SHAPES,
  GENERATED_TOPIC_STATICS,
  GENERATED_TOPIC_UNITS,
  GENERATED_TYPE_ENUMS,
  GENERATED_TYPE_SHAPES,
  GENERATED_TYPE_STATICS,
  GENERATED_TYPE_UNITS,
} from "./__generated__/units.js";
// Side-effect import, and load-bearing rather than tidiness: the unit maps
// below name `bp` and `confidence`, and `wrapTopicPayload` skips a field whose
// token has no model entry. Without this a widget imported on its own decodes
// those fields as bare numbers and renders them as absent, which is how a live
// Confidence price reached a test as a dash.
import "./units.js";

/** RP-1 is installed and managing this save. Its value must match `Rp1ScUplink.AvailableTopic`. */
export const RP1_AVAILABLE_TOPIC = "rp1.available";

/** The space centres themselves, one row each. */
export const RP1_CENTRES_TOPIC = "rp1.centres";

/** Launch complexes: the layer stock and standalone KCT have no counterpart for. */
export const RP1_COMPLEXES_TOPIC = "rp1.complexes";

/** Vehicles being integrated, with a derived rate and ETA. */
export const RP1_BUILD_QUEUE_TOPIC = "rp1.buildQueue";

/** Finished vehicles: the honest "ready to launch" set under RP-1. */
export const RP1_WAREHOUSE_TOPIC = "rp1.warehouse";

/**
 * Every saved craft file, and what each launch complex would make of it: the
 * only way a widget can offer to start a build rather than repeat one.
 *
 * A preview. Its verdicts are measured from the craft file without loading it,
 * so two of RP-1's own conditions (human rating and stocked resources) are not
 * applied and an eligible complex is "nothing visible stops this" rather than a
 * promise. `rp1.build.start` asks RP-1 itself and is the authority.
 */
export const RP1_BUILDABLE_TOPIC = "rp1.buildable";

/** Launch pads, carrying the state that decides whether a launch will work. */
export const RP1_PADS_TOPIC = "rp1.pads";

/** Rollout, rollback, reconditioning and air-launch operations. */
export const RP1_OPERATIONS_TOPIC = "rp1.operations";

/**
 * What is being built at a space centre, as opposed to integrated inside it:
 * facility upgrades, launch complexes and pads, one row shape discriminated by
 * `kind`. The half of the schedule that moves in months.
 */
export const RP1_CONSTRUCTIONS_TOPIC = "rp1.constructions";

/**
 * The space centre's buildings themselves: the tier each stands at, the tier it
 * can reach, and what the next step costs.
 *
 * The one channel here that answers away from the space centre.
 * `career.status.facilities` reads the live `UpgradeableFacility` objects, which
 * KSP only puts in the SPACECENTER scene, so every tier and price on it is absent
 * in the editor, in flight and at the tracking station. RP-1 does not read them
 * that way: it denormalises the level KSP persists in the save against a tier
 * count it loads from config, and its own upkeep pass does exactly that in all
 * four scenes.
 *
 * It carries no tier descriptions. Those come off the live facility and have no
 * config mirror, so they stay on `career.status` where only the space centre can
 * read them.
 */
export const RP1_FACILITIES_TOPIC = "rp1.facilities";

/** The research queue, global across centres. */
export const RP1_RESEARCH_TOPIC = "rp1.research";

/** Who is on the payroll. */
export const RP1_PERSONNEL_TOPIC = "rp1.personnel";

/**
 * What rushing a launch complex costs, career-wide, so the price is readable at
 * the moment nothing is rushing and the decision is being made.
 */
export const RP1_RUSH_TERMS_TOPIC = "rp1.rushTerms";

/**
 * What building a complex costs, for a form pricing one that does not exist yet.
 *
 * Carries the half of RP-1's price a client cannot compute: one funds-per-unit
 * figure per offerable resource, which is exact rather than approximate because
 * RP-1's own expression is linear in the amount. The pad and integration halves
 * are a closed form over what the operator typed and are computed client-side;
 * see `lcCost.ts`.
 */
export const RP1_LC_PRICING_TOPIC = "rp1.lcPricing";

/** RP-1's own currency, absent rather than zero when the module is not live. */
export const RP1_CONFIDENCE_TOPIC = "rp1.confidence";

/**
 * The next project RP-1 will finish, as an instant: `ut` is the game's clock
 * now plus that project's time left, so it moves as the queue does. An alarm
 * follows it (see `WarpTargets`), and `ut` is null while nothing is in progress.
 */
export const RP1_NEXT_COMPLETION_TOPIC = "rp1.nextCompletion";

/**
 * Every Program RP-1 knows about, running, finished or on offer, discriminated
 * by `status`. Absent rather than empty when RP-1's handler is not live: its
 * catalogue is never empty, so an empty list would be a claim about the career.
 */
export const RP1_PROGRAMS_TOPIC = "rp1.programs";

/** How much Program capacity the Administration building allows, and how much is committed. */
export const RP1_PROGRAM_SLOTS_TOPIC = "rp1.programSlots";

/**
 * RP-1's whole funding-curve table, which is what turns a Program's curve name
 * into a shape. A career-wide catalogue of twelve Hermite curves rather than a
 * per-Program field: thirty-seven Programs share them, and repeating twelve
 * keys on every row would be the same table thirty-seven times.
 *
 * <para>Absent rather than empty when RP-1's handler is not live, for the same
 * reason `rp1.programs` is: RP-1 ships twelve curves and pays every Program on
 * one of them, so an empty table could only be a claim that it pays on none.</para>
 */
export const RP1_PROGRAM_FUNDING_CURVES_TOPIC = "rp1.programFundingCurves";

/**
 * Each kerbal RP-1 schedules: when their career ends, what they are training on,
 * and what training is about to lapse. Joined to `spaceCenter.crewRoster` by
 * name. Absent rather than empty when RP-1's CrewHandler is not live, because an
 * empty list would say RP-1 is scheduling nobody.
 *
 * Deliberately carries no standing: whether a kerbal is retired rides the stock
 * roster's own `standing` field through the crewStanding capability, so a widget
 * that has never heard of RP-1 does not report a retiree as a fatality.
 */
export const RP1_CREW_TOPIC = "rp1.crew";

/** The career-wide rules the crew schedule runs under: retirement and R&R switches, training rates, the extension cap. */
export const RP1_CREW_PROGRAM_TOPIC = "rp1.crewProgram";

/**
 * The balance a warp is running toward, and how far off it is. A warp stop
 * condition rather than a transaction, and it persists past the warp it stopped,
 * so an operator who cannot see it reads the next unexplained halt as the game
 * misbehaving. `active: false` is a real answer meaning none is set; the whole
 * payload is absent when RP-1's space centre could not be read.
 */
export const RP1_FUND_TARGET_TOPIC = "rp1.fundTarget";

/**
 * The training courses RP-1 currently holds, course-level.
 *
 * Beside the per-kerbal training fields on `rp1.crew` rather than instead of
 * them: a course with nobody enrolled has no kerbal row to group, and the seat
 * bounds live on the course. Those bounds decide the control an operator is
 * offered, Cancel for the whole course or Remove for one student.
 */
export const RP1_TRAINING_TOPIC = "rp1.training";

/**
 * The trainings RP-1 could be asked to run: the enrolable side of
 * `rp1.training`.
 *
 * One row per crewed part in the install, whether or not anyone ever trains on
 * it, carrying what an operator picks by: the seat bounds, the base time and
 * whether the career has unlocked it.
 *
 * There is deliberately no Astronaut Complex requirement on these rows. RP-1
 * states it through a getter that mutates a shared static, which a per-tick read
 * must not do, so `rp1.training.enrol` asks it at the moment of the press and a
 * refusal names the tier.
 */
export const RP1_TRAINING_CATALOGUE_TOPIC = "rp1.trainingCatalogue";

/**
 * What tooling the vehicle on the editor's table needs, and what it costs not to
 * have it.
 *
 * The only channel on this Uplink whose subject is the ship being designed rather
 * than the space centre, so it answers nothing from anywhere else.
 *
 * Two money numbers, and they are different questions. `toolAllCost` is RP-1's own
 * deduplicated price for tooling the whole vehicle and is not the sum of the rows:
 * a tooling covers anything of its type within four per cent, so paying for one
 * part can leave a neighbour free. Each row's `untooledSurcharge` is what not
 * tooling costs, per build, for ever, which is the number the decision turns on.
 *
 * Absence is a real answer and is not "everything is tooled": no ship in the
 * editor, or RP-1's tooling switched off, in which case its own level lookup would
 * have reported a finished vehicle.
 */
export const RP1_TOOLING_TOPIC = "rp1.tooling";

/**
 * What putting the vehicle on the editor's table into the sky will cost, in funds,
 * line by line.
 *
 * Deliberately not RP-1's own "Cost Breakdown" tab. That one shows `effectiveCost`,
 * which is the input to its build-points formula and so decides how long
 * integration takes; it is a comparability metric and it buys nothing. A number
 * that looks like money and is not money does not travel here whatever the producer
 * calls it.
 *
 * `untooledSurcharge` is an of which of `vehicleCost`, never an addend: the
 * surcharge reaches the vessel through the game's own part-cost modifier and is
 * already inside it. Adding the two charges the operator twice.
 */
export const RP1_BUILD_COST_TOPIC = "rp1.buildCost";

/**
 * RP-1's own record of what has happened in this career, as a timeline.
 *
 * Only the event half of its career log. The other half is a monthly financial
 * ledger of about thirty figures a period, which is a balance sheet rather than a
 * timeline and belongs on a budget surface.
 *
 * `enabled: false` is not an empty log: a career with logging switched off has no
 * history and never will, which is a different answer from one that has recorded
 * nothing yet. No sample at all is a third answer again.
 */
export const RP1_CAREER_EVENTS_TOPIC = "rp1.careerEvents";

/**
 * Whether RP-1 will let the vessel be steered, and the two masses it decided on.
 *
 * The only channel on this Uplink whose subject is a craft rather than the space
 * centre, and so the only one that is delay-gated.
 *
 * It is here because nothing stock carries it. RP-1 takes control away with an
 * input lock, which leaves `vessel.comms.controlState` at full control, so a
 * dashboard reading only the stock level shows an operator full control while
 * the stick does nothing. RP-1's own flight signal is a screen message shown once for
 * eight seconds on the transition; miss it and there is no way back to the fact.
 *
 * Absent is not `Unlocked`: outside flight and the editor RP-1 does not evaluate
 * the rule at all, so nothing is claimed there.
 */
export const RP1_AVIONICS_TOPIC = "rp1.avionics";

/**
 * The avionics of the craft in the vehicle editor: each unit's controlled mass,
 * its draw and whether it works away from the home world, with the command
 * parts that control the craft at any mass. Read by the Planning prediction of a
 * craft's control and charge. Absent outside the editor.
 */
export const RP1_EDITOR_AVIONICS_TOPIC = "rp1.editorAvionics";

/**
 * Whether the flight on screen is an RP-1 simulation, and whether it started on
 * the pad or in orbit. Absent when RP-1 is not managing the save, which is not a
 * real flight either.
 */
export const RP1_SIMULATION_TOPIC = "rp1.simulation";

/**
 * RP-1's own budget: its net at a day, 30 days and 365.25 days, every row of its
 * Budget tab at each of those horizons, the subsidy and decay reputation implies,
 * the Unlock Credit balance, and its net forecast out to five years.
 *
 * Each column is RP-1's computation at that horizon, not a day scaled up: the
 * subsidy is averaged across the horizon and constructions, rollouts and Programs
 * are costed against what falls inside it. Rows are signed funds changes, negative
 * going out, and `net` is clamped at zero as RP-1 clamps it.
 *
 * Refreshed when RP-1 refreshes its upkeep (hourly below 100x warp), so
 * `refreshedAt` can trail the clock.
 */
export const RP1_BUDGET_TOPIC = "rp1.budget";

/**
 * The lines under `rp1.budget`'s rows at the same three horizons: each building
 * and launch complex's upkeep, each crew member's pay, each running course's
 * cost, each running Program's funding, the base pay a hire adds and every
 * catalogue training's cost per student.
 *
 * Each line is priced as RP-1's own drill-down tabs price it, so the lines add
 * up to the row above them while the career's modifiers are multipliers.
 * Refreshed with `rp1.budget`.
 */
export const RP1_BUDGET_BREAKDOWN_TOPIC = "rp1.budgetBreakdown";

/**
 * The namespace of RP-1's forecast for a figure: `rp1.fundsReachedAt.<whole
 * funds>` carries the UT RP-1's own `EstimateTimeToFunds` forecasts the balance
 * reaching that figure, or `null` when its forecast does not reach it. A bare
 * number, not a `Value`. Must match `Rp1ScUplink.FundsReachedAtPrefix`.
 * Answered for a figure only while something subscribes to it, and refreshed
 * with `rp1.budget`.
 */
export const RP1_FUNDS_REACHED_AT_PREFIX = "rp1.fundsReachedAt.";

/** The Topic carrying RP-1's forecast for `funds`, in whole funds. */
export function fundsReachedAtTopic(funds: number): string {
  return `${RP1_FUNDS_REACHED_AT_PREFIX}${Math.round(funds)}`;
}

/**
 * Each construction's draw per day and finish date at every work rate RP-1's
 * slider offers, keyed by `rp1.constructions[].id`, and each facility's next
 * tier at the full rate. A construction draws as it progresses, so these are
 * the figures beside a rate control, never an affordability verdict.
 * Refreshed with `rp1.budget` and whenever a construction is queued, cancelled
 * or re-rated.
 */
export const RP1_CONSTRUCTION_RATES_TOPIC = "rp1.constructionRates";

/**
 * What the research queue pays its researchers per day, earns in Unlock Credit
 * per day, and when the node being researched finishes, at every work rate
 * RP-1's research slider offers. Research is paid for every day at any rate,
 * so these are the figures beside the rate control, never an affordability
 * verdict. Refreshed with `rp1.budget` and whenever the queue, its rate or the
 * researcher count changes.
 */
export const RP1_RESEARCH_RATES_TOPIC = "rp1.researchRates";

/**
 * Every leader on the career's roster: whether RP-1 would appoint it now and,
 * when it would not, why; and for a serving one, the reputation dismissing it
 * takes right now, what that reputation is worth in subsidy per day, and the
 * re-hire cooldown that follows.
 */
export const RP1_LEADERS_TOPIC = "rp1.leaders";

/**
 * RP-1's monthly ledger from its career log, oldest month first: what each month
 * took in and paid out by RP-1's own categories, and the funds, science and
 * standing it closed on. RP-1 only exports this; it never draws it.
 *
 * Every money figure is positive, as RP-1 books it. The lines overlap
 * (`maintenanceFees` is the six upkeep lines net of the subsidy paid, and
 * tooling and entry costs include `spentUnlockCredit`), so they do not add up to
 * a total. The open month has every `...AtClose` figure and `subsidySize` absent.
 */
export const RP1_CAREER_LEDGER_TOPIC = "rp1.careerLedger";

declare module "@ksp-gonogo/sitrep-sdk" {
  interface ModSettingsRegistry {
    rp1: {
      readonly retirementEnabled: boolean;
      readonly missionTrainingEnabled: boolean;
    };
  }
  interface TopicPayloadMap {
    "rp1.available": boolean;
    "rp1.centres": Rp1CentreEntry[];
    "rp1.complexes": Rp1ComplexEntry[];
    "rp1.buildQueue": Rp1BuildItemEntry[];
    "rp1.warehouse": Rp1WarehouseItemEntry[];
    "rp1.buildable": Rp1BuildableCraftEntry[];
    "rp1.pads": Rp1PadEntry[];
    "rp1.operations": Rp1OperationEntry[];
    "rp1.constructions": Rp1ConstructionEntry[];
    "rp1.facilities": Rp1FacilityEntry[];
    "rp1.research": Rp1ResearchEntry[];
    "rp1.personnel": Rp1Personnel;
    "rp1.rushTerms": Rp1RushTerms;
    "rp1.lcPricing": Rp1LcPricing;
    "rp1.confidence": Rp1Confidence;
    "rp1.nextCompletion": Rp1NextCompletion;
    "rp1.programs": Rp1ProgramEntry[];
    "rp1.programSlots": Rp1ProgramSlots;
    "rp1.programFundingCurves": Rp1FundingCurveEntry[];
    "rp1.crew": Rp1CrewEntry[];
    "rp1.crewProgram": Rp1CrewProgram;
    "rp1.fundTarget": Rp1FundTarget;
    "rp1.training": Rp1TrainingCourseEntry[];
    "rp1.trainingCatalogue": Rp1TrainingTemplateEntry[];
    "rp1.tooling": Rp1Tooling;
    "rp1.buildCost": Rp1BuildCost;
    "rp1.careerEvents": Rp1CareerEvents;
    "rp1.avionics": Rp1Avionics;
    "rp1.editorAvionics": Rp1EditorAvionics;
    "rp1.simulation": Rp1Simulation;
    "rp1.budget": Rp1Budget;
    "rp1.budgetBreakdown": Rp1BudgetBreakdown;
    "rp1.constructionRates": Rp1ConstructionRates;
    "rp1.researchRates": Rp1ResearchRates;
    "rp1.leaders": Rp1LeaderEntry[];
    "rp1.careerLedger": Rp1CareerLedger;
  }
}

registerUplinkTopic(RP1_AVAILABLE_TOPIC);
registerUplinkTopic(RP1_CENTRES_TOPIC);
registerUplinkTopic(RP1_COMPLEXES_TOPIC);
registerUplinkTopic(RP1_BUILD_QUEUE_TOPIC);
registerUplinkTopic(RP1_WAREHOUSE_TOPIC);
registerUplinkTopic(RP1_BUILDABLE_TOPIC);
registerUplinkTopic(RP1_PADS_TOPIC);
registerUplinkTopic(RP1_OPERATIONS_TOPIC);
registerUplinkTopic(RP1_CONSTRUCTIONS_TOPIC);
registerUplinkTopic(RP1_FACILITIES_TOPIC);
registerUplinkTopic(RP1_RESEARCH_TOPIC);
registerUplinkTopic(RP1_PERSONNEL_TOPIC);
registerUplinkTopic(RP1_RUSH_TERMS_TOPIC);
registerUplinkTopic(RP1_LC_PRICING_TOPIC);
registerUplinkTopic(RP1_CONFIDENCE_TOPIC);
registerUplinkTopic(RP1_PROGRAMS_TOPIC);
registerUplinkTopic(RP1_PROGRAM_SLOTS_TOPIC);
registerUplinkTopic(RP1_PROGRAM_FUNDING_CURVES_TOPIC);
registerUplinkTopic(RP1_CREW_TOPIC);
registerUplinkTopic(RP1_CREW_PROGRAM_TOPIC);
registerUplinkTopic(RP1_FUND_TARGET_TOPIC);
registerUplinkTopic(RP1_TRAINING_TOPIC);
registerUplinkTopic(RP1_TRAINING_CATALOGUE_TOPIC);
registerUplinkTopic(RP1_TOOLING_TOPIC);
registerUplinkTopic(RP1_BUILD_COST_TOPIC);
registerUplinkTopic(RP1_CAREER_EVENTS_TOPIC);
registerUplinkTopic(RP1_AVIONICS_TOPIC);
registerUplinkTopic(RP1_EDITOR_AVIONICS_TOPIC);
registerUplinkTopic(RP1_SIMULATION_TOPIC);
registerUplinkTopic(RP1_BUDGET_TOPIC);
registerUplinkTopic(RP1_BUDGET_BREAKDOWN_TOPIC);
registerUplinkTopic(RP1_CONSTRUCTION_RATES_TOPIC);
registerUplinkTopic(RP1_RESEARCH_RATES_TOPIC);
registerUplinkTopic(RP1_LEADERS_TOPIC);
registerUplinkTopic(RP1_CAREER_LEDGER_TOPIC);
registerDynamicTopicPrefix(RP1_FUNDS_REACHED_AT_PREFIX);

// Driven by looping the generated maps rather than naming each entry, so a
// Topic added to this Uplink's contract later needs no new call site. Both
// registries: the topic-keyed one covers a payload's own fields, and the
// type-keyed one is what a nested shape resolves through.
for (const topic of new Set([
  ...Object.keys(GENERATED_TOPIC_UNITS),
  ...Object.keys(GENERATED_TOPIC_SHAPES),
])) {
  registerTopicUnits(
    topic,
    GENERATED_TOPIC_UNITS[topic] ?? {},
    GENERATED_TOPIC_SHAPES[topic] ?? {},
    GENERATED_TOPIC_STATICS[topic] ?? [],
    GENERATED_TOPIC_ENUMS[topic] ?? {},
  );
}
for (const [typeName, units] of Object.entries(GENERATED_TYPE_UNITS)) {
  registerTypeUnits(
    typeName,
    units,
    GENERATED_TYPE_SHAPES[typeName] ?? {},
    GENERATED_TYPE_STATICS[typeName] ?? [],
    GENERATED_TYPE_ENUMS[typeName] ?? {},
  );
}

for (const [enumName, members] of Object.entries(GENERATED_ENUM_MEMBERS)) {
  registerEnumMembers(enumName, members);
}

/**
 * A compile-time invariant checked by `pnpm build` and `pnpm typecheck`: it
 * proves the augmentation above is in-program and resolves each Topic to its
 * real payload type rather than the `unknown` a missing augmentation leaves
 * behind. The per-Uplink half of the SDK's own assertion, devolved here because
 * the SDK cannot see this augmenting module.
 */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;
export type _ResolvesRp1Available = Expect<
  Equal<TopicPayload<"rp1.available">, boolean>
>;
export type _ResolvesRp1Centres = Expect<
  Equal<TopicPayload<"rp1.centres">, Rp1CentreEntry[]>
>;
export type _ResolvesRp1Complexes = Expect<
  Equal<TopicPayload<"rp1.complexes">, Rp1ComplexEntry[]>
>;
export type _ResolvesRp1BuildQueue = Expect<
  Equal<TopicPayload<"rp1.buildQueue">, Rp1BuildItemEntry[]>
>;
export type _ResolvesRp1Warehouse = Expect<
  Equal<TopicPayload<"rp1.warehouse">, Rp1WarehouseItemEntry[]>
>;
export type _ResolvesRp1Buildable = Expect<
  Equal<TopicPayload<"rp1.buildable">, Rp1BuildableCraftEntry[]>
>;
export type _ResolvesRp1Pads = Expect<
  Equal<TopicPayload<"rp1.pads">, Rp1PadEntry[]>
>;
export type _ResolvesRp1Operations = Expect<
  Equal<TopicPayload<"rp1.operations">, Rp1OperationEntry[]>
>;
export type _ResolvesRp1Constructions = Expect<
  Equal<TopicPayload<"rp1.constructions">, Rp1ConstructionEntry[]>
>;
export type _ResolvesRp1Facilities = Expect<
  Equal<TopicPayload<"rp1.facilities">, Rp1FacilityEntry[]>
>;
export type _ResolvesRp1Research = Expect<
  Equal<TopicPayload<"rp1.research">, Rp1ResearchEntry[]>
>;
export type _ResolvesRp1Personnel = Expect<
  Equal<TopicPayload<"rp1.personnel">, Rp1Personnel>
>;
export type _ResolvesRp1RushTerms = Expect<
  Equal<TopicPayload<"rp1.rushTerms">, Rp1RushTerms>
>;
export type _ResolvesRp1LcPricing = Expect<
  Equal<TopicPayload<"rp1.lcPricing">, Rp1LcPricing>
>;
export type _ResolvesRp1Confidence = Expect<
  Equal<TopicPayload<"rp1.confidence">, Rp1Confidence>
>;
export type _ResolvesRp1NextCompletion = Expect<
  Equal<TopicPayload<"rp1.nextCompletion">, Rp1NextCompletion>
>;
export type _ResolvesRp1Programs = Expect<
  Equal<TopicPayload<"rp1.programs">, Rp1ProgramEntry[]>
>;
export type _ResolvesRp1ProgramSlots = Expect<
  Equal<TopicPayload<"rp1.programSlots">, Rp1ProgramSlots>
>;
export type _ResolvesRp1ProgramFundingCurves = Expect<
  Equal<TopicPayload<"rp1.programFundingCurves">, Rp1FundingCurveEntry[]>
>;
export type _ResolvesRp1Crew = Expect<
  Equal<TopicPayload<"rp1.crew">, Rp1CrewEntry[]>
>;
export type _ResolvesRp1CrewProgram = Expect<
  Equal<TopicPayload<"rp1.crewProgram">, Rp1CrewProgram>
>;
export type _ResolvesRp1FundTarget = Expect<
  Equal<TopicPayload<"rp1.fundTarget">, Rp1FundTarget>
>;
export type _ResolvesRp1Training = Expect<
  Equal<TopicPayload<"rp1.training">, Rp1TrainingCourseEntry[]>
>;
export type _ResolvesRp1TrainingCatalogue = Expect<
  Equal<TopicPayload<"rp1.trainingCatalogue">, Rp1TrainingTemplateEntry[]>
>;
export type _ResolvesRp1Tooling = Expect<
  Equal<TopicPayload<"rp1.tooling">, Rp1Tooling>
>;
export type _ResolvesRp1BuildCost = Expect<
  Equal<TopicPayload<"rp1.buildCost">, Rp1BuildCost>
>;
export type _ResolvesRp1CareerEvents = Expect<
  Equal<TopicPayload<"rp1.careerEvents">, Rp1CareerEvents>
>;
export type _ResolvesRp1Avionics = Expect<
  Equal<TopicPayload<"rp1.avionics">, Rp1Avionics>
>;
export type _ResolvesRp1EditorAvionics = Expect<
  Equal<TopicPayload<"rp1.editorAvionics">, Rp1EditorAvionics>
>;
export type _ResolvesRp1Simulation = Expect<
  Equal<TopicPayload<"rp1.simulation">, Rp1Simulation>
>;
export type _ResolvesRp1Budget = Expect<
  Equal<TopicPayload<"rp1.budget">, Rp1Budget>
>;
export type _ResolvesRp1BudgetBreakdown = Expect<
  Equal<TopicPayload<"rp1.budgetBreakdown">, Rp1BudgetBreakdown>
>;
export type _ResolvesRp1ConstructionRates = Expect<
  Equal<TopicPayload<"rp1.constructionRates">, Rp1ConstructionRates>
>;
export type _ResolvesRp1ResearchRates = Expect<
  Equal<TopicPayload<"rp1.researchRates">, Rp1ResearchRates>
>;
export type _ResolvesRp1Leaders = Expect<
  Equal<TopicPayload<"rp1.leaders">, Rp1LeaderEntry[]>
>;
export type _ResolvesRp1CareerLedger = Expect<
  Equal<TopicPayload<"rp1.careerLedger">, Rp1CareerLedger>
>;
