import type { TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import { useLatestValue, useViewClockOptional } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useMemo, useRef, useState } from "react";
import type { KerbcastCameraSite } from "../__generated__/contract.js";

/**
 * The sites command cameras can stand at with their delay home, from
 * `kerbcast.cameraSites`. A site no longer listed keeps its last entry, since
 * pictures sent from it before it went are still on their way. `undefined`
 * until the first list arrives. Used by the camera feed widget.
 */
export function useCameraSites(): readonly KerbcastCameraSite[] | undefined {
  const listed = useLatestValue<TopicPayload<"kerbcast.cameraSites">>("kerbcast.cameraSites");
  const known = useRef(new Map<string, KerbcastCameraSite>());
  return useMemo(() => {
    if (!listed) return undefined;
    for (const site of listed) known.current.set(site.siteKey, site);
    return [...known.current.values()];
  }, [listed]);
}

/** Real milliseconds between looks at a loss or a return still on its way. */
const ARRIVAL_CHECK_MS = 500;

/**
 * The game's present on this screen, read again twice a second while any of
 * `sites` has lost its path to home, now or before. Useful for showing a lost
 * link one delay after the craft lost it, though nothing else arrives by then.
 * Used by the camera feed widget. `undefined` with no view clock mounted.
 */
export function useNowForLosses(
  sites: readonly KerbcastCameraSite[] | undefined,
): number | undefined {
  const clock = useViewClockOptional();
  /* Kept as state, never read from the clock while drawing: React may throw away the effects of a draw in which no
     state changed and still remember what they were given, so a link read back then would never clear its static. */
  const [now, setNow] = useState(() => clock?.utNowEstimate());
  const anyLost = sites?.some((site) => site.lostUt != null) ?? false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new list of sites is a reason to look again
  useEffect(() => {
    const look = () => setNow(clock?.utNowEstimate());
    look();
    if (!anyLost) return;
    const timer = setInterval(look, ARRIVAL_CHECK_MS);
    return () => clearInterval(timer);
  }, [clock, anyLost, sites]);
  return clock && now;
}
