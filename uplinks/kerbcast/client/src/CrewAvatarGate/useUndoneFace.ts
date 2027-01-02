import type { KerbcastClient } from "@ksp-gonogo/kerbcast";
import { getUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useState } from "react";
import { useFrameReleased, useUndonePicture } from "../CameraFeed/historyFrame.js";
import { PICTURE_TRAILS_STAMPS_MS, type PresentedMetadata } from "../CameraFeed/useFirstPicture.js";
import type { KerbcastDataSource } from "../KerbcastDataSource.js";

type FrameCallbackVideo = Omit<
  HTMLVideoElement,
  "requestVideoFrameCallback" | "cancelVideoFrameCallback"
> & {
  requestVideoFrameCallback?: (
    callback: (now: number, metadata: PresentedMetadata) => void,
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

/**
 * Whether the face a `<video>` inside `wrap` has on screen is from before a
 * load took the game back, so it is of a game that no longer happened. It
 * holds until that element presents a frame of the game as it is now. A frame
 * no stamp can date counts {@link PICTURE_TRAILS_STAMPS_MS} after it. Used by
 * the crew face, which draws the kerbal's initial meanwhile.
 */
export function useUndoneFace(
  client: KerbcastClient,
  flightId: number,
  wrap: HTMLElement | null,
): boolean {
  const undone = useUndonePicture(flightId);
  const released = useFrameReleased(flightId);
  /* How many of this camera's loads have been followed by a frame on this element. */
  const [met, setMet] = useState({ flightId, count: 0 });
  const waiting = undone > (met.flightId === flightId ? met.count : 0);

  /* Until a stamp of the loaded game is due, the element can only present frames from before it. */
  const due = waiting && released;
  useEffect(() => {
    if (!due) return;
    const video = wrap?.querySelector("video") as FrameCallbackVideo | null | undefined;
    if (!video) return;
    const ds = getUplinkHandle<KerbcastDataSource>("kerbcast");
    const meet = () => setMet({ flightId, count: undone });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let callback: number | undefined;
    const trail = () => {
      timer ??= setTimeout(meet, PICTURE_TRAILS_STAMPS_MS);
    };
    const watch = () => {
      callback = video.requestVideoFrameCallback?.((_now, metadata) => {
        const rtp = metadata.rtpTimestamp ?? sourceRtp(client, flightId, video, metadata);
        const instant = rtp === null ? null : ds?.frameInstant(flightId, rtp);
        if (instant?.current) {
          meet();
          return;
        }
        if (instant) {
          clearTimeout(timer);
          timer = undefined;
        } else trail();
        watch();
      });
    };
    if (video.requestVideoFrameCallback) watch();
    else trail();
    return () => {
      clearTimeout(timer);
      if (callback !== undefined) video.cancelVideoFrameCallback?.(callback);
    };
  }, [due, client, flightId, undone, wrap]);

  return waiting;
}

/* Kerbcast draws the video through a canvas in some browsers, whose frames have no RTP timestamp; only the handle can name the source frame. */
function sourceRtp(
  client: KerbcastClient,
  flightId: number,
  video: FrameCallbackVideo,
  metadata: PresentedMetadata,
): number | null {
  const handle = client.camera(flightId) as unknown as {
    _displayedSourceFrame?(
      video: FrameCallbackVideo,
      metadata: object,
    ): { rtpTimestamp: number | null } | null;
  };
  return handle._displayedSourceFrame?.(video, metadata)?.rtpTimestamp ?? null;
}
