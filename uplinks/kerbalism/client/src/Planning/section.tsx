import {
  type PlanningResources,
  type TopicReading,
  usePlanningResources,
  useTelemetry,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import {
  NULL_DISPLAY,
  Band,
  DataTable,
  EmptyState,
  Stack,
  writeQuantity,
} from "@ksp-gonogo/ui-kit";
import type { ReactNode } from "react";
import { fmtAmt } from "../amounts.js";
import { CREW_LOST } from "./model.js";

const CHARGE = "ElectricCharge";

/** The condition the stock power model marks charge running out with. */
const STOCK_POWER_OUT = "out-of-power";

/** One resource's line in the section: what is left at the end of the flight and when it runs out. */
export interface SupplyRow {
  resource: string;
  /** Units held at the end of the plan, or at the end of the series where it names no end of the plan, and the most the craft holds. */
  end: number;
  capacity: number;
  /** The least and the most that can be held at the end where the two ends the models were flown at part: then `end` is not one figure the craft holds, and the row shows these. */
  endBetween?: readonly [number, number];
  /** Seconds after the flight starts at which it runs out, when it does. */
  runsOutAt?: number;
  /** The latest it can run out, where the two ends part. */
  runsOutLatestAt?: number;
  /** True when the moment is past the end of the predicted series, estimated from its last rate. */
  projected: boolean;
  /** True where the earliest moment is known and the other end of the range does not run out within the series. */
  orLater?: boolean;
  /** True where the models mark the resource as not known, so what is left at the end is not a figure they stand behind. The moment it runs out is still given where it comes before the resource stops being known. */
  unknown?: boolean;
  /** Seconds after the flight starts at which the resource stops being known, where that is after the start. */
  unknownAfter?: number;
  /** True where the resource only stops being known after the end of the plan, so what is left at the end is still a figure the models stand behind. */
  endKnown?: boolean;
  /** True where the craft holds none of the resource at the start and never runs out of it during the flight, having had nothing to run out of. */
  emptyFromStart?: boolean;
  /** True where a store that feeds the crew is not known before the moment, so the moment is the latest it can be and not one the models stand behind. */
  atLatest?: boolean;
}

/** True where a resource that feeds the crew is marked not known at or before `ut`, so a moment the crew reaches after it may be earlier. */
function unknownFeedBefore(
  series: PlanningResources,
  feeders: ReadonlySet<string>,
  ut: number,
): boolean {
  return series.marks.some(
    (m) =>
      m.ut <= ut &&
      [...feeders].some((resource) => m.condition === `unknown.${resource}`),
  );
}

/** The unit a resource's amounts are in: the game's own abbreviation for electric charge, and the game's resource units for the rest. */
export const unitOf = (resource: string) =>
  resource === CHARGE ? "EC" : "units";

/**
 * Seconds after the flight starts at which a resource first holds nothing, by
 * the figure `pick` reads from each sample. The series is straight lines
 * between its samples, which the models sample at every change of rate, so the
 * moment is read between the two samples either side of it.
 */
function emptiesAt(
  series: PlanningResources,
  resource: string,
  pick: (amount: PlanningResources["samples"][number]["amounts"][string]) => number,
): number | undefined {
  const first = series.samples[0];
  let before: { ut: number; held: number } | undefined;
  for (const sample of series.samples) {
    const amount = sample.amounts[resource];
    if (!amount) continue;
    const held = pick(amount);
    if (held <= 0)
      return before === undefined
        ? 0
        : before.ut -
            first.ut +
            (before.held / (before.held - held)) * (sample.ut - before.ut);
    before = { ut: sample.ut, held };
  }
  return undefined;
}

type Held = PlanningResources["samples"][number]["amounts"][string];

/**
 * What the craft holds of a resource at game time `ut`, read along the
 * straight line between the samples either side of it, or `undefined` where
 * `ut` is outside the series or a sample beside it does not list the resource.
 */
function heldAt(
  series: PlanningResources,
  resource: string,
  ut: number,
): Held | undefined {
  const after = series.samples.findIndex((x) => x.ut >= ut);
  if (after < 0) return undefined;
  const b = series.samples[after];
  const to = b.amounts[resource];
  if (!to || after === 0 || b.ut === ut) return to;
  const a = series.samples[after - 1];
  const from = a.amounts[resource];
  if (!from) return undefined;
  const f = (ut - a.ut) / (b.ut - a.ut);
  const between = (x: number, y: number) => x + (y - x) * f;
  return {
    current: between(from.current, to.current),
    max: to.max,
    ...(from.low !== undefined && to.low !== undefined
      ? { low: between(from.low, to.low) }
      : {}),
    ...(from.high !== undefined && to.high !== undefined
      ? { high: between(from.high, to.high) }
      : {}),
  };
}

/**
 * The supplies the model changes that the craft stores, one row each in the
 * order the series lists them. `supplies` is the resources the loaded profile
 * declares as supplies: a waste or an intermediate the model also changes is
 * not one. Electric charge is listed with them, since it is what the crew's
 * life support runs on, and a pseudo-resource that sizes a process is not a
 * supply.
 */
export function supplyRows(
  series: PlanningResources,
  supplies: ReadonlySet<string>,
): SupplyRow[] {
  const first = series.samples[0];
  const last = series.samples[series.samples.length - 1];
  if (!first || !last) return [];
  const rows: SupplyRow[] = [];
  for (const [resource, held] of Object.entries(first.amounts)) {
    if (
      resource.startsWith("_") ||
      held.max <= 0 ||
      (resource === CHARGE ? supplies.size === 0 : !supplies.has(resource))
    )
      continue;
    /* What is left is read at the end of the plan: the series runs on past it, along the orbit the plan leaves the craft in. */
    const end =
      series.planEndUt === undefined
        ? last.amounts[resource]
        : (heldAt(series, resource, series.planEndUt) ??
          last.amounts[resource]);
    if (!end) continue;
    /* A store can run dry and refill to where it started, so one that finishes unchanged is left out only if it never ran dry. */
    const outBy = series.planEndUt ?? last.ut;
    const ranDry = series.marks.some(
      (m) =>
        m.ut <= outBy &&
        !m.consequence &&
        m.condition ===
          (resource === CHARGE ? STOCK_POWER_OUT : `out.${resource}`),
    );
    if (end.current === held.current && held.current > 0 && !ranDry) continue;
    const lost = series.marks
      .filter((m) => m.condition === `unknown.${resource}`)
      .reduce<number | undefined>(
        (soonest, m) =>
          soonest === undefined || m.ut < soonest ? m.ut : soonest,
        undefined,
      );
    /* Nothing held at either end and no mark that it ran out: it was never stocked. */
    const emptyFromStart =
      held.current <= 0 &&
      end.current <= 0 &&
      !series.marks.some(
        (m) => m.condition === `out.${resource}` && !m.consequence,
      );
    if (emptyFromStart && lost === undefined) {
      rows.push({
        resource,
        end: end.current,
        capacity: end.max,
        emptyFromStart,
        projected: false,
      });
      continue;
    }
    const push = (whole: SupplyRow) => {
      const row =
        series.planEndUt === undefined
          ? whole
          : withinPlan(whole, series.planEndUt - first.ut);
      rows.push(
        lost === undefined
          ? row
          : knownUntil(
              row,
              lost - first.ut,
              series.planEndUt !== undefined && lost > series.planEndUt,
            ),
      );
    };
    if (resource === CHARGE) {
      /*
       * Charge has no mark of Kerbalism's own: the stock power model marks it,
       * with the exact moment at each end. Read between the samples only where
       * there is no such model, which is only approximate, since the series
       * stops a few milliseconds short of empty and its two ends are sampled
       * at different times.
       */
      const power = series.marks.find(
        (m) => m.condition === STOCK_POWER_OUT && !m.consequence,
      );
      const earliest = power
        ? power.ut - first.ut
        : emptiesAt(series, resource, (a) =>
            Math.min(a.current, a.low ?? a.current),
          );
      const latest = power
        ? (latestOf(power) ?? power.ut) - first.ut
        : emptiesAt(series, resource, (a) => a.high ?? a.current);
      const spread =
        end.low !== undefined && end.high !== undefined && end.low !== end.high;
      push({
        resource,
        end: end.current,
        capacity: end.max,
        ...(spread
          ? { endBetween: [end.low as number, end.high as number] as const }
          : {}),
        ...(earliest !== undefined ? { runsOutAt: earliest } : {}),
        ...(earliest !== undefined && latest !== undefined && latest > earliest
          ? { runsOutLatestAt: latest }
          : {}),
        ...(earliest !== undefined && latest === undefined
          ? { orLater: true }
          : {}),
        projected: false,
      });
      continue;
    }
    const mark = series.marks.find(
      (m) => m.condition === `out.${resource}` && !m.consequence,
    );
    const parted =
      end.low !== undefined && end.high !== undefined && end.low !== end.high;
    const latest = mark && latestOf(mark);
    push({
      resource,
      end: end.current,
      capacity: end.max,
      ...(parted
        ? { endBetween: [end.low as number, end.high as number] as const }
        : {}),
      ...(mark ? { runsOutAt: mark.ut - first.ut } : {}),
      ...(latest !== undefined
        ? { runsOutLatestAt: latest - first.ut }
        : {}),
      projected: mark?.projected === true,
    });
  }
  return rows;
}

/**
 * A row read over the plan alone, which ends `end` seconds after the flight
 * starts, so it agrees with what is left at the end of the plan: a resource
 * that can only run out after the end lasts the plan.
 */
function withinPlan(row: SupplyRow, end: number): SupplyRow {
  const { runsOutAt, runsOutLatestAt, orLater, ...rest } = row;
  return runsOutAt !== undefined && runsOutAt > end
    ? { ...rest, projected: false }
    : row;
}

/**
 * A row for a resource that stops being known `at` seconds after the flight
 * starts: what is left at the end is not known, and of the moment it runs
 * out only what comes before `at` stands. A moment that can only come after
 * it is not known either, and a range that runs past it keeps its earliest
 * end, as the earliest it can run out. Where the plan ends before `at`,
 * `endKnown`, what is left at the end of the plan stands as well.
 */
function knownUntil(row: SupplyRow, at: number, endKnown: boolean): SupplyRow {
  const { endBetween, runsOutAt, runsOutLatestAt, orLater, ...rest } = row;
  const known = {
    ...rest,
    unknown: true,
    ...(at > 0 ? { unknownAfter: at } : {}),
    ...(endKnown ? { endKnown, ...(endBetween ? { endBetween } : {}) } : {}),
    projected: false,
  };
  if (runsOutAt === undefined || runsOutAt > at) return known;
  if (orLater || (runsOutLatestAt !== undefined && runsOutLatestAt > at))
    return { ...known, runsOutAt, orLater: true };
  return {
    ...known,
    runsOutAt,
    ...(runsOutLatestAt !== undefined ? { runsOutLatestAt } : {}),
  };
}

/** What goes before a supply's moment under Viability. The crew lost row is a moment alone. */
const from = (row: SupplyRow) =>
  row.resource === CREW_LOST ? "" : "Unstable\u00a0from ";

/** A duration as Supplies writes it, its parts kept on one line so "4h 35min" never breaks in a narrow column. */
const span = (seconds: number) =>
  writeQuantity(value("s", seconds), { decimals: 0 }).replaceAll(" ", "\u00a0");

/** True where two moments fall in the same whole second, the finest a range of them is written to. */
const sameSecond = (a: number, b: number) => Math.trunc(a) === Math.trunc(b);

/** A moment, or the range from `at` to `latest` where the two ends fall in different seconds. */
function moment(at: number, latest: number | undefined): ReactNode {
  return latest === undefined || sameSecond(latest, at) ? (
    span(at)
  ) : (
    <Band min={value("s", at)} max={value("s", latest)} />
  );
}

/** The latest a mark can arrive, in game seconds, where it is later than its earliest. A mark only some flights reach has none: it is read at its earliest alone. */
function latestOf(m: PlanningResources["marks"][number]): number | undefined {
  return !m.possible && m.latestUt !== undefined && m.latestUt > m.ut
    ? m.latestUt
    : undefined;
}

/** True where a mark's time is only an upper bound, as a store feeding the crew is not known before it. A mark only some flights reach is bounded by nothing. */
function boundedAbove(
  series: PlanningResources,
  feeders: ReadonlySet<string>,
  m: PlanningResources["marks"][number],
): boolean {
  return !m.possible && unknownFeedBefore(series, feeders, m.ut);
}

/** The moment the crew is lost, as seconds after the flight starts, when a supply that kills runs out in the flight, from the earliest consequence the model marks as a failure. */
export function crewLostAt(
  series: PlanningResources,
  feeders: ReadonlySet<string> = NO_FEEDERS,
): SupplyRow | undefined {
  const first = series.samples[0];
  /* A failure is a consequence marked no-go: a warning on the way to it, or a breakdown, is a caution and is not the crew lost. */
  const lost = series.marks.filter(
    (m) => m.consequence === true && m.tone === "no-go",
  );
  if (!first || lost.length === 0) return undefined;
  const soonest = lost.reduce((a, b) => (b.ut < a.ut ? b : a));
  const latest = latestOf(soonest);
  return {
    resource: CREW_LOST,
    end: 0,
    capacity: 0,
    runsOutAt: soonest.ut - first.ut,
    ...(latest !== undefined ? { runsOutLatestAt: latest - first.ut } : {}),
    projected: soonest.projected === true,
    ...(boundedAbove(series, feeders, soonest) ? { atLatest: true } : {}),
  };
}

const NO_FEEDERS: ReadonlySet<string> = new Set();

/** One mark the crew reaches on the way to being lost: its words, and when, as seconds after the flight starts. */
export interface CrewMarkRow {
  label: string;
  /** The earliest the mark can arrive. */
  at: number;
  /** The latest it can arrive, where the game's step is not known. */
  latestAt?: number;
  /** True where a store that feeds the crew is not known before it, so `at` is not a figure the models stand behind and the latest it can arrive is the one to read. */
  atLatest?: boolean;
}

/** Every mark of what follows a condition, such as a kerbal being warned, in danger or lost, in the order they come. A mark past the end of the flight says so in its own label. */
export function crewMarks(
  series: PlanningResources,
  feeders: ReadonlySet<string> = NO_FEEDERS,
): CrewMarkRow[] {
  const first = series.samples[0];
  if (!first) return [];
  return series.marks
    .filter((m) => m.consequence === true)
    .sort((a, b) => a.ut - b.ut)
    .map((m) => {
      const latest = latestOf(m);
      return {
        label: m.label,
        at: m.ut - first.ut,
        ...(latest !== undefined ? { latestAt: latest - first.ut } : {}),
        ...(boundedAbove(series, feeders, m) ? { atLatest: true } : {}),
      };
    });
}

/** The resources the loaded profile's rules and processes take in, which is what feeds the crew, none until the profile has been read. */
function feedersOf(
  reading: TopicReading<{
    rules?: { input?: string | null }[] | null;
    processes?: { inputs?: Record<string, unknown> | null }[] | null;
  }>,
): ReadonlySet<string> {
  const known = reading.state === "observed" || reading.state === "held";
  if (!known) return NO_FEEDERS;
  return new Set([
    ...(reading.value.rules ?? []).flatMap((r) => (r.input ? [r.input] : [])),
    ...(reading.value.processes ?? []).flatMap((p) =>
      Object.keys(p.inputs ?? {}),
    ),
  ]);
}

/** The name the game shows for each resource the loaded profile lists, none until the profile has been read. */
function namesOf(
  reading: TopicReading<{
    resources?: Record<string, { displayName?: string | null }> | null;
  }>,
): ReadonlyMap<string, string> {
  const known = reading.state === "observed" || reading.state === "held";
  return new Map(
    known
      ? Object.entries(reading.value.resources ?? {}).flatMap(([name, def]) =>
          def.displayName ? [[name, def.displayName] as const] : [],
        )
      : [],
  );
}

/** The resources the loaded profile declares as supplies, none until the profile has been read. */
function suppliesOf(
  reading: TopicReading<{
    resources?: Record<string, { isSupply?: boolean | null }> | null;
  }>,
): ReadonlySet<string> {
  const known = reading.state === "observed" || reading.state === "held";
  return new Set(
    known
      ? Object.entries(reading.value.resources ?? {}).flatMap(([name, def]) =>
          def.isSupply === true ? [name] : [],
        )
      : [],
  );
}

/**
 * The Supplies section of planning mode's pane: each supply Kerbalism tracks
 * for the craft in the editor, with what is left at the end of the plan and
 * whether it is stable through it or the time it first runs dry, and a last row for the moment the crew is
 * lost when a supply that kills runs out.
 */
export function SuppliesSection() {
  const series = usePlanningResources();
  const profile = useTelemetry("kerbalism.profile");
  const supplyNames = suppliesOf(profile);
  const names = namesOf(profile);
  const feeders = feedersOf(profile);
  const plan = useTelemetry("kerbalism.editorPlan");
  const inFlight =
    (plan.state === "observed" || plan.state === "held") &&
    plan.value.scene === "flight";
  const supplies = series ? supplyRows(series, supplyNames) : [];
  const lost = series ? crewLostAt(series, feeders) : undefined;
  const rows = lost ? [...supplies, lost] : supplies;
  const marks = series ? crewMarks(series, feeders) : [];
  if (rows.length === 0 && marks.length === 0)
    return <EmptyState>No supplies predicted</EmptyState>;
  return (
    <Stack>
      {rows.length > 0 ? (
        <DataTable
          caption="Supplies through the predicted flight"
          rowKey={(r) => r.resource}
          rows={rows}
          columns={[
            {
              key: "resource",
              header: "Resource",
              rowHeader: true,
              render: (r) => names.get(r.resource) ?? r.resource,
            },
            {
              key: "left",
              header: "Left at end",
              align: "end",
              render: (r) =>
                r.resource === CREW_LOST
                  ? ""
                  : r.unknown && !r.endKnown
                    ? r.unknownAfter === undefined
                      ? "Not known"
                      : `Not known after ${span(r.unknownAfter)}`
                    : r.endBetween &&
                      /* Two ends that print the same figure, such as 0 and 0.00, are one figure. */
                      Number(fmtAmt(r.endBetween[0])) !==
                        Number(fmtAmt(r.endBetween[1]))
                    ? `${fmtAmt(r.endBetween[0])} to ${fmtAmt(r.endBetween[1])} of ${fmtAmt(r.capacity)} ${unitOf(r.resource)}`
                    : `${fmtAmt(r.endBetween?.[0] ?? r.end)} of ${fmtAmt(r.capacity)} ${unitOf(r.resource)}`,
            },
            {
              key: "runsOut",
              header: "Viability",
              align: "end",
              render: (r) =>
                r.unknown && r.runsOutAt === undefined ? (
                  "Not known"
                ) : r.atLatest && r.runsOutAt !== undefined ? (
                  `${span(r.runsOutLatestAt ?? r.runsOutAt)} at the latest`
                ) : r.emptyFromStart ? (
                  NULL_DISPLAY
                ) : r.runsOutAt === undefined ? (
                  "Stable"
                ) : r.runsOutLatestAt === undefined ||
                  sameSecond(r.runsOutLatestAt, r.runsOutAt) ? (
                  `${from(r)}${span(r.runsOutAt)}${r.orLater ? " or later" : ""}${r.projected ? ", projected" : ""}`
                ) : (
                  <>
                    {from(r)}
                    <Band min={value("s", r.runsOutAt)} max={value("s", r.runsOutLatestAt)} />
                  </>
                ),
            },
          ]}
        />
      ) : null}
      {marks.length > 0 ? (
        <DataTable
          caption={
            inFlight
              ? "Crew through the predicted flight"
              : "Crew through the predicted flight, taken as an average"
          }
          rowKey={(r) => `${r.label}@${r.at}`}
          rows={marks}
          columns={[
            {
              key: "mark",
              header: inFlight ? "Crew" : "Crew (average)",
              rowHeader: true,
              render: (r) => r.label,
            },
            {
              key: "at",
              header: "After the flight starts",
              align: "end",
              render: (r) =>
                r.atLatest
                  ? `${span(r.latestAt ?? r.at)} at the latest`
                  : moment(r.at, r.latestAt),
            },
          ]}
        />
      ) : null}
    </Stack>
  );
}
