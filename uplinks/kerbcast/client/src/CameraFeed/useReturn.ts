import { useCallback, useRef } from "react";
import type { FrameInstant } from "../drawnRuns.js";
import { releaseEdge } from "./historyFrame.js";

/** What took a camera's picture away: the link, the craft's power, or its record having run out. */
export type LossCause = "link" | "power" | "record";

interface Held {
  flightId: number | null;
  /** The causes in force at any time since the picture was last taken away; empty while there is nothing to wait for. */
  causes: Set<LossCause>;
  /** None of them is in force now. */
  over: boolean;
  /** The instant of the reading that says each cause is not in force, where it has one. */
  heardUt: Partial<Record<LossCause, number>>;
  /** The game instant the last cause ended, or `null` while one is in force or that instant is not known yet. */
  returnedUt: number | null;
  /** The flown craft's own link reading gave that instant, which holds for each of its cameras. */
  craftWide: boolean;
  /** The game's timeline when the picture was taken away, and when that ended. */
  lostTimeline: number | undefined;
  returnedTimeline: number | undefined;
}

/** Answers whether a frame is one from after a loss. */
export interface Return {
  /**
   * How a frame dated `instant` stands to the last loss of the link or the
   * power: `new` when it is from the return or later, or nothing was lost,
   * `old` when it is from before. One from a timeline a load has abandoned is
   * `old` whether or not anything was lost. With
   * no `instant`, the instant of the newest stamp released to this screen,
   * `releasedUt`, decides: `old` until that has reached the return, then
   * `undated`, as the video may still trail it.
   */
  age(instant: FrameInstant | null, releasedUt: number | undefined): FrameAge;
  /** Whether there has been a loss with no picture from after it on screen yet. */
  awaited(): boolean;
  /** A picture from after the loss is on screen, so there is nothing left to wait for. */
  met(): void;
}

export type FrameAge = "new" | "old" | "undated";

/** Dates the return once every cause is over and an instant for each is known. */
function dateReturn(held: Held): void {
  if (!held.over || held.causes.size === 0 || held.returnedUt !== null || held.flightId === null) return;
  const edge = releaseEdge(held.flightId);
  const ends = [...held.causes].map((cause) => held.heardUt[cause] ?? edge?.ut);
  /* A craft just heard from again may have no instant to show yet, and no frame counts until it has. */
  if (ends.includes(-Infinity)) return;
  /* With no clock at all nothing is delayed, so there is no instant to hold a frame against. */
  held.returnedUt = Math.max(...ends.map((ut) => ut ?? -Infinity));
  held.craftWide = held.causes.has("link") && held.heardUt.link !== undefined;
  held.returnedTimeline = edge?.timeline;
}

/**
 * Follows a camera through the loss of its link or its craft's power and holds
 * the game instant that ended. `causes` are the ones in force now and
 * `heardUt` the instant of the reading that says each is not, where it has
 * one; without it the instant this screen shows stands in. Useful for keeping
 * static up until a picture from after the return is on screen. Used by the
 * camera feed.
 */
export function useReturn(
  flightId: number | null,
  causes: readonly LossCause[],
  heardUt: Partial<Record<LossCause, number>>,
): Return {
  const ref = useRef<Held>({
    flightId,
    causes: new Set(),
    over: true,
    heardUt: {},
    returnedUt: null,
    craftWide: false,
    lostTimeline: undefined,
    returnedTimeline: undefined,
  });
  const held = ref.current;
  if (held.flightId !== flightId) {
    held.flightId = flightId;
    if (!held.craftWide || held.returnedUt === null || heardUt.link === undefined) {
      held.causes = new Set();
      held.returnedUt = null;
    }
  }
  if (causes.length > 0) {
    /* A loss after a return already met starts a new count; one before it is met adds to the old. */
    if (held.causes.size === 0 && flightId !== null) {
      held.lostTimeline = releaseEdge(flightId)?.timeline;
    }
    for (const cause of causes) held.causes.add(cause);
    held.returnedUt = null;
  }
  held.over = causes.length === 0;
  held.heardUt = heardUt;
  dateReturn(held);

  const age = useCallback((instant: FrameInstant | null, releasedUt: number | undefined) => {
    dateReturn(ref.current);
    if (instant?.current === false) return "old";
    const { flightId: id, returnedUt, lostTimeline, returnedTimeline, causes: lost } = ref.current;
    if (id === null || lost.size === 0) return "new";
    if (returnedUt === null) return "old";
    const edge = releaseEdge(id);
    const loadedSince = (timeline: number | undefined) =>
      timeline !== undefined && edge?.timeline !== undefined && edge.timeline !== timeline;
    const from = (ut: number) =>
      /* A load after the return makes it an instant of a game that no longer happened. */
      (loadedSince(returnedTimeline) || ut >= returnedUt) &&
      /* A picture held since before a load reads later than the instant now shown. */
      (!loadedSince(lostTimeline) || edge === undefined || ut <= edge.ut + edge.margin);
    if (instant) return from(instant.ut) ? "new" : "old";
    return releasedUt !== undefined && from(releasedUt) ? "undated" : "old";
  }, []);
  const met = useCallback(() => {
    ref.current.causes = new Set();
    ref.current.returnedUt = null;
  }, []);
  const awaited = useCallback(() => ref.current.causes.size > 0, []);
  return { age, awaited, met };
}
