import type { PlanStepSpan } from "@ksp-gonogo/sitrep-sdk";
import { scanTypeOfKind } from "./scanTypes.js";

/** A stretch of the plan in which a scan step has the craft's scanners on, and the SCANsat type bit that step is for. */
export interface ScanSpan {
  fromUt: number;
  toUt: number;
  bit: number;
}

/** The stretches of a plan that are scan steps. Empty where the plan states no steps or has no scan step, which is where it claims no scanning. */
export function scanSpansOf(steps: readonly PlanStepSpan[] | undefined): ScanSpan[] {
  return (steps ?? []).flatMap((s) => {
    const type = scanTypeOfKind(s.kind);
    return type ? [{ fromUt: s.fromUt, toUt: s.toUt, bit: type.bit }] : [];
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

/** The scanners that take in at least one of the scan types the stretches are for. */
export function scannersForSpans<T extends { types: number }>(
  scanners: readonly T[],
  spans: readonly ScanSpan[],
): T[] {
  const bits = spans.reduce((all, s) => all | s.bit, 0);
  return scanners.filter((s) => (s.types & bits) !== 0);
}
