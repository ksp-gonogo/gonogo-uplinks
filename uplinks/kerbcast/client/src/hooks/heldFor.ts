/** The least wall time between two instants kept, in milliseconds. */
const SPACING_MS = 250;

interface Instant {
  ut: number;
  atMs: number;
}

export interface HeldFor {
  /**
   * Takes in the capture time now and returns how long, in wall milliseconds,
   * a frame that may be shown now has been held, given the latest capture time
   * that may be shown. For a frame from before the first call it is the time
   * since that call plus what the warp rate gives for the rest.
   */
  read(now: { ut: number; atMs: number; warpRate: number; edgeUt: number }): number;
}

/**
 * How long the delay holds a frame, by the wall clock. The game's own seconds
 * do not say: it runs slower than its warp rate under load, and not at all
 * while paused, so each capture time is kept with the moment it was reached.
 */
export function createHeldFor(): HeldFor {
  let instants: Instant[] = [];

  return {
    read({ ut, atMs, warpRate, edgeUt }) {
      /* A capture time that went back is another flight, or the clock being corrected. */
      instants = instants.filter((i) => i.ut <= ut);
      const last = instants.at(-1);
      if (!last || (ut > last.ut && atMs - last.atMs >= SPACING_MS)) {
        instants.push({ ut, atMs });
      }

      if (edgeUt >= ut) return 0;
      const next = instants.findIndex((i) => i.ut > edgeUt);
      /* Every instant kept is one that may be shown: the edge is just behind now. */
      if (next === -1) return atMs - (instants.at(-1)?.atMs ?? atMs);
      if (next === 0) {
        const first = instants[0];
        return atMs - first.atMs + ((first.ut - edgeUt) / (warpRate || 1)) * 1000;
      }

      const before = instants[next - 1];
      const after = instants[next];
      const share = (edgeUt - before.ut) / (after.ut - before.ut);
      instants = instants.slice(next - 1);
      return atMs - (before.atMs + share * (after.atMs - before.atMs));
    },
  };
}
