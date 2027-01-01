import type {
  ClockFormulaSnapshot,
  ViewClockLike,
} from "@ksp-gonogo/sitrep-sdk";
import type { SnapshottableDelayClock } from "@ksp-gonogo/sitrep-sdk/media";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { FrameRelease } from "./networkRelease.js";

const COLD: ClockFormulaSnapshot = {
  epoch: 0,
  maxSampleUt: Number.NEGATIVE_INFINITY,
  delaySeconds: 0,
  warpRate: 1,
  slackSeconds: 0,
};

/**
 * The clock a ground camera's picture is released against, or `undefined` for
 * every other feed. Provided by the camera feed widget around the shared feed,
 * and read by {@link useDelayedKerbcastStream}, which the shared feed calls
 * with a camera id alone.
 */
export const GroundFeedClockContext = createContext<SnapshottableDelayClock | undefined>(
  undefined,
);

/** Reads the clock {@link GroundFeedClockContext} provides, if any. */
export function useGroundFeedClock(): SnapshottableDelayClock | undefined {
  return useContext(GroundFeedClockContext);
}

/**
 * A clock for one ground camera: the game's present, less the one-way delay
 * from the command centre the screen views from to the camera's own. Useful for
 * releasing a ground camera's picture at the delay of its own site, where the
 * shared view clock holds every feed to the active craft's delay. Used by the
 * camera feed widget.
 *
 * It carries a `snapshot()` as well as the main-thread reading, so the delay
 * worker can follow it: the worker keeps one clock per camera, and a clock with
 * no snapshot sends the feed to the main-thread path, which a browser that
 * cannot delay there never shows.
 *
 * `undefined` when the feed is not a ground camera or no view clock is mounted.
 * A `null` delay (no route to the camera's centre) holds every frame, so the
 * picture is never shown live over a link that does not exist. An `undefined`
 * delay (the roster has not arrived) leaves the shared clock in charge.
 *
 * `releaseAt` replaces the one delay for a picture whose site changes: given
 * the game's present, it says at what delay, and up to which instant, frames
 * may be released. Where it answers `undefined` the one delay stands.
 */
export function useGroundCameraClock(
  view: ViewClockLike | undefined,
  oneWaySeconds: number | null | undefined,
  isGroundCamera: boolean,
  releaseAt?: (nowUt: number) => FrameRelease | undefined,
): SnapshottableDelayClock | undefined {
  const delay = useRef<number | null | undefined>(oneWaySeconds);
  delay.current = oneWaySeconds;
  const release = useRef(releaseAt);
  release.current = releaseAt;
  return useMemo<(SnapshottableDelayClock & Pick<ViewClockLike, "utNowEstimate">) | undefined>(() => {
    if (!isGroundCamera || !view) return undefined;
    const base = view as Partial<SnapshottableDelayClock> & ViewClockLike;
    const current = (): Partial<FrameRelease> => {
      if (delay.current == null) return { delaySeconds: delay.current };
      return release.current?.(view.utNowEstimate()) ?? { delaySeconds: delay.current };
    };
    return {
      /* The capture clock health check reads the game's present from the clock
         its feed releases against; without this a ground feed could not see a
         revert and would hold its frames against the old timeline. */
      utNowEstimate: () => view.utNowEstimate(),
      snapshot: (): ClockFormulaSnapshot => {
        const shared = base.snapshot?.() ?? COLD;
        const { delaySeconds: d, notAfterUt } = current();
        if (d === undefined) return shared;
        if (d === null) return { ...shared, maxSampleUt: Number.NEGATIVE_INFINITY };
        /* The craft's own samples must not clamp a ground picture: in a craft
           blackout they stop, and the picture would freeze with them. With no
           craft sample yet the clamp is the present estimate, so the picture
           is held until the game's clock is known. */
        if (notAfterUt !== undefined) {
          return { ...shared, delaySeconds: d, maxSampleUt: notAfterUt, slackSeconds: 0 };
        }
        return {
          ...shared,
          delaySeconds: d,
          maxSampleUt:
            shared.maxSampleUt === Number.NEGATIVE_INFINITY
              ? view.utNowEstimate()
              : shared.maxSampleUt,
          slackSeconds: Number.POSITIVE_INFINITY,
        };
      },
      confirmedEdgeUt: () => {
        const { delaySeconds: d, notAfterUt } = current();
        if (d === undefined) return view.confirmedEdgeUt();
        if (d === null) return Number.NEGATIVE_INFINITY;
        return Math.min(view.utNowEstimate() - d, notAfterUt ?? Number.POSITIVE_INFINITY);
      },
      onFrame: (cb) => view.onFrame(cb),
    };
  }, [view, isGroundCamera]);
}

/**
 * The game time a ground camera's frames are released up to now, which is the
 * time its picture shows. Useful for telling Kerbcast's own feed which frame is
 * on screen, so the title, the target brackets, the readout and the target list
 * stay with a held picture. Used by the camera feed widget.
 *
 * It stays at the last time released while no route reaches the camera, and
 * while the delay has grown and that picture is held until later ones arrive.
 * It starts over when `cameraId` changes, and when the game goes back to before
 * the picture on screen. `undefined` with no `clock`, and until the clock has
 * released anything.
 *
 * `drawn` is for a camera Kerbcast may draw in the past: the newest instant it
 * has drawn there, which the time shown never passes, and the run of frames it
 * is drawing, a new one of which starts the time shown over.
 */
export function useReleasedUt(
  clock: SnapshottableDelayClock | undefined,
  cameraId?: number | null,
  drawn?: () => { upToUt?: number; run?: number },
): number | undefined {
  const drawnRef = useRef(drawn);
  drawnRef.current = drawn;
  const runRef = useRef<number | undefined>(undefined);
  const [ut, setUt] = useState(() => releasedUt(clock, drawn?.().upToUt));
  // biome-ignore lint/correctness/useExhaustiveDependencies: the camera id is the trigger, not a value read
  useEffect(() => {
    setUt(releasedUt(clock, drawnRef.current?.().upToUt));
    return clock?.onFrame(() => {
      const { upToUt, run } = drawnRef.current?.() ?? {};
      const startedOver = upToUt !== undefined && run !== runRef.current;
      runRef.current = run;
      setUt((last) => {
        const next = releasedUt(clock, upToUt);
        if (startedOver) return next ?? last;
        if (next === undefined || last === undefined) return next ?? last;
        const present = (clock as Partial<ViewClockLike>).utNowEstimate?.() ?? next;
        return next < last && last <= present ? last : next;
      });
    });
  }, [clock, cameraId]);
  return clock && ut;
}

function releasedUt(
  clock: SnapshottableDelayClock | undefined,
  upToUt = Number.POSITIVE_INFINITY,
): number | undefined {
  const ut = clock?.confirmedEdgeUt();
  return ut !== undefined && Number.isFinite(ut) ? Math.min(ut, upToUt) : undefined;
}
