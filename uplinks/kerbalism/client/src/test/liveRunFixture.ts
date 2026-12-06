import type { RelayedRun } from "@ksp-gonogo/sitrep-sdk/testing";
import { installRecordedLiveRun } from "@ksp-gonogo/sitrep-sdk/testing";

/** One resource aboard over a run, as the amounts at its samples. */
export interface RunResource {
  /** Units aboard at each sample, in the order of the run's sample times. */
  current: readonly number[];
  /** Units the craft could hold, the same at every sample. */
  max: number;
}

/** What a flown run is made of for these tests: when it starts, its samples, and what it holds for each resource. */
export interface RunSpec {
  startUt: number;
  /** Seconds from the start of each sample. */
  at: readonly number[];
  resources: Readonly<Record<string, RunResource>>;
  /** The resources that reach none along the run, and when, in seconds from the start. */
  empties?: Readonly<Record<string, number>>;
  /** The resources that fill along the run, and when, in seconds from the start. */
  fulls?: Readonly<Record<string, number>>;
}

/**
 * The run the app relays, for a craft holding the resources in `spec` and
 * circling a body at a fixed height. Its orbit is a placeholder: these tests
 * read the resource columns and the events a run states, and nothing of the
 * craft's path.
 */
export function relayedRunOf(spec: RunSpec): RelayedRun {
  const names = Object.keys(spec.resources);
  const n = spec.at.length;
  const flat = (v: number) => Array.from({ length: n }, () => v);
  const endUt = spec.startUt + (spec.at[n - 1] ?? 0);
  return {
    generation: 1,
    startUt: spec.startUt,
    endUt,
    endReason: "one orbit ahead",
    gaps: [],
    terminal: false,
    delay: { notKnown: "" },
    columns: {
      t: [...spec.at],
      body: flat(1),
      altitudeAsl: flat(100_000),
      orbitalSpeed: flat(2_200),
      sma: flat(700_000),
      ecc: flat(0),
      inc: flat(0),
      lan: flat(0),
      argPe: flat(0),
      meanAnomalyAtEpoch: flat(0),
      mu: flat(3.5316e12),
      resources: {
        names,
        current: names.map((name) => [...spec.resources[name].current]),
        max: names.map((name) => flat(spec.resources[name].max)),
      },
    },
    stores: {
      t: [...spec.at],
      names,
      amounts: names.map((name) => [...spec.resources[name].current]),
    },
    events: [
      ...Object.entries(spec.empties ?? {}).map(([resource, t]) => ({
        kind: "resource-empty" as const,
        ut: spec.startUt + t,
        resource,
      })),
      ...Object.entries(spec.fulls ?? {}).map(([resource, t]) => ({
        kind: "resource-full" as const,
        ut: spec.startUt + t,
        resource,
      })),
    ].sort((a, b) => a.ut - b.ut),
    regime: { depth: 70_000, throttle: 0, resting: false },
    steps: {},
  };
}

/** Makes the run of `spec` the run the store reads, and returns the function that takes it away. */
export function installRunOf(spec: RunSpec): () => void {
  return installRecordedLiveRun(relayedRunOf(spec));
}
