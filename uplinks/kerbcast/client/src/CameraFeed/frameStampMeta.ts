import type { CrewLocation } from "@ksp-gonogo/kerbcast";
import type { UndrawnReason } from "./historyFrame.js";

/**
 * The history fields a Kerbcast frame stamp may carry (sidecar 1.13 and later);
 * every one is optional. `still` comes only from a Kerbcast that sends crew
 * stills. `crewLocation` is where the kerbal was at the instant shown, and is
 * absent where Kerbcast gives it in the camera list alone.
 */
export interface FrameStampHistoryFields {
  fromRecord?: boolean;
  undrawnReason?: string;
  restartCounter?: number;
  still?: boolean;
  crewLocation?: CrewLocation;
}

const REASONS: Record<string, UndrawnReason> = {
  noRecord: "no-record",
  nearTerrain: "near-terrain",
  inAtmosphere: "in-atmosphere",
  partAbsent: "part-absent",
  noLightSpeed: "no-light-speed",
  withheld: "withheld",
  notSeated: "not-seated",
  noStill: "no-still",
};

/** The reason a stamp gives for a black frame, `null` when the frame has a picture; a value this screen does not know reads as `unknown`. */
export function undrawnOf(stamp: FrameStampHistoryFields): UndrawnReason | null {
  const reason = stamp.undrawnReason;
  if (reason == null) return null;
  return REASONS[reason] ?? "unknown";
}

/**
 * Whether a stamp dates its frame. A withheld frame carries the game's present
 * rather than the instant shown, so it must never date, release or move the
 * view clock.
 */
export function stampDatesFrame(stamp: FrameStampHistoryFields): boolean {
  return stamp.undrawnReason !== "withheld";
}

/**
 * Follows the capture timeline of each camera. Kerbcast starts a new capture
 * epoch for every change of scene as well as every load, and only a load takes
 * the game's time back. Useful for keeping the frames a screen holds through a
 * change of scene and dropping them for a load. Used by the Kerbcast data
 * source as each frame stamp arrives.
 */
export class CaptureTimelines {
  private readonly cameras = new Map<number, { timeline: number; epoch: number; newestUt: number }>();

  /**
   * The timeline `stamp` of `flightId` is on, named by the capture epoch it
   * began in. A new epoch begins one only when the stamp is from before the
   * newest instant stamped so far. A withheld stamp dates no frame, so it
   * stays on the timeline before it.
   */
  note(
    flightId: number,
    stamp: FrameStampHistoryFields & { captureUt: number; captureEpoch: number },
  ): number {
    const { captureUt: ut, captureEpoch: epoch } = stamp;
    const camera = this.cameras.get(flightId);
    if (!stampDatesFrame(stamp)) return camera?.timeline ?? epoch;
    if (!camera || (epoch !== camera.epoch && ut < camera.newestUt)) {
      this.cameras.set(flightId, { timeline: epoch, epoch, newestUt: ut });
      return epoch;
    }
    camera.epoch = epoch;
    camera.newestUt = Math.max(camera.newestUt, ut);
    return camera.timeline;
  }

  forget(): void {
    this.cameras.clear();
  }
}

/**
 * The run of frames a stamp dates: one number that changes with either the
 * capture timeline or the restart counter. The delay drops what it holds from
 * the old run as it reads the first stamp of a new one, so nothing that arrives
 * after that stamp is thrown away with it. A feed's first stamp starts no new
 * run, whatever its counter.
 */
export function stampRun(stamp: FrameStampHistoryFields, timeline: number): number {
  return timeline + (stamp.restartCounter ?? 0) * 2 ** 32;
}

/**
 * Follows one restart counter per camera. Any change is a restart, a drop
 * included, since the counter returns to 0 when the camera lock is taken or
 * released. The first value seen for a camera is not a restart.
 */
export class RestartCounters {
  private readonly last = new Map<number, number>();

  /** Records `stamp`'s counter for `flightId` and returns whether it changed. Absent means 0. */
  note(flightId: number, stamp: FrameStampHistoryFields): boolean {
    const counter = stamp.restartCounter ?? 0;
    const before = this.last.get(flightId);
    this.last.set(flightId, counter);
    return before !== undefined && before !== counter;
  }

  forget(flightId?: number): void {
    if (flightId === undefined) this.last.clear();
    else this.last.delete(flightId);
  }
}

/**
 * Follows the newest present picture stamped for each camera, to tell which
 * record frames the frames a screen already holds still cover. Useful for
 * playing the held frames on while Kerbcast has drawn no record picture yet.
 * Used by the Kerbcast data source as each frame stamp arrives.
 */
export class HeldPresent {
  private readonly newest = new Map<number, { ut: number; timeline: number; run: number }>();

  /**
   * Whether `stamp` is a record frame with no picture, of an instant before the
   * newest present picture of `flightId` on the same capture `timeline`. A caller
   * that passes such a stamp on would have the delay drop the pictures it
   * holds. A withheld record frame never counts, and neither does one after a
   * load. A black frame of the present, such as the ones sent for a part that
   * has just gone, leaves what is held covered unless it starts a new timeline
   * or restart count.
   */
  covers(
    flightId: number,
    stamp: FrameStampHistoryFields & { captureUt: number },
    timeline: number,
  ): boolean {
    const held = this.newest.get(flightId);
    if (!stamp.fromRecord) {
      const run = stampRun(stamp, timeline);
      if (undrawnOf(stamp) === null) {
        this.newest.set(flightId, { ut: stamp.captureUt, timeline, run });
      } else if (held && held.run !== run) this.newest.delete(flightId);
      return false;
    }
    if (!held) return false;
    const waiting =
      undrawnOf(stamp) !== null &&
      stampDatesFrame(stamp) &&
      timeline === held.timeline &&
      stamp.captureUt < held.ut;
    if (!waiting) this.newest.delete(flightId);
    return waiting;
  }

  forget(): void {
    this.newest.clear();
  }
}
