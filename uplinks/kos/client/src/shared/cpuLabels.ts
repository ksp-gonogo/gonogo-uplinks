import type { KosProcessorInfo } from "../__generated__/contract.js";

/**
 * The picker label for each processor, in list order. A CPU shows its name-tag
 * if it has one, else its part name (e.g. "Probe Core"), else a bare
 * "CPU <coreId>". When two CPUs would otherwise read identically (typically
 * untagged copies of the same part), each gets a " (n)" suffix so they stay
 * tellable apart.
 */
export function cpuPickerLabels(
  processors: readonly KosProcessorInfo[],
): string[] {
  const base = processors.map((p) => p.tag ?? p.partName ?? `CPU ${p.coreId}`);
  const totals = new Map<string, number>();
  for (const label of base) totals.set(label, (totals.get(label) ?? 0) + 1);
  const seen = new Map<string, number>();
  return base.map((label) => {
    if ((totals.get(label) ?? 0) <= 1) return label;
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    return `${label} (${n})`;
  });
}
