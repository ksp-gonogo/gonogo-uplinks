import type { TopicPayload, Value } from "@ksp-gonogo/sitrep-sdk";
import { value } from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf } from "@ksp-gonogo/ui-kit";
import { processesByModifier, wearRates } from "./ecosystem.js";

type Resources = TopicPayload<"vessel.resources">;
type LifeSupport = TopicPayload<"kerbalism.lifesupport">;
type Profile = TopicPayload<"kerbalism.profile">;

/** Which end of `[0, capacity]` a moving level is heading for. */
export type ResourceBoundary = "floor" | "ceiling";

/**
 * The UT one level would leave the range it can occupy at, on the rate that was
 * measured.
 *
 * ## Why the model publishes this rather than clamping
 *
 * The level used to be clamped into `[0, capacity]` and the model went on
 * answering, which put a tank at zero on a craft whose last observation saw it
 * full, for as long as the horizon allowed. A clamp is not a withdrawal: it is
 * a confident positive claim, and at a readout it is indistinguishable from an
 * observation of an empty tank. The clamp was symmetric, so a positive net rate
 * did the same thing at the other end and reported a full one.
 *
 * The model stops at the crossing instead, and hands the crossed level back at
 * its last observed value. That withdrawal is honest and it is also silent,
 * which is why the moment itself is published: a consumer holding one can say
 * "empty by about UT X, modelled" where otherwise it could only show a level
 * that had quietly stopped moving.
 *
 * ## Why a UT, and why this vocabulary rather than a new one
 *
 * It is a time, and `Value<"ut">` is the spelling the reckoning vocabulary
 * already has for an absolute moment (`Reckoning.atUt` is one). A duration
 * would be the same fact measured from the frame, so it would have to be
 * recomputed every frame and would need a second anchor stated beside it to
 * mean anything at all. This one is a fact about the observation and does not
 * move as the view time does.
 *
 * It sits on its own entry point rather than on the model's answer for exactly
 * that reason: it is not a function of `reckonUt`, so a caller needs no frame to
 * ask for it, and it is still there on the frames where the model has withdrawn
 * and has no answer to hang it off.
 *
 * `boundary` names the end of the range rather than the condition, because the
 * two ends are one rule. Zero is not a special number here: a consumer renders
 * `"floor"` as empty and `"ceiling"` as full, and nothing upstream of that has
 * to know which of them a given craft is heading for.
 */
export interface ResourceBoundaryCrossing {
  readonly resource: string;
  readonly boundary: ResourceBoundary;
  readonly atUt: Value<"ut">;
}

/** A net rate that holds from `fromUt` until the next segment starts. */
interface RateSegment {
  readonly fromUt: number;
  readonly perSecond: number;
}

/** One level the rates actually move, with the boundary it is heading for. */
interface MovingLevel {
  readonly name: string;
  readonly current: number;
  readonly capacity: number;
  /** The rate over time: the measured one, then one more per process that stops. */
  readonly segments: readonly RateSegment[];
  readonly boundary: ResourceBoundary;
  /** The UT it reaches that boundary at, or infinity when it never does. */
  readonly crossesAtUt: number;
}

/** A running part's process, as the rates it adds to each resource it touches. */
interface RunningProcess {
  readonly inputs: ReadonlySet<string>;
  readonly contribution: ReadonlyMap<string, number>;
}

/**
 * The processes whose rates are part of the measured ones: running, not broken,
 * with a recipe in the profile. A process contributes capacity times its live
 * modifier product times (output - input) to each resource its recipe names,
 * the same sum the ledger shows.
 */
function runningProcesses(
  lifeSupport: LifeSupport,
  profile: Profile | undefined,
): RunningProcess[] {
  const byModifier = processesByModifier(profile);
  const out: RunningProcess[] = [];
  for (const entry of lifeSupport.processes ?? []) {
    if (entry.broken === true || entry.running !== true) continue;
    const def = entry.resource ? byModifier.get(entry.resource) : undefined;
    const capacity = magnitudeOf(entry.capacity);
    if (!def || capacity === null || capacity <= 0) continue;
    const scale = capacity * (magnitudeOf(entry.envModifier) ?? 1);
    const contribution = new Map<string, number>();
    for (const [name, rate] of Object.entries(def.outputs ?? {})) {
      contribution.set(name, (magnitudeOf(rate) ?? 0) * scale);
    }
    for (const [name, rate] of Object.entries(def.inputs ?? {})) {
      contribution.set(
        name,
        (contribution.get(name) ?? 0) - (magnitudeOf(rate) ?? 0) * scale,
      );
    }
    out.push({ inputs: new Set(Object.keys(def.inputs ?? {})), contribution });
  }
  return out;
}

function levelAt(
  current: number,
  segments: readonly RateSegment[],
  ut: number,
): number {
  let level = current;
  segments.forEach((segment, i) => {
    const end = Math.min(ut, segments[i + 1]?.fromUt ?? ut);
    if (end > segment.fromUt)
      level += segment.perSecond * (end - segment.fromUt);
  });
  return level;
}

/** The first UT a level carried along its segments reaches an end of its range, and which end. */
function firstCrossing(
  current: number,
  capacity: number,
  segments: readonly RateSegment[],
): { atUt: number; boundary: ResourceBoundary } | null {
  let level = current;
  for (let i = 0; i < segments.length; i++) {
    const { fromUt, perSecond } = segments[i];
    const duration =
      (segments[i + 1]?.fromUt ?? Number.POSITIVE_INFINITY) - fromUt;
    if (perSecond < 0 && level + perSecond * duration <= 0) {
      return { atUt: fromUt + level / -perSecond, boundary: "floor" };
    }
    if (perSecond > 0 && level + perSecond * duration >= capacity) {
      return {
        atUt: fromUt + (capacity - level) / perSecond,
        boundary: "ceiling",
      };
    }
    level += perSecond * duration;
  }
  return null;
}

/**
 * Which levels move, and when each one runs out of range.
 *
 * A rate for a resource this vessel does not carry moves nothing, and neither
 * does a measured zero: a key present with 0 is Kerbalism's real statement that
 * the resource is in balance, so the honest answer for it is the observation
 * unchanged rather than a claim that arithmetic happened. A level whose amount
 * or capacity cannot be read is dropped here as well, so the model never names
 * a path it then declines to move.
 *
 * ## A process stops when its input runs out
 *
 * The measured rates are sums over the running processes, so a level that
 * empties while it is the input of one cannot go on feeding it. At the first
 * instant such a level reaches zero, every running process that consumes it
 * stops: its contribution comes off each resource it touched and the rate of
 * each of those changes from that instant. That can empty a second level, which
 * stops further processes, and so on. A level already empty at the observation
 * is left alone, because its measured rates already show the stall.
 */
function movingLevels(
  observed: Resources,
  lifeSupport: LifeSupport,
  rates: NonNullable<LifeSupport["rates"]>,
  profile: Profile | undefined,
  asOfUt: number,
): MovingLevel[] {
  interface Tracked {
    current: number;
    capacity: number;
    segments: RateSegment[];
  }
  const tracked = new Map<string, Tracked>();
  const measured = new Map<string, number>();
  for (const name of Object.keys(rates).sort()) {
    const amount = observed.resources[name];
    const perSecond = magnitudeOf(rates[name]);
    if (!amount || perSecond === null) continue;
    const current = magnitudeOf(amount.current);
    const capacity = magnitudeOf(amount.max);
    if (current === null || capacity === null) continue;
    measured.set(name, perSecond);
    tracked.set(name, {
      current,
      capacity,
      segments: [{ fromUt: asOfUt, perSecond }],
    });
  }

  const running = runningProcesses(lifeSupport, profile);
  const alive = new Set(running);
  const rate = new Map(measured);
  while (alive.size > 0) {
    let stopsAt = Number.POSITIVE_INFINITY;
    let emptied: string | null = null;
    for (const [name, level] of tracked) {
      if (
        level.current <= 0 ||
        !running.some((p) => alive.has(p) && p.inputs.has(name))
      ) {
        continue;
      }
      const crossing = firstCrossing(
        level.current,
        level.capacity,
        level.segments,
      );
      if (crossing?.boundary === "floor" && crossing.atUt < stopsAt) {
        stopsAt = crossing.atUt;
        emptied = name;
      }
    }
    if (emptied === null) break;
    for (const process of running) {
      if (!alive.has(process) || !process.inputs.has(emptied)) continue;
      alive.delete(process);
      for (const [name, contributed] of process.contribution) {
        const level = tracked.get(name);
        if (!level) continue;
        const next = (rate.get(name) ?? 0) - contributed;
        rate.set(name, next);
        const last = level.segments[level.segments.length - 1];
        if (last.fromUt === stopsAt) {
          level.segments[level.segments.length - 1] = {
            fromUt: stopsAt,
            perSecond: next,
          };
        } else {
          level.segments.push({ fromUt: stopsAt, perSecond: next });
        }
      }
    }
  }

  const moving: MovingLevel[] = [];
  for (const [name, level] of tracked) {
    if (level.segments.every((segment) => segment.perSecond === 0)) continue;
    const crossing = firstCrossing(
      level.current,
      level.capacity,
      level.segments,
    );
    const lastRate = level.segments[level.segments.length - 1].perSecond;
    moving.push({
      name,
      current: level.current,
      capacity: level.capacity,
      segments: level.segments,
      boundary: crossing?.boundary ?? (lastRate < 0 ? "floor" : "ceiling"),
      crossesAtUt: crossing?.atUt ?? Number.POSITIVE_INFINITY,
    });
  }
  return moving;
}

/**
 * Kerbalism's measured rates plus the declared drain of each running wear
 * gauge, which its own map omits.
 *
 * A measured rate for the same name wins, so the day the mod captures the
 * pseudo-resources this stops being consulted for them without an edit here.
 */
function ratesWithWear(
  lifeSupport: LifeSupport,
  profile: Profile | undefined,
): NonNullable<LifeSupport["rates"]> | null {
  const wear = wearRates({ profile, lifeSupport });
  const names = Object.keys(wear);
  if (lifeSupport.rates == null && names.length === 0) return null;
  const merged: NonNullable<LifeSupport["rates"]> = {};
  for (const name of names) merged[name] = value("units/s", wear[name]);
  return { ...merged, ...lifeSupport.rates };
}

/**
 * When each moving level leaves the range it can occupy, for a consumer that
 * wants to say when. See {@link ResourceBoundaryCrossing}.
 *
 * Empty rather than a throw for every absence the model itself declines on: no
 * observation, no ledger, no rates, and no stamp to anchor the moment to.
 */
export function resourceBoundaryCrossings(
  observed: Resources | null,
  lifeSupport: LifeSupport | null | undefined,
  profile?: Profile,
): readonly ResourceBoundaryCrossing[] {
  if (observed == null || lifeSupport == null) return [];
  const rates = ratesWithWear(lifeSupport, profile);
  if (rates === null) return [];
  const asOfUt = magnitudeOf(lifeSupport.asOfKerbalismUt);
  if (asOfUt === null) return [];
  return movingLevels(observed, lifeSupport, rates, profile, asOfUt)
    .filter(({ crossesAtUt }) => Number.isFinite(crossesAtUt))
    .map(({ name, boundary, crossesAtUt }) => ({
      resource: name,
      boundary,
      atUt: value("ut", crossesAtUt),
    }));
}
