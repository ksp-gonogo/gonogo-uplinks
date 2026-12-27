import { useEffect, useRef, useState } from "react";
import { WAITING_LABEL_AFTER_SECONDS } from "./feedFault.js";

/** Whether a tile's camera has gone with the craft it is on, and whether the tile says anything about it yet. */
export interface CameraAway {
  /** Another craft is flown, and the camera has left the list or stopped sending. */
  away: boolean;
  /** It went, or came back, less than {@link WAITING_LABEL_AFTER_SECONDS} ago. */
  recent: boolean;
}

interface Move {
  flightId: number | null;
  away: boolean;
  /** Counts the camera going and coming back, so each starts its own wait. */
  moves: number;
}

/**
 * Follows a camera that stops with its craft when another craft is flown, and
 * starts again with it. `listed` is whether Kerbcast lists it, `ended` whether
 * its part is destroyed, and `noFrames` whether no more are to be expected
 * although it is listed. Only a camera seen on the craft being flown is
 * followed. Useful for drawing static the moment an old feed stops, with no
 * words until the wait has earned them. Used by the camera feed.
 */
export function useCameraAway(
  flightId: number | null,
  listed: boolean,
  ended: boolean,
  noFrames: boolean,
  flown: { vesselId: string; cameraIds: readonly number[] } | undefined,
): CameraAway {
  /* The craft each camera was last seen flown on. */
  const flownOn = useRef(new Map<number, string>());
  for (const id of flown?.cameraIds ?? []) flownOn.current.set(id, flown?.vesselId ?? "");
  const craft = flightId === null ? undefined : flownOn.current.get(flightId);
  /* With no craft flown for a moment, as through a load, a camera left behind is still left behind. Reading it as back would start its wait again and drop its words. */
  const wasLeft = useRef(new Set<number>());
  if (flightId !== null && craft !== undefined && flown !== undefined) {
    /* A part dropped from the craft being flown has not been left: the craft flown is the same one. */
    if (flown.vesselId !== craft && !flown.cameraIds.includes(flightId)) wasLeft.current.add(flightId);
    else wasLeft.current.delete(flightId);
  }
  const left = flightId !== null && wasLeft.current.has(flightId);
  const away = left && !ended && (noFrames || !listed);

  const [move, setMove] = useState<Move>({ flightId, away: false, moves: 0 });
  const [waitedOut, setWaitedOut] = useState(0);
  const same = move.flightId === flightId;
  if (!same || move.away !== away) {
    setMove({ flightId, away, moves: same || away ? move.moves + 1 : move.moves });
    if (!same && !away) setWaitedOut(move.moves);
  }
  useEffect(() => {
    if (move.moves === 0) return;
    const timer = setTimeout(
      () => setWaitedOut(move.moves),
      WAITING_LABEL_AFTER_SECONDS * 1000,
    );
    return () => clearTimeout(timer);
  }, [move.moves]);

  return { away, recent: move.moves !== waitedOut };
}
