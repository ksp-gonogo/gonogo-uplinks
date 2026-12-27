import type { KerbcastClient } from "@ksp-gonogo/kerbcast";
import { useEffect, useLayoutEffect, useState } from "react";
import { STALLED_AFTER_MS } from "./useFeedSignal.js";

/* Kerbcast calls a picture stalled after this long without a frame. */
const KERBCAST_STALL_MS = 500;

/* A source is attached before Kerbcast's next drawn frame reports it stalled. One not reported within this long already has its picture. */
const STALL_REPORT_MS = 100;

/** What is known of the selected camera's first picture. */
export interface FirstPicture {
  /** It was selected less than {@link STALLED_AFTER_MS} ago, or `undecoded` holds. */
  awaiting: boolean;
  /** Its video has attached and no frame of it has been decoded yet. */
  undecoded: boolean;
}

/**
 * Whether the selected camera has yet to show a picture. Kerbcast reports a
 * camera as stalled as its video attaches, or from earlier video it still holds
 * from the last time it was shown, although there is no picture to have gone
 * stale. A stall that begins sooner than {@link KERBCAST_STALL_MS} after the
 * video attached can only be for want of a first frame, and it lasts until
 * that frame. Used by the camera feed to hold back its stale badges and its
 * no-video label, and to draw static until the first picture.
 */
export function useAwaitingFirstPicture(
  client: KerbcastClient | undefined,
  flightId: number | null,
): FirstPicture {
  const [undecoded, setUndecoded] = useState(false);
  const [justSelected, setJustSelected] = useState(false);

  useLayoutEffect(() => {
    if (flightId === null) return;
    setJustSelected(true);
    const timer = setTimeout(() => setJustSelected(false), STALLED_AFTER_MS);
    return () => clearTimeout(timer);
  }, [flightId]);

  useEffect(() => {
    setUndecoded(false);
    if (!client || flightId === null) return;
    const camera = client.camera(flightId);
    let attachedAt: number | null = null;
    let unreported: ReturnType<typeof setTimeout> | undefined;
    const attached = (hasSource: boolean) => {
      clearTimeout(unreported);
      attachedAt = hasSource ? performance.now() : null;
      setUndecoded(hasSource);
      if (hasSource) {
        unreported = setTimeout(() => setUndecoded(false), STALL_REPORT_MS);
      }
    };
    const offSource = camera.on("source", attached);
    /* One source replaced by another reports only a new output. */
    const offStream = camera.on("stream", () => attached(camera.hasSource));
    const offStall = camera.on("stall", (stalled) => {
      clearTimeout(unreported);
      setUndecoded(
        stalled && attachedAt !== null && performance.now() - attachedAt < KERBCAST_STALL_MS,
      );
    });
    return () => {
      clearTimeout(unreported);
      offSource();
      offStream();
      offStall();
    };
  }, [client, flightId]);

  return { awaiting: undecoded || justSelected, undecoded };
}
