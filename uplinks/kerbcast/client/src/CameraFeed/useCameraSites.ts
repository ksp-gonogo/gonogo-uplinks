import type { TopicPayload } from "@ksp-gonogo/sitrep-sdk";
import { useLatestValue } from "@ksp-gonogo/sitrep-sdk";
import { useMemo, useRef } from "react";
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
