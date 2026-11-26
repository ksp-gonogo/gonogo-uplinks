import type { PlanDevice, PlanStepSpan } from "@ksp-gonogo/sitrep-sdk";
import { scanTypeOfKind } from "./scanTypes.js";

/** A stretch of the plan in which a scan step has the craft's scanners on, and the SCANsat type bit that step is for. */
export interface ScanSpan {
  fromUt: number;
  toUt: number;
  bit: number;
  /** True where the flight could not state when the step was met. */
  unknown?: true;
}

/** The stretches of a plan that are scan steps. Empty where the plan states no steps or has no scan step, which is where it claims no scanning. */
export function scanSpansOf(
  steps: readonly PlanStepSpan[] | undefined,
): ScanSpan[] {
  return (steps ?? []).flatMap((s) => {
    const type = scanTypeOfKind(s.kind);
    return type
      ? [
          {
            fromUt: s.fromUt,
            toUt: s.toUt,
            bit: type.bit,
            ...(s.unknown ? { unknown: true as const } : {}),
          },
        ]
      : [];
  });
}

/** The scan stretch that holds an instant, ends included, or `undefined` outside every one. */
export function scanSpanAt(spans: readonly ScanSpan[], ut: number): ScanSpan | undefined {
  return spans.find((s) => ut >= s.fromUt && ut <= s.toUt);
}

/** Only the samples of a track that fall inside a scan stretch. */
export function withinScanSpans<T extends { ut: number }>(
  samples: readonly T[],
  spans: readonly ScanSpan[],
): T[] {
  return samples.filter((s) => scanSpanAt(spans, s.ut) !== undefined);
}

/** A stretch of game time. */
export interface Stretch {
  fromUt: number;
  toUt: number;
}

/**
 * The stretches a run has a device on, or `undefined` where the run states no
 * such device, which says nothing about whether it is on. A device whose state
 * stops being known has no stretch after that moment.
 */
export function deviceOnSpans(
  devices: readonly PlanDevice[] | undefined,
  id: string,
): readonly Stretch[] | undefined {
  return devices?.find((d) => d.id === id)?.on;
}

/** What a run says of a device at an instant: on, off, not known, or `undefined` where the run states no such device. */
export function deviceStateAt(
  devices: readonly PlanDevice[] | undefined,
  id: string,
  ut: number,
): "on" | "off" | "unknown" | undefined {
  const device = devices?.find((d) => d.id === id);
  if (!device) return undefined;
  if (device.unknownFromUt !== undefined && ut >= device.unknownFromUt)
    return "unknown";
  return device.on.some((s) => ut >= s.fromUt && ut <= s.toUt) ? "on" : "off";
}

/** Only the samples of a track that fall inside one of the stretches. */
export function withinStretches<T extends { ut: number }>(
  samples: readonly T[],
  stretches: readonly Stretch[],
): T[] {
  return samples.filter((s) =>
    stretches.some((t) => s.ut >= t.fromUt && s.ut <= t.toUt),
  );
}

/**
 * What one scanner claims of each run: the run's samples inside that run's own
 * scan steps for a type the scanner takes in, and over the stretches that run
 * has the scanner's device on. A run that never reaches a scan step claims
 * nothing. A run that states no such device is taken to have the scanner on
 * through the step, and a device not known from a moment claims nothing after
 * it.
 *
 * What the run's steps do not state is `maybe`, and is no claim: the samples
 * inside a scan step whose stretch the flight could not state, or the whole
 * track of a run that states no steps. It is not the same as a run that never
 * scans.
 */
export function claimedRuns<
  S extends { ut: number },
  R extends {
    weight: number;
    samples: readonly S[];
    steps?: readonly PlanStepSpan[];
    devices?: readonly PlanDevice[];
  },
>(
  runs: readonly R[],
  types: number,
  device: string | undefined,
): { weight: number; samples: S[]; maybe: S[] }[] {
  return runs.map((run) => {
    if (!run.steps)
      return { weight: run.weight, samples: [], maybe: [...run.samples] };
    const spans = scanSpansOf(run.steps).filter((s) => (s.bit & types) !== 0);
    const stated = spans.filter((s) => !s.unknown);
    const inSteps = withinScanSpans(run.samples, stated);
    const on = device ? deviceOnSpans(run.devices, device) : undefined;
    return {
      weight: run.weight,
      samples: on ? withinStretches(inSteps, on) : inSteps,
      maybe: withinScanSpans(
        run.samples,
        spans.filter((s) => s.unknown),
      ),
    };
  });
}
