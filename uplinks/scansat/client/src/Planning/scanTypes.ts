/**
 * One scan type a plan step can wait for: the step kind it is registered as,
 * the SCANsat type bit it reads on the wire, and the words the operator reads.
 */
export interface ScanStepType {
  /** The id of the step kind. */
  kind: string;
  /** SCANsat's bit for the type, as in the `scansat.coverage.<body>.<bit>` Topics. */
  bit: number;
  /** The step's name on its card and in Add step. */
  name: string;
  /** The type as a noun, for the figures under the card. */
  noun: string;
}

/** The scan types the mod publishes coverage for, one step kind each. */
export const SCAN_STEP_TYPES: readonly ScanStepType[] = [
  {
    kind: "scansat.scan.altimetry-low",
    bit: 1,
    name: "Scan low-resolution altimetry",
    noun: "low-resolution altimetry",
  },
  {
    kind: "scansat.scan.altimetry-high",
    bit: 2,
    name: "Scan high-resolution altimetry",
    noun: "high-resolution altimetry",
  },
  {
    kind: "scansat.scan.biome",
    bit: 8,
    name: "Scan biomes",
    noun: "biome",
  },
  {
    kind: "scansat.scan.anomaly",
    bit: 16,
    name: "Scan anomalies",
    noun: "anomaly",
  },
  {
    kind: "scansat.scan.resource-low",
    bit: 128,
    name: "Scan low-resolution resources",
    noun: "low-resolution resource",
  },
  {
    kind: "scansat.scan.resource-high",
    bit: 256,
    name: "Scan high-resolution resources",
    noun: "high-resolution resource",
  },
];

/** Every scan type SCANsat keeps coverage for, by its bit, as a noun: the types a plan step waits for and the three it does not. */
export const COVERAGE_TYPES: readonly { bit: number; noun: string }[] = [
  ...SCAN_STEP_TYPES.map(({ bit, noun }) => ({ bit, noun })),
  { bit: 4, noun: "low-resolution visual" },
  { bit: 32, noun: "anomaly detail" },
  { bit: 64, noun: "high-resolution visual" },
].sort((x, y) => x.bit - y.bit);

export const SCAN_STEP_KINDS: readonly string[] = SCAN_STEP_TYPES.map(
  (t) => t.kind,
);

export const scanTypeOfKind = (kind: string): ScanStepType | undefined =>
  SCAN_STEP_TYPES.find((t) => t.kind === kind);
