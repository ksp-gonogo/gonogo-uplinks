/** What one camera was told to watch, and since when its frames have shown it. */
interface Sighting {
  craft: number;
  seen?: { run: number; fromUt: number };
}

/**
 * Whether each camera's frames have shown the craft it was told to watch, since
 * it was told. Useful for telling a craft that has gone out of sight from one
 * the camera has yet to find, on any tile, including one opened later. Used by
 * the Kerbcast data source.
 */
export class WatchedSightings {
  private readonly cameras = new Map<number, Sighting>();
  private readonly runs = new Map<number, number>();

  /** Notes what camera `flightId` is told to watch; a different craft, or none named, forgets what was seen. */
  watch(flightId: number, craft: number | undefined): void {
    if (craft === undefined) this.cameras.delete(flightId);
    else if (this.cameras.get(flightId)?.craft !== craft) this.cameras.set(flightId, { craft });
  }

  /**
   * Notes a frame showing game time `ut` of capture run `run`, aimed at
   * `subject`. `placeholder` is the stamp's own word that it has no position for
   * its subject yet, so that frame does not show it.
   */
  note(flightId: number, ut: number, run: number, subject: number | undefined, placeholder: boolean): void {
    this.runs.set(flightId, run);
    const camera = this.cameras.get(flightId);
    if (!camera || placeholder || subject !== camera.craft) return;
    if (camera.seen?.run !== run) camera.seen = { run, fromUt: ut };
  }

  /** Whether the watched craft had been shown by game time `ut`, or at all with no `ut`, in the current capture run. */
  had(flightId: number, ut: number | undefined): boolean {
    const seen = this.cameras.get(flightId)?.seen;
    if (!seen || seen.run !== this.runs.get(flightId)) return false;
    return ut === undefined || ut >= seen.fromUt;
  }

  /** Forgets what was seen, and keeps what each camera was told to watch. */
  forgetSeen(): void {
    for (const camera of this.cameras.values()) camera.seen = undefined;
    this.runs.clear();
  }
}
