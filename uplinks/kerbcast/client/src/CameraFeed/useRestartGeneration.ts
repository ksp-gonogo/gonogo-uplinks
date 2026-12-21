import { getUplinkHandle, logger } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useState } from "react";
import type { KerbcastDataSource } from "../KerbcastDataSource.js";

const log = logger.tag("kerbcast:source-generation");

/**
 * A number that goes up each time camera `flightId`'s picture starts again
 * from another instant, as its frame stamps' restart counter changes. Useful
 * as part of the delay's reset epoch, since a restarted camera's frames may
 * step back in time. Used by the camera feed's delayed stream.
 */
export function useRestartGeneration(flightId: number | null): number {
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    if (flightId === null) return;
    const source = getUplinkHandle<KerbcastDataSource>("kerbcast");
    return source?.onRestart?.(flightId, () => {
      log.info(`source generation bump: restart (flight ${flightId})`, {
        source: "restart",
        flightId,
      });
      setGeneration((n) => n + 1);
    });
  }, [flightId]);
  return generation;
}
