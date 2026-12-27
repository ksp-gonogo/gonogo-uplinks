import { useEffect, useState } from "react";

/** A camera's picture has settled once it has run this long with no stop, in milliseconds. */
export const SETTLED_AFTER_CLEAN_MS = 5_000;

/** A picture that has not settled this long after its first frame is taken as settled, in milliseconds. */
export const SETTLED_AT_LATEST_MS = 90_000;

/** A single stop this long is not a picture settling, even before the first one, in milliseconds. */
export const STUCK_AFTER_MS = 90_000;

/**
 * Whether the camera's picture is still settling: from its selection until it
 * has run {@link SETTLED_AFTER_CLEAN_MS} without a stop, or until
 * {@link SETTLED_AT_LATEST_MS} after its first frame. A stop lasting
 * {@link STUCK_AFTER_MS} ends it too, until frames arrive. `shown` is whether a
 * picture has been on screen, and going back to `false` starts over; `stopped`
 * is whether frames are not arriving at this moment. While `absent`, meaning
 * the picture is known not to be there, neither {@link SETTLED_AT_LATEST_MS} nor
 * {@link STUCK_AFTER_MS} is counted, and the picture settles again afterwards.
 * Used by the camera feed to leave a picture's first stops unnamed.
 */
export function useSettling(
  flightId: number | null,
  shown: boolean,
  stopped: boolean,
  absent: boolean,
): boolean {
  const [settled, setSettled] = useState<number | null>(null);
  if ((!shown || absent) && settled !== null) setSettled(null);

  useEffect(() => {
    if (!shown || absent || flightId === null) return;
    const timer = setTimeout(() => setSettled(flightId), SETTLED_AT_LATEST_MS);
    return () => clearTimeout(timer);
  }, [shown, absent, flightId]);

  useEffect(() => {
    if (!shown || stopped || absent || flightId === null) return;
    const timer = setTimeout(() => setSettled(flightId), SETTLED_AFTER_CLEAN_MS);
    return () => clearTimeout(timer);
  }, [shown, stopped, absent, flightId]);

  const [stuck, setStuck] = useState<number | null>(null);
  if ((!stopped || absent) && stuck !== null) setStuck(null);
  useEffect(() => {
    if (!stopped || absent || flightId === null) return;
    const timer = setTimeout(() => setStuck(flightId), STUCK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [stopped, absent, flightId]);

  return !(stopped && stuck === flightId) && (!shown || settled !== flightId);
}
