import { logger } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useRef, useState } from "react";

const log = logger.tag("kerbcast:source-generation");

/** How far back the capture clock may step within one epoch before it counts as a new timeline, in game seconds. */
const BACKWARD_JUMP_SECONDS = 1;

/**
 * A number that goes up whenever the frames of one camera start a new capture
 * timeline, which is when the game's time goes back: a load, a revert or a
 * relaunch. A new capture epoch whose time is at or past the last one is a
 * change of scene and leaves the number alone, so the frames already held are
 * still shown. Within one epoch a step back of up to a second is ignored. The
 * first capture time seen for a camera starts no new timeline. Each bump, and
 * an epoch that came with that first time, is logged under the
 * `kerbcast:source-generation` tag with the epoch and capture time. Useful as
 * the delay's reset epoch. Used by the camera feed's delayed stream.
 */
export function useSourceGeneration(
  flightId: number | null,
  captureUt: number | null,
  epoch: number,
): number {
  const [generation, setGeneration] = useState(0);

  const lastUt = useRef<number | null>(null);
  const lastFlight = useRef(flightId);
  useEffect(() => {
    if (lastFlight.current === flightId) return;
    lastFlight.current = flightId;
    lastUt.current = null;
  }, [flightId]);

  const lastEpoch = useRef(epoch);
  useEffect(() => {
    /* A new epoch is judged by its time, so one that comes with none waits for it. */
    if (captureUt === null) return;
    const last = lastUt.current;
    const previous = lastEpoch.current;
    lastUt.current = captureUt;
    lastEpoch.current = epoch;
    const newEpoch = previous !== epoch;
    if (last === null) {
      if (newEpoch) {
        log.info(
          `source generation ignored: first clock epoch (epoch ${previous} to ${epoch}, capture ut ${captureUt})`,
          { flightId, previous, epoch, captureUt },
        );
      }
      return;
    }
    if (captureUt >= last - (newEpoch ? 0 : BACKWARD_JUMP_SECONDS)) return;
    const source = newEpoch ? "epoch" : "capture-time-backwards";
    log.info(
      `source generation bump: ${source} (epoch ${epoch}, capture ut ${last} to ${captureUt})`,
      { source, flightId, epoch, captureUt, last },
    );
    setGeneration((n) => n + 1);
  }, [epoch, captureUt]);

  return generation;
}
