import { getUplinkHandle, logger } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useState } from "react";
import type { KerbcastDataSource } from "../KerbcastDataSource.js";

const log = logger.tag("kerbcast:source-generation");

/**
 * A number that goes up when camera `flightId`'s picture starts again from
 * another instant on a withheld frame. Useful as part of the delay's reset
 * epoch, since the delay hears no stamp for such a frame. A restart on a dated
 * frame leaves it alone: the delay reads that stamp itself and drops only what
 * it held from before. Used by the camera feed's delayed stream.
 */
export function useRestartGeneration(flightId: number | null): number {
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    if (flightId === null) return;
    const source = getUplinkHandle<KerbcastDataSource>("kerbcast");
    return source?.onRestart?.(flightId, (datesFrame) => {
      if (datesFrame) {
        log.info(`restart read from its frame stamp (flight ${flightId})`, {
          flightId,
        });
        return;
      }
      log.info(`source generation bump: restart (flight ${flightId})`, {
        source: "restart",
        flightId,
      });
      setGeneration((n) => n + 1);
    });
  }, [flightId]);
  return generation;
}
