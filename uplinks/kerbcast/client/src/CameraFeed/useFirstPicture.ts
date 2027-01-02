import { logger } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useRef, useState } from "react";
import { WAITING_LABEL_AFTER_SECONDS } from "./feedFault.js";
import type { FrameAge } from "./useReturn.js";

/**
 * How long after a presented frame that cannot be identified the picture is
 * taken to be on screen, in milliseconds.
 */
export const PICTURE_TRAILS_STAMPS_MS = 700;

/** How often a `<video>` with no frame callback is looked at for a new frame. */
const FRAME_POLL_MS = 100;

/** Whether a camera has put a picture on screen since it was last without one by its nature. */
export interface PictureProgress {
  /** A drawn picture of this camera has been on screen since it was selected, the page loaded or the game reloaded. */
  shown: boolean;
  /** Since then, the frame on screen is one with no picture. */
  blank: boolean;
  /** The camera went away and no drawn picture of it has been on screen since. */
  again: boolean;
  /** One had been on screen when the link or the power was lost or the game went back, and none from after that has been since. */
  returning: boolean;
  /** There has been no such picture for {@link WAITING_LABEL_AFTER_SECONDS}, a loss of link or power not counted. */
  waited: boolean;
}

/** What identifies the frame a camera's `<video>` has on screen. */
export interface PresentedFrames {
  /** The element that holds the camera's `<video>`. */
  wrap: HTMLElement | null;
  /** Whether `video` is on this camera's stream and that stream is delivering, so that what it presents is this camera's. */
  ours(video: HTMLVideoElement): boolean;
  /** The RTP timestamp of the source frame behind a presented frame whose own metadata has none, or `null`. */
  sourceRtp(video: HTMLVideoElement, metadata: PresentedMetadata): number | null;
  /** Whether the stamp of the frame carrying `rtpTimestamp` says it has a picture; `null` when no stamp covers it. */
  drawn(rtpTimestamp: number): boolean | null;
  /** How the frame carrying `rtpTimestamp`, or one that carries none, stands to the last loss of link or power. */
  age(rtpTimestamp: number | null): FrameAge;
}

/** The part of `requestVideoFrameCallback` metadata read here. */
export interface PresentedMetadata {
  rtpTimestamp?: number;
  mediaTime?: number;
}

type FrameCallbackVideo = HTMLVideoElement & {
  getVideoPlaybackQuality?: () => { totalVideoFrames: number };
  requestVideoFrameCallback?: (
    callback: (now: number, metadata: PresentedMetadata) => void,
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

interface Progress {
  flightId: number | null;
  shown: boolean;
  undrawnFirst: boolean;
  /** Another camera was on the element before this one. */
  switched: boolean;
  again: boolean;
  returning: boolean;
  /** The value of `undone` this was last judged at. */
  undone: number;
}

/**
 * Follows a camera from its selection, or from a frame `withheld` while the
 * game rebuilds the craft, to its first drawn picture. `undrawn` is why the
 * released stamp's frame has no picture, or `null`; `ready` is whether the
 * video has a picture to present, and `released` whether a stamp of it has
 * been released, which is waited for after frames with no picture. The picture counts as shown only for a frame
 * of this camera presented since then: at once where its stamp says drawn,
 * {@link PICTURE_TRAILS_STAMPS_MS} after it where the frame cannot be
 * identified, and never where its stamp says undrawn. With no such frame it is
 * not shown, however long that lasts. A browser with no
 * `requestVideoFrameCallback` waits instead for the video's time or frame
 * count to move.
 *
 * On an element that held another camera, the first presented frame is passed
 * over, as it may still be the other camera's picture. A camera that is `away`
 * has not been shown, and `again` holds from then until it is.
 *
 * While `covered`, with the link or the craft's power lost, no picture is
 * shown, and what the video holds is from before the loss. After it the
 * picture counts only for a frame of the return or later, as `presented.age`
 * says, so an older one leaves the static up however long it lasts.
 *
 * A change of `undone` says the game has gone back to before the picture on
 * screen. It is taken off as at a loss, until a frame of the game as it is now
 * is presented.
 *
 * Once shown, `blank` follows the frame on screen: set by one whose stamp says
 * undrawn and cleared by one that says drawn. Where a frame cannot be
 * identified it is set while `undrawn` gives a reason, and cleared
 * {@link PICTURE_TRAILS_STAMPS_MS} after. Used by the camera feed to draw
 * static until the first picture and over any frame without one.
 */
export function useFirstPicture(
  flightId: number | null,
  undrawn: string | null,
  ready: boolean,
  released: boolean,
  presented: PresentedFrames,
  away: boolean,
  covered: boolean,
  undone: number,
): PictureProgress {
  const [held, setHeld] = useState<Progress>({
    flightId,
    shown: false,
    undrawnFirst: false,
    switched: false,
    again: false,
    returning: false,
    undone,
  });
  const changed = held.flightId !== flightId;
  const rebuilt = changed || undrawn === "withheld" || away;
  const restarted = rebuilt || covered || held.undone !== undone;
  const switched = held.switched || (changed && held.flightId !== null);
  const shown = !restarted && held.shown;
  const undrawnFirst = !shown && ((!restarted && held.undrawnFirst) || undrawn !== null);
  const again = away || (!changed && held.again && !shown);
  const returning = !rebuilt && !shown && (held.returning || held.shown);
  if (
    changed ||
    held.returning !== returning ||
    held.shown !== shown ||
    held.undrawnFirst !== undrawnFirst ||
    held.again !== again ||
    held.undone !== undone
  ) {
    setHeld({ flightId, shown, undrawnFirst, switched, again, returning, undone });
  }

  const frames = useRef(presented);
  frames.current = presented;
  const { wrap } = presented;
  const due =
    flightId !== null && !away && !covered && !shown && undrawn === null && ready && (released || !undrawnFirst);
  useEffect(() => {
    if (!due) return;
    const video = wrap?.querySelector("video") as FrameCallbackVideo | null | undefined;
    if (!video) return;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    let callback: number | undefined;
    const stopWaiting = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const show = (decidedBy: "frame" | "fallback" | "stamps", rtpTimestamp: number | null) => {
      done = true;
      stopWaiting();
      clearInterval(poll);
      logger.tag("kerbcast:history").debug("camera picture shown", {
        flightId,
        atMs: Math.round(performance.now()),
        rtpTimestamp,
        decidedBy,
      });
      setHeld((was) => ({ ...was, flightId, shown: true, undrawnFirst: false, again: false, returning: false }));
    };
    const wait = (afterMs: number, decidedBy: "fallback" | "stamps") => {
      timer ??= setTimeout(() => {
        timer = undefined;
        /* The element may have left this camera's stream while it was waited for. */
        if (frames.current.ours(video) && frames.current.age(null) !== "old") show(decidedBy, null);
      }, afterMs);
    };

    let passOver = switched;
    if (video.requestVideoFrameCallback) {
      const watch = () => {
        callback = video.requestVideoFrameCallback?.((_now, metadata) => {
          if (done) return;
          if (frames.current.ours(video) && passOver) passOver = false;
          else if (frames.current.ours(video)) {
            const rtp = metadata.rtpTimestamp ?? frames.current.sourceRtp(video, metadata);
            const drawn = rtp === null ? null : frames.current.drawn(rtp);
            const age = frames.current.age(rtp);
            if (drawn === true && age === "new") {
              show("frame", rtp);
              return;
            }
            /* A frame known to have no picture, or to be from before a loss or a load, holds the static however long the video lags. */
            if (drawn === false || age === "old") stopWaiting();
            else wait(PICTURE_TRAILS_STAMPS_MS, "fallback");
          }
          watch();
        });
      };
      watch();
    } else {
      const position = () =>
        `${video.currentTime}/${video.getVideoPlaybackQuality?.().totalVideoFrames ?? 0}`;
      let from: string | null = null;
      poll = setInterval(() => {
        if (!frames.current.ours(video)) {
          from = null;
          return;
        }
        from ??= position();
        const age = frames.current.age(null);
        if (age === "old") {
          stopWaiting();
          from = position();
          return;
        }
        if (position() === from) return;
        if (undrawnFirst || age === "undated") wait(PICTURE_TRAILS_STAMPS_MS, "fallback");
        else show("stamps", null);
      }, FRAME_POLL_MS);
    }
    return () => {
      done = true;
      stopWaiting();
      clearInterval(poll);
      if (callback !== undefined) video.cancelVideoFrameCallback?.(callback);
    };
  }, [due, flightId, switched, undrawnFirst, wrap]);

  const [blank, setBlank] = useState(false);
  if (!shown && blank) setBlank(false);
  const undrawnNow = useRef(undrawn);
  undrawnNow.current = undrawn;
  const hasFrameCallback = useRef(false);
  useEffect(() => {
    if (!shown) return;
    const video = wrap?.querySelector("video") as FrameCallbackVideo | null | undefined;
    hasFrameCallback.current = video?.requestVideoFrameCallback !== undefined;
    if (!video?.requestVideoFrameCallback) return;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let callback: number | undefined;
    const set = (next: boolean) => {
      clearTimeout(timer);
      timer = undefined;
      setBlank(next);
    };
    const watch = () => {
      callback = video.requestVideoFrameCallback?.((_now, metadata) => {
        if (done) return;
        if (frames.current.ours(video)) {
          const rtp = metadata.rtpTimestamp ?? frames.current.sourceRtp(video, metadata);
          const drawn = rtp === null ? null : frames.current.drawn(rtp);
          if (drawn !== null) set(!drawn);
          else if (undrawnNow.current !== null) set(true);
          else timer ??= setTimeout(() => set(false), PICTURE_TRAILS_STAMPS_MS);
        }
        watch();
      });
    };
    watch();
    return () => {
      done = true;
      clearTimeout(timer);
      if (callback !== undefined) video.cancelVideoFrameCallback?.(callback);
    };
  }, [shown, flightId, wrap]);

  /* With no frame callback there is only what the stamps say, and the video trails them. */
  useEffect(() => {
    if (!shown || hasFrameCallback.current) return;
    if (undrawn !== null) {
      setBlank(true);
      return;
    }
    const timer = setTimeout(() => setBlank(false), PICTURE_TRAILS_STAMPS_MS);
    return () => clearTimeout(timer);
  }, [shown, undrawn]);

  const [late, setLate] = useState<number | null>(null);
  useEffect(() => {
    setLate(null);
    if (shown || covered || flightId === null) return;
    const timer = setTimeout(() => setLate(flightId), WAITING_LABEL_AFTER_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [shown, covered, flightId]);

  return {
    shown,
    blank: shown && blank,
    again,
    returning,
    waited: !shown && late === flightId,
  };
}

/** Whether `video` is playing `stream`, or another `MediaStream` around the same video track. */
export function isOnStream(video: HTMLVideoElement, stream: MediaStream | null): boolean {
  const on = video.srcObject as MediaStream | null;
  if (!on || !stream) return false;
  if (on === stream) return true;
  const id = on.getVideoTracks?.()[0]?.id;
  return id !== undefined && id === stream.getVideoTracks?.()[0]?.id;
}
