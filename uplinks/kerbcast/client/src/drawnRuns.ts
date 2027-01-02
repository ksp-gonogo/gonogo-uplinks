/* Consecutive stamps that agree on whether their frame has a picture, by RTP timestamp: a few numbers however long
   the signal delay holds the video back, where one entry a frame would not be. */
interface Run {
  from: number;
  to: number;
  drawn: boolean;
}

const MAX_RUNS = 256;

/* One a frame, as a picture held still and one that moves on are told apart only frame by frame. Eighteen minutes at
   60 a second; a frame older than that is one that cannot be identified. */
const MAX_INSTANTS = 65_536;

/** The game instant a stamped frame shows, and whether that is on the timeline of the camera's newest stamp. */
export interface FrameInstant {
  ut: number;
  current: boolean;
}

/* RTP timestamps are 32 bits and wrap, so their order is read from the signed difference. */
const notBefore = (a: number, b: number) => ((a - b) | 0) >= 0;

/** Whether each stamped frame of each camera has a picture, on one connection. */
export class DrawnRuns {
  private readonly runs = new Map<number, Run[]>();

  /* Each camera's dated frames by RTP timestamp, oldest first, and the capture timeline of the newest. */
  private readonly instants = new Map<number, Map<number, { ut: number; timeline: number }>>();
  private readonly newestTimeline = new Map<number, number>();

  /** The first timestamp stamped since each camera was last put on a track. */
  private readonly since = new Map<number, number | null>();

  /* Cameras put on a track that no stamp has been heard for since, and whether this connection stamps at all. */
  private readonly unheard = new Set<number>();
  private stamping = false;

  /** A stamp for `flightId` has arrived, whether or not it is noted. */
  heard(flightId: number): void {
    this.stamping = true;
    this.unheard.delete(flightId);
  }

  /**
   * Whether nothing has been stamped for this camera since it was put on a track, on a connection that stamps: what
   * the track presents until then is not known to be this camera's.
   */
  awaiting(flightId: number): boolean {
    return this.stamping && this.unheard.has(flightId);
  }

  /**
   * Forgets what was stamped for a camera that has been put on a track, whose
   * timestamps carry on from whatever was on it before.
   */
  rebound(flightId: number): void {
    this.runs.delete(flightId);
    this.instants.delete(flightId);
    this.since.set(flightId, null);
    this.unheard.add(flightId);
  }

  note(flightId: number, rtpTimestamp: number, drawn: boolean): void {
    const since = this.since.get(flightId);
    if (since === null) this.since.set(flightId, rtpTimestamp);
    /* Half the 32-bit range on, the comparison below would read backwards. */
    else if (since !== undefined && !notBefore(rtpTimestamp, since)) this.since.delete(flightId);

    const runs = this.runs.get(flightId) ?? [];
    const last = runs.at(-1);
    if (last?.drawn === drawn && notBefore(rtpTimestamp, last.to)) last.to = rtpTimestamp;
    else runs.push({ from: rtpTimestamp, to: rtpTimestamp, drawn });
    if (runs.length > MAX_RUNS) runs.shift();
    this.runs.set(flightId, runs);
  }

  /** Notes the instant the frame carrying `rtpTimestamp` shows, on capture timeline `timeline`. */
  date(flightId: number, rtpTimestamp: number, ut: number, timeline: number): void {
    const dated = this.instants.get(flightId) ?? new Map<number, { ut: number; timeline: number }>();
    this.instants.set(flightId, dated);
    this.newestTimeline.set(flightId, timeline);
    /* Set again rather than over, so a timestamp that has wrapped round is the newest. */
    dated.delete(rtpTimestamp);
    dated.set(rtpTimestamp, { ut, timeline });
    if (dated.size > MAX_INSTANTS) dated.delete(dated.keys().next().value as number);
  }

  /** The instant that frame shows, or `null` when no stamp dates it. */
  instant(flightId: number, rtpTimestamp: number): FrameInstant | null {
    const at = this.instants.get(flightId)?.get(rtpTimestamp);
    return at ? { ut: at.ut, current: at.timeline === this.newestTimeline.get(flightId) } : null;
  }

  /** Whether a stamp has dated any frame of camera `flightId` on this connection. */
  dates(flightId: number): boolean {
    return this.newestTimeline.has(flightId);
  }

  /** `null` when no stamp covers that frame; `false` for one from before the camera was on its track. */
  drawn(flightId: number, rtpTimestamp: number): boolean | null {
    const since = this.since.get(flightId);
    if (since != null && !notBefore(rtpTimestamp, since)) return false;
    /* The latest first: a rebound track starts its own timestamps, which may overlap an older run. */
    for (const run of [...(this.runs.get(flightId) ?? [])].reverse()) {
      if (notBefore(rtpTimestamp, run.from) && notBefore(run.to, rtpTimestamp)) return run.drawn;
    }
    return null;
  }

  clear(): void {
    this.runs.clear();
    this.instants.clear();
    this.newestTimeline.clear();
    this.since.clear();
    this.unheard.clear();
    this.stamping = false;
  }
}
