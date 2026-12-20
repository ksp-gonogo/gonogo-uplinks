import type { KerbcastClient } from "@ksp-gonogo/kerbcast";
import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import { useEffect, useRef, useState } from "react";
import { wallSecondsAhead } from "./useCaptureClockHealth.js";

const SAMPLE_MS = 1000;

/** Kerbcast sends its clock about once a second; it counts as heard for this long after a sample. */
const CLOCK_HEARD_MS = 3500;

/** What {@link useFeedFaultFacts} measures about one camera's feed. */
export interface MeasuredFeedFacts {
  videoArriving: boolean | null;
  /** Whole seconds since video packets last arrived; `null` while they arrive or when unknown. */
  videoAbsentSeconds: number | null;
  clockHeard: boolean;
  telemetryLateSeconds: number | null;
}

const UNKNOWN: MeasuredFeedFacts = {
  videoArriving: null,
  videoAbsentSeconds: null,
  clockHeard: false,
  telemetryLateSeconds: null,
};

/**
 * The measured facts that tell the causes of a stopped camera picture apart:
 * whether video is arriving for the camera, whether Kerbcast's clock is being
 * heard, and how many whole seconds the telemetry on this screen runs behind
 * the game. Sampled once a second. Used by the Camera Feed to say which side
 * a fault lies on.
 */
export function useFeedFaultFacts(
  flightId: number | null,
  client: KerbcastClient | null,
  view: DelayClockLike | undefined,
): MeasuredFeedFacts {
  const viewRef = useRef(view);
  viewRef.current = view;
  /* How far the game was ahead of this screen's telemetry when Kerbcast's clock last arrived, read at that moment. */
  const sample = useRef<{ aheadSeconds: number | null; atMs: number } | null>(null);
  useEffect(() => {
    sample.current = null;
    if (!client) return;
    const heard = () => {
      const { captureUt, warpRate } = client.clock;
      if (captureUt == null) return;
      const estimate = (viewRef.current as { utNowEstimate?: () => number } | undefined)
        ?.utNowEstimate;
      const present = typeof estimate === "function" ? estimate.call(viewRef.current) : null;
      sample.current = {
        aheadSeconds:
          present === null || !Number.isFinite(present)
            ? null
            : wallSecondsAhead(captureUt, present, warpRate),
        atMs: performance.now(),
      };
    };
    return client.on("settings-change", heard);
  }, [client]);

  const [facts, setFacts] = useState<MeasuredFeedFacts>(UNKNOWN);

  useEffect(() => {
    if (flightId === null) {
      setFacts(UNKNOWN);
      return;
    }
    let lastReceived: number | null = null;
    let absentSince: number | null = null;
    let stopped = false;

    const lateSeconds = (now: number): number | null => {
      const heard = sample.current;
      if (!heard || now - heard.atMs > CLOCK_HEARD_MS || heard.aheadSeconds === null) {
        return null;
      }
      return Math.max(0, Math.floor(heard.aheadSeconds));
    };

    const measure = async () => {
      const stats = client
        ? (await client.inboundVideoStats().catch(() => null))?.get(flightId)
        : undefined;
      if (stopped) return;
      const now = performance.now();
      const received = stats ? (stats.packetsReceived ?? stats.framesReceived ?? null) : null;
      const videoArriving =
        received === null || lastReceived === null ? null : received > lastReceived;
      lastReceived = received;
      if (videoArriving !== false) absentSince = null;
      else if (absentSince === null) absentSince = now;
      const heard = sample.current;
      const next: MeasuredFeedFacts = {
        videoArriving,
        videoAbsentSeconds:
          absentSince === null ? null : Math.floor((now - absentSince) / 1000),
        clockHeard: heard !== null && now - heard.atMs <= CLOCK_HEARD_MS,
        telemetryLateSeconds: lateSeconds(now),
      };
      setFacts((prev) =>
        prev.videoArriving === next.videoArriving &&
        prev.videoAbsentSeconds === next.videoAbsentSeconds &&
        prev.clockHeard === next.clockHeard &&
        prev.telemetryLateSeconds === next.telemetryLateSeconds
          ? prev
          : next,
      );
    };

    const timer = setInterval(() => {
      void measure();
    }, SAMPLE_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [flightId, client]);

  return facts;
}
