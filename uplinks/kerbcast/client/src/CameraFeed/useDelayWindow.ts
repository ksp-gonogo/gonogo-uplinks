import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useRef, useState } from "react";

const CHECK_MS = 1000;

/** How many game seconds past the delay the first picture after signal delay is switched on may take to start. */
const SWITCH_SLACK_SECONDS = 5;

/**
 * Whether less than one in-game signal delay has passed since the link to the
 * camera came up or the feed started, the span in which no picture taken after
 * that moment can have reached the command centre yet. False when there is no
 * delay or the game's present cannot be read. Used by the camera feed to tell
 * a picture still on its way from a feed that has stopped.
 *
 * `movedCamera` says the span began because the feed went from one camera to
 * another with the link up, where a picture that has not started is no sign of
 * a missing signal.
 *
 * `switchedOn` says the span began because signal delay went from none to some
 * on the same camera with the link up. The video then has no frame until the
 * first delayed one, so the span lasts a few seconds longer than the delay.
 *
 * `delaySeconds` is null while the delay is not known, which is not the same as
 * none: the first delay a screen hears was not switched on.
 */
export function useDelayWindow(
  flightId: number | null,
  linkUp: boolean,
  delaySeconds: number | null,
  view: DelayClockLike | undefined,
): { delayWindowOpen: boolean; movedCamera: boolean; switchedOn: boolean } {
  const [open, setOpen] = useState(false);
  const [movedCamera, setMovedCamera] = useState(false);
  const [switchedOn, setSwitchedOn] = useState(false);
  /* The camera last on with its link up and no delay. */
  const undelayedRef = useRef<number | null>(null);
  /* The camera the span was last opened for, while there is one to move from. */
  const lastRef = useRef<{ flightId: number; moved: boolean } | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const delayRef = useRef(0);
  delayRef.current = delaySeconds ?? 0;
  const delayed = delaySeconds === null ? null : delaySeconds > 0;

  useEffect(() => {
    if (flightId === null || !linkUp || !delayed) {
      /* A moment with no camera between two is still a move; a lost link or no delay starts over. */
      if (!linkUp || !delayed) lastRef.current = null;
      if (!linkUp) undelayedRef.current = null;
      else if (delayed !== null) undelayedRef.current = delayed ? null : flightId;
      setSwitchedOn(false);
      setOpen(false);
      return;
    }
    const last = lastRef.current;
    const moved = last !== null && (last.flightId !== flightId || last.moved);
    lastRef.current = { flightId, moved };
    setMovedCamera(moved);
    const switched = undelayedRef.current === flightId;
    undelayedRef.current = null;
    setSwitchedOn(switched);
    const present = (): number | null => {
      const current = viewRef.current as { utNowEstimate?: () => number } | undefined;
      const now =
        typeof current?.utNowEstimate === "function" ? current.utNowEstimate() : null;
      return now !== null && Number.isFinite(now) ? now : null;
    };
    const started = present();
    if (started === null) {
      setOpen(false);
      return;
    }
    const check = () => {
      const now = present();
      setOpen(now !== null && now - started < delayRef.current + (switched ? SWITCH_SLACK_SECONDS : 0));
    };
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => clearInterval(timer);
  }, [flightId, linkUp, delayed]);

  return { delayWindowOpen: open, movedCamera, switchedOn };
}
