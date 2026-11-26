/** One scanner as the badge reads it: the heights it takes data between, whether it is switched on and whether it has the light it needs. */
export interface BadgeScanner {
  /** Lowest height above sea level the scanner takes data at, in metres. */
  minAlt: number;
  /** Highest height above sea level the scanner takes data at, in metres. */
  maxAlt: number;
  /** False for a scanner that is switched off. Absent where a plan flies the craft with its scanners on. */
  scanning?: boolean;
  /** True where the plan does not know whether the scanner is on, which is neither on nor off. */
  unknown?: true;
  /** True where the scanner has the light it needs (a scanner that needs none is lit), false where it needs daylight and the craft is in the dark. Absent where that is not known. */
  lit?: boolean;
}

/** What the badge says. The tones are Badge tones. */
export interface ScanBadgeVerdict {
  label: string;
  tone: "go" | "caution" | "neutral";
}

/** The labels the badge can show, so a caller and a test name them once. */
export const SCAN_BADGE = {
  imaging: "IMAGING",
  tooLow: "TOO LOW",
  tooHigh: "TOO HIGH",
  outOfRange: "OUT OF RANGE",
  off: "SCANNERS OFF",
  noLight: "NO LIGHT",
  lightUnknown: "LIGHT UNKNOWN",
  notKnown: "NOT KNOWN",
} as const;

/** `IMAGING 2 OF 3`: the count only where some of the working scanners are not. */
const imagingOf = (working: number, total: number): string =>
  working === total
    ? SCAN_BADGE.imaging
    : `${SCAN_BADGE.imaging} ${working} OF ${total}`;

/**
 * The verdict for the craft's scanners at a height, or `null` where the badge
 * has nothing true to say: no scanner on the craft, or no height known.
 *
 * Only a scanner that is switched on counts, and one the plan does not know the
 * state of is neither on nor off: with none known to be on it reads NOT KNOWN,
 * and it is never counted as working. Of those on, one is working when the
 * height is inside its range and its light is known to be there. With none
 * working the badge names why: every one below its range, every one above it, a
 * mix of both, the light, or that the light of a scanner in range is not known.
 * A scanner whose light is not known is never counted as working.
 */
export function scanBadge(
  scanners: readonly BadgeScanner[],
  altitude: number | undefined,
): ScanBadgeVerdict | null {
  if (scanners.length === 0 || altitude === undefined) return null;
  const notKnown = scanners.filter((s) => s.unknown).length;
  const on = scanners.filter((s) => s.scanning !== false && !s.unknown);
  if (on.length === 0)
    return notKnown > 0
      ? { label: SCAN_BADGE.notKnown, tone: "neutral" }
      : { label: SCAN_BADGE.off, tone: "neutral" };

  let working = 0;
  let below = 0;
  let above = 0;
  let dark = 0;
  let unknown = 0;
  for (const s of on) {
    if (altitude < s.minAlt) below++;
    else if (altitude > s.maxAlt) above++;
    else if (s.lit === false) dark++;
    else if (s.lit === undefined) unknown++;
    else working++;
  }
  if (working > 0)
    return { label: imagingOf(working, on.length + notKnown), tone: "go" };
  if (unknown > 0)
    return { label: SCAN_BADGE.lightUnknown, tone: "neutral" };
  if (dark > 0 && below === 0 && above === 0)
    return { label: SCAN_BADGE.noLight, tone: "neutral" };
  if (above === 0 && below > 0)
    return { label: SCAN_BADGE.tooLow, tone: "caution" };
  if (below === 0 && above > 0)
    return { label: SCAN_BADGE.tooHigh, tone: "caution" };
  return { label: SCAN_BADGE.outOfRange, tone: "caution" };
}

/**
 * Whether a scanner has the light it needs, or `undefined` where that is not
 * known. A scanner that needs no light, or a craft whose SCANsat daylight
 * check is off, is lit. Otherwise the craft is lit when the ground point under
 * it is on the sun's side of the body, the half-body test SCANsat itself makes.
 */
export function lightFor(
  requireLight: boolean,
  daylightCheck: boolean,
  litNow: boolean | undefined,
): boolean | undefined {
  if (!requireLight || !daylightCheck) return true;
  return litNow;
}

/** One sample of a run of the plan: where the craft is, at an instant. */
export interface RunPoint {
  ut: number;
  latitude: number;
  longitude: number;
}

/** A run of the plan with the weight it carries: the share of the plan's trials that flew it. */
export interface WeightedRun {
  weight: number;
  samples: readonly RunPoint[];
}

/**
 * Where the plan's heaviest run has the craft at an instant, from the two
 * samples either side of it, or `undefined` where the run does not span it.
 * Longitude takes the short way round the world.
 */
export function positionAt(
  runs: readonly WeightedRun[],
  ut: number,
): { latitude: number; longitude: number } | undefined {
  if (!Number.isFinite(ut)) return undefined;
  const main = runs.reduce<WeightedRun | undefined>(
    (best, run) => (!best || run.weight > best.weight ? run : best),
    undefined,
  );
  const samples = main?.samples ?? [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1] as RunPoint;
    const b = samples[i] as RunPoint;
    if (ut < a.ut || ut > b.ut) continue;
    const t = b.ut === a.ut ? 0 : (ut - a.ut) / (b.ut - a.ut);
    const dLon = ((((b.longitude - a.longitude) % 360) + 540) % 360) - 180;
    return {
      latitude: a.latitude + (b.latitude - a.latitude) * t,
      longitude: a.longitude + dLon * t,
    };
  }
  return undefined;
}
