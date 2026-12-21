import type { UndrawnReason } from "./historyFrame";

/** The history fields a Kerbcast frame stamp may carry (sidecar 1.13 and later); every one is optional. */
export interface FrameStampHistoryFields {
  fromRecord?: boolean;
  undrawnReason?: string;
  restartCounter?: number;
}

const REASONS: Record<string, UndrawnReason> = {
  noRecord: "no-record",
  nearTerrain: "near-terrain",
  inAtmosphere: "in-atmosphere",
  partAbsent: "part-absent",
  noLightSpeed: "no-light-speed",
  withheld: "withheld",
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
