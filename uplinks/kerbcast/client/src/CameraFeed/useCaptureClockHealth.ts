import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import { logger } from "@ksp-gonogo/sitrep-sdk";
import {
  type FrameStampFeed,
  interpolateCaptureUt,
  type SnapshottableDelayClock,
} from "@ksp-gonogo/sitrep-sdk/media";
import { useEffect, useRef, useState } from "react";

const log = logger.tag("kerbcast:frame-delay");

/** How far ahead of the game's present, in wall seconds, a frame may be dated after a revert before the camera's clock is no longer trusted. */
export const REVERT_AHEAD_SECONDS = 1;

/** How far ahead of the game's present, in wall seconds, a frame may be dated for a distrusted camera clock to be trusted again. */
export const AHEAD_LIMIT_SECONDS = 10;

/**
 * What the delay log line says about a camera and its capture clock: the
 * camera's flight id, how long ago its
 * last clock sample and per-frame stamp arrived (null before the first), its
 * epoch, how many stamps arrived since the previous line, and whether the clock
 * is distrusted. Returned by {@link useCaptureClockHealth}'s `facts`.
 */
export interface CaptureClockFacts {
  flightId: number | null;
  sampleAgeSeconds: number | null;
  clockEpoch: number;
  stampsReceived: number;
  stampAgeSeconds: number | null;
  clockStale: boolean;
}

/**
 * Wall seconds the game time `ut` lies ahead of the game time `present`, at
 * time warp `warpRate`. Used by the capture clock check and by the Camera
 * Feed's measure of how late telemetry is.
 */
export function wallSecondsAhead(ut: number, present: number, warpRate: number): number {
  return (ut - present) / Math.max(warpRate || 1, 1);
}

export interface CaptureClockHealthInput {
  flightId: number | null;
  view: DelayClockLike | undefined;
  captureUt: number | null;
  epoch: number;
  warpRate: number;
  frameStamps: FrameStampFeed | undefined;
}

/**
 * Whether one camera's capture clock can still date its frames against the
 * screen's view clock. It stops being trusted when the view clock moves to a
 * new timeline (a revert or a quickload, which raises the epoch its
 * `snapshot()` reports) while the frames are still dated more than
 * {@link REVERT_AHEAD_SECONDS} ahead of the new present, which is a camera
 * whose clock has not followed the revert yet. It is trusted again once the
 * source frames are dated from (the per-frame stamps when the sidecar sends
 * them, else the clock samples) delivers a time after that which is no more
 * than {@link AHEAD_LIMIT_SECONDS} ahead of the present. `resets` goes up each
 * time the clock stops being trusted, for the caller to flush its delay buffer
 * with, and each change either way is logged under `kerbcast:frame-delay`.
 * `facts` is read once per delay log line and counts stamps since the previous
 * read. Used by the camera feed's delayed stream.
 *
 * Frames dated ahead of the present on one timeline are never a reason to
 * distrust the clock, however far ahead: that is telemetry reaching the screen
 * late, and the delay holds those frames until the telemetry catches up. A view
 * clock with no `snapshot()` reports no timeline, so nothing is judged against
 * it.
 */
export function useCaptureClockHealth(input: CaptureClockHealthInput): {
  stale: boolean;
  resets: number;
  facts: () => CaptureClockFacts;
} {
  const { flightId, view, captureUt, epoch, warpRate, frameStamps } = input;
  const [stale, setStale] = useState(false);
  const [resets, setResets] = useState(0);

  const latest = useRef({ captureUt, epoch, warpRate, frameStamps, flightId });
  latest.current = { captureUt, epoch, warpRate, frameStamps, flightId };
  const sampleAtMs = useRef<number | null>(null);
  const stamp = useRef<{ ut: number; atMs: number } | null>(null);
  const stampCount = useRef(0);
  const staleSince = useRef<number | null>(null);

  /* Every reading goes through this, so a listener subscribed under one view clock judges against the one the feed uses now. */
  const viewNow = useRef(view);
  viewNow.current = view;

  const presentUt = (): number | null => {
    const current = viewNow.current;
    if (!current) return null;
    const estimate = (current as { utNowEstimate?: () => number }).utNowEstimate;
    return typeof estimate === "function" ? estimate.call(current) : null;
  };

  /* Wall seconds `ut` lies ahead of the game's present, or null when the present is not known. */
  const aheadSeconds = (ut: number): number | null => {
    const present = presentUt();
    if (present === null) return null;
    return wallSecondsAhead(ut, present, latest.current.warpRate);
  };

  /* The UT the next frame would be dated with, from the source the delay dates frames by. */
  const datingUt = (now: number): number | null => {
    const { frameStamps: stamps, captureUt: ut, warpRate: warp } = latest.current;
    if (stamps && stamp.current) return stamp.current.ut;
    if (ut === null || sampleAtMs.current === null) return null;
    return interpolateCaptureUt({ ut, warpRate: warp, atMs: sampleAtMs.current }, now);
  };

  const enter = (reason: string, facts: Record<string, unknown>) => {
    if (staleSince.current !== null) return;
    staleSince.current = performance.now();
    log.info(`capture clock stale: ${reason}`, { flightId: latest.current.flightId, ...facts });
    setStale(true);
    setResets((n) => n + 1);
  };

  /* A time from the dating source that arrived at `atMs`: trusted again if it came after the clock was distrusted and is not ahead. */
  const offer = (ut: number, atMs: number, source: string) => {
    const since = staleSince.current;
    if (since === null || atMs < since) return;
    const ahead = aheadSeconds(ut);
    if (ahead !== null && ahead > AHEAD_LIMIT_SECONDS) return;
    staleSince.current = null;
    log.info(`capture clock trusted again after ${Math.round(atMs - since)} ms, from a ${source}`, {
      flightId: latest.current.flightId,
      ut,
    });
    setStale(false);
  };

  useEffect(() => {
    if (captureUt === null) return;
    const now = performance.now();
    sampleAtMs.current = now;
    if (!latest.current.frameStamps || stamp.current === null) offer(captureUt, now, "clock sample");
  }, [captureUt, epoch]);

  useEffect(() => {
    stamp.current = null;
    if (!frameStamps) return;
    return frameStamps.subscribe((s) => {
      const now = performance.now();
      stamp.current = { ut: s.ut, atMs: now };
      stampCount.current++;
      offer(s.ut, now, "frame stamp");
    });
  }, [frameStamps]);

  useEffect(() => {
    if (!view) return;
    const snapshot = (view as Partial<SnapshottableDelayClock>).snapshot;
    if (typeof snapshot !== "function") return;
    /* The timeline the clock was last seen on, once it has a sample: the epoch
       a clock starts with is a placeholder its first sample replaces. */
    let timeline: number | null = null;
    return view.onFrame(() => {
      const { epoch: now, maxSampleUt } = snapshot.call(view);
      if (!Number.isFinite(maxSampleUt)) return;
      const before = timeline;
      timeline = now;
      if (before === null || now <= before) return;
      const present = presentUt();
      const ut = datingUt(performance.now());
      const ahead = ut === null ? null : aheadSeconds(ut);
      if (ahead === null || ahead <= REVERT_AHEAD_SECONDS) return;
      enter("the game moved to a new timeline", { present, datedAt: ut, fromEpoch: before, toEpoch: now });
    });
  }, [view]);

  const facts = (): CaptureClockFacts => {
    const now = performance.now();
    const age = (atMs: number | null) => (atMs === null ? null : Math.round((now - atMs) / 100) / 10);
    const received = stampCount.current;
    stampCount.current = 0;
    return {
      flightId: latest.current.flightId,
      sampleAgeSeconds: age(sampleAtMs.current),
      clockEpoch: latest.current.epoch,
      stampsReceived: received,
      stampAgeSeconds: age(stamp.current?.atMs ?? null),
      clockStale: staleSince.current !== null,
    };
  };

  return { stale, resets, facts };
}
