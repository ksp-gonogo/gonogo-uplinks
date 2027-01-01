/** A stretch of one camera's frames seen from one site, from its first frame until the next run's. */
export interface SiteRun {
  /** The game time of the run's first frame. */
  fromUt: number;
  /** The site's own key, as Kerbcast stamps it on the frame. */
  siteKey: string;
  /** The game time of the run's last frame; without it, the run is taken to last until the next one's first. */
  toUt?: number;
}

const MAX_RUNS = 64;

/**
 * Where each camera's frames were seen from, by the game time they show, as
 * their stamps say. Useful for a camera network, whose site changes while the
 * frames of the one before are still held. Used by the Kerbcast data source.
 */
export class SiteRuns {
  private readonly cameras = new Map<number, { run: number; sites: SiteRun[] }>();

  /**
   * Notes the site of the frame showing `ut`. `run` is the capture run the
   * stamp belongs to; a new one forgets the sites of the last, whose game times
   * may not follow on. A stamp that names no site leaves the last one standing.
   */
  note(flightId: number, ut: number, run: number, siteKey: string | null | undefined): void {
    if (!siteKey) return;
    const camera = this.cameras.get(flightId);
    if (!camera || camera.run !== run) {
      this.cameras.set(flightId, { run, sites: [{ fromUt: ut, siteKey }] });
      return;
    }
    const last = camera.sites.at(-1);
    if (last?.siteKey === siteKey) {
      last.toUt = ut;
      return;
    }
    camera.sites.push({ fromUt: ut, siteKey });
    if (camera.sites.length > MAX_RUNS) camera.sites.shift();
  }

  /** The capture run the newest stamp of camera `flightId` belongs to; `undefined` when no stamp has named a site. */
  runOf(flightId: number): number | undefined {
    return this.cameras.get(flightId)?.run;
  }

  /** The runs of camera `flightId`, oldest first; empty when no stamp has named a site. */
  of(flightId: number): readonly SiteRun[] {
    return this.cameras.get(flightId)?.sites ?? [];
  }

  clear(): void {
    this.cameras.clear();
  }
}

/**
 * The craft each command camera's frames are aimed at, by the game time they
 * show, as their stamps say. Useful for reading the subject of a picture that
 * is held back by signal delay. Used by the Kerbcast data source.
 */
export class SubjectRuns {
  private readonly runs = new SiteRuns();

  /** Notes the subject of the frame showing `ut`, on the same rule as {@link SiteRuns.note}. */
  note(flightId: number, ut: number, run: number, subject: number | undefined): void {
    this.runs.note(flightId, ut, run, subject === undefined ? undefined : String(subject));
  }

  /** The `Vessel.persistentId` the frames showing `ut` are aimed at, 0 for none; the newest with no `ut`. `undefined` when no stamp says. */
  at(flightId: number, ut: number | undefined): number | undefined {
    const runs = this.runs.of(flightId);
    const run = ut === undefined ? runs.at(-1) : runs.filter((r) => r.fromUt <= ut).at(-1);
    return run === undefined ? undefined : Number(run.siteKey);
  }

  clear(): void {
    this.runs.clear();
  }
}
