import { useRef } from "react";

/**
 * Whether the link of the craft `vesselId` has read up since that craft was
 * last switched to. `up` is whether it does now. Useful for telling a link not
 * yet settled after a switch from one that is then lost. Used by the camera
 * feed.
 */
export function useLinkHeardSince(vesselId: string | undefined, up: boolean): boolean {
  const ref = useRef({ vesselId, heard: false });
  if (vesselId !== undefined && ref.current.vesselId !== vesselId) {
    ref.current = { vesselId, heard: false };
  }
  if (up) ref.current.heard = true;
  return ref.current.heard;
}
