/**
 * A camera feed on a station whose telemetry arrives late: the real view
 * clock, the real capture clock check and the real delay pipeline, driven by
 * the arrivals a station far from its host recorded. The camera's stamps and
 * frames arrive in real time at about 25 a second; the telemetry that moves
 * the view clock arrives late, in bursts, and for a while not at all.
 */

import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import {
  type FrameDelayPipeline,
  type FrameSink,
  type FrameSource,
  type FrameStamp,
  type FrameStampFeed,
  DEFAULT_PACING_MAX_LEAD_SECONDS,
  runFrameDelayPipeline,
} from "@ksp-gonogo/sitrep-sdk/media";
import { act, renderHook, ViewClock } from "@ksp-gonogo/sitrep-sdk/testing";
import { useEffect, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENCODED_HOLD_MAX_BYTES } from "../hooks/useKerbcastStream.js";
import { useCaptureClockHealth } from "./useCaptureClockHealth.js";

const START_MS = 1_000_000;
const FRAME_MS = 40;
/* UT the game advanced per wall second in the recording: 57.3 in 60. */
const GAME_RATE = 0.955;
const START_UT = 9000;
/* Frames between the keyframes the camera sends unasked: two seconds' worth. */
const KEYFRAME_EVERY = 50;
/* How long after a request the camera's keyframe reaches the station. */
const KEYFRAME_REPLY_MS = 400;
/* The size of one encoded frame of a 1024x576 feed. */
const FRAME_BYTES = 19_000;

interface CodedFrame {
  ut: number;
  type: "key" | "delta";
  close?: () => void;
}

let nowMs = START_MS;
/* The game's timeline: a revert raises the epoch and moves its UT back, and the camera follows a moment later. */
let game = { epoch: 0, utOffset: 0 };
let cameraUtOffset = 0;

afterEach(() => {
  vi.restoreAllMocks();
});

const wallSeconds = () => (nowMs - START_MS) / 1000;
const gameUt = (atMs: number, utOffset = game.utOffset) =>
  START_UT + utOffset + ((atMs - START_MS) / 1000) * GAME_RATE;

function newClock(): ViewClock {
  const clock = new ViewClock({ nowWall: () => nowMs / 1000 });
  clock.suspendFrames();
  return clock;
}

function stampFeed() {
  const listeners = new Set<(s: FrameStamp) => void>();
  const feed: FrameStampFeed = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    feed,
    send(ut: number) {
      for (const l of listeners) l({ rtpTimestamp: nowMs * 90, ut, epoch: 1 });
    },
  };
}

/* A source the test pushes frames into one at a time. */
function pushSource(): FrameSource<CodedFrame> & { push(frame: CodedFrame): void } {
  const waiting: Array<(r: ReadableStreamReadResult<CodedFrame>) => void> = [];
  const backlog: CodedFrame[] = [];
  return {
    push(frame) {
      const next = waiting.shift();
      if (next) next({ done: false, value: frame });
      else backlog.push(frame);
    },
    read: () => {
      const frame = backlog.shift();
      if (frame) return Promise.resolve({ done: false, value: frame });
      return new Promise((resolve) => waiting.push(resolve));
    },
    cancel: () => Promise.resolve(),
  };
}

/*
 * How far the telemetry reaching the station is behind the game, in wall
 * seconds, or null while none arrives. Ten healthy seconds, half a minute of a
 * growing backlog, half a minute of nothing, then the backlog drains.
 */
function telemetryLag(s: number): number | null {
  if (s < 10) return 0.2;
  if (s < 40) return 0.2 + (s - 10) * 0.6;
  if (s < 70) return null;
  if (s < 80) return 48 - (s - 70) * 4.78;
  return 0.2;
}

/* Whether a telemetry sample arrives on this step: five a second while healthy, one burst a second while backed up. */
function telemetryArrives(step: number, s: number): boolean {
  return s >= 10 && s < 70 ? step % 25 === 0 : step % 5 === 0;
}

interface Totals {
  read: number;
  presented: number;
  flushDropped: number;
  awaitingKeyframeDropped: number;
  buffered: number;
  keyframeRequests: number;
  resets: number;
}

/* What the pipeline did between two readings of its totals. */
function between(from: Totals, to: Totals): Totals {
  return {
    read: to.read - from.read,
    presented: to.presented - from.presented,
    flushDropped: to.flushDropped - from.flushDropped,
    awaitingKeyframeDropped: to.awaitingKeyframeDropped - from.awaitingKeyframeDropped,
    buffered: to.buffered,
    keyframeRequests: to.keyframeRequests - from.keyframeRequests,
    resets: to.resets - from.resets,
  };
}

/*
 * One camera feed on a station. With `rebuilt`, the feed's stamps are
 * subscribed while the screen holds one view clock and the screen then moves
 * to another, as it does when its telemetry store is rebuilt under a mounted
 * feed. The first clock is left where its last sample put it and keeps
 * estimating the present from there.
 */
async function station(rebuilt: boolean) {
  nowMs = START_MS;
  game = { epoch: 0, utOffset: 0 };
  cameraUtOffset = 0;
  vi.spyOn(performance, "now").mockImplementation(() => nowMs);

  const first = newClock();
  first.observeSample(START_UT, START_UT, 0, false);
  const clock = newClock();
  const stamps = stampFeed();
  const source = pushSource();
  const presented: CodedFrame[] = [];
  const shownOnNewTimeline: CodedFrame[] = [];
  let ledTelemetryBy = 0;
  let newestEdge = Number.NEGATIVE_INFINITY;
  const sink: FrameSink<CodedFrame> = {
    write(frame) {
      if (!frame) return Promise.resolve();
      presented.push(frame);
      if (clock.getEpoch() > 0) shownOnNewTimeline.push(frame);
      ledTelemetryBy = Math.max(ledTelemetryBy, frame.ut - newestEdge);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  };
  let keyframeDueMs: number | null = START_MS;
  const pipeline: FrameDelayPipeline = runFrameDelayPipeline<CodedFrame>({
    view: clock as unknown as DelayClockLike,
    captureUt: (frame) => frame.ut,
    source,
    sink,
    isKeyframe: (frame) => frame.type === "key",
    gopSafeEviction: true,
    onNeedKeyframe: () => {
      keyframeDueMs ??= nowMs + KEYFRAME_REPLY_MS;
    },
    /* The buffer and pacing the camera feed's own encoded delay runs with. */
    maxBufferedFrames: ENCODED_HOLD_MAX_BYTES,
    frameBytes: () => FRAME_BYTES,
    pacing: {
      maxBacklogSeconds: 0.5,
      maxLeadSeconds: DEFAULT_PACING_MAX_LEAD_SECONDS,
      expectedReleaseGapSeconds: () => clock.sampleStepSeconds(),
    },
  });

  let view: ViewClock = rebuilt ? first : clock;
  const { result, rerender } = renderHook(() => {
    const health = useCaptureClockHealth({
      flightId: 3790468094,
      view: view as unknown as DelayClockLike,
      captureUt: START_UT,
      epoch: 0,
      warpRate: 1,
      frameStamps: stamps.feed,
    });
    /* The delayed stream flushes its pipeline each time the reset count moves. */
    const flushedAt = useRef(health.resets);
    useEffect(() => {
      if (flushedAt.current === health.resets) return;
      flushedAt.current = health.resets;
      pipeline.flush();
    }, [health.resets]);
    return health;
  });
  view = clock;
  rerender();

  let step = 0;
  let framesSent = 0;
  const totals = (): Totals => {
    const s = pipeline.stats();
    return {
      read: s.read,
      presented: s.presented,
      flushDropped: s.flushDropped,
      awaitingKeyframeDropped: s.awaitingKeyframeDropped,
      buffered: s.buffered,
      keyframeRequests: s.keyframeRequests,
      resets: result.current.resets,
    };
  };

  return {
    clock,
    result,
    pipeline,
    presented,
    totals,
    ledTelemetryBy: () => ledTelemetryBy,
    shownOnNewTimeline: () => shownOnNewTimeline,
    /* Runs the station to `untilSeconds` of wall time. `cameraLinkDown` says when no frame or stamp arrives. */
    async runTo(untilSeconds: number, cameraLinkDown: (s: number) => boolean = () => false) {
      while (wallSeconds() < untilSeconds) {
        step++;
        nowMs += FRAME_MS;
        const s = wallSeconds();
        await act(async () => {
          const lag = telemetryLag(s);
          if (lag !== null && telemetryArrives(step, s)) {
            const ut = gameUt(nowMs - lag * 1000);
            clock.observeSample(ut, ut, game.epoch, false);
          }
          if (!cameraLinkDown(s)) {
            const ut = gameUt(nowMs, cameraUtOffset);
            const answered = keyframeDueMs !== null && nowMs >= keyframeDueMs;
            const key = answered || framesSent % KEYFRAME_EVERY === 0;
            if (key) keyframeDueMs = null;
            framesSent++;
            stamps.send(ut);
            source.push({ ut, type: key ? "key" : "delta" });
          }
          await Promise.resolve();
          newestEdge = Math.max(newestEdge, clock.confirmedEdgeUt());
          clock.emitFrame();
          pipeline.tickPacing(nowMs / 1000);
        });
      }
    },
  };
}

describe("a camera feed on a station whose telemetry arrives late", () => {
  it.each([
    ["on the view clock it started with", false],
    ["after the screen's telemetry store was rebuilt under it", true],
  ])("holds frames for the telemetry and discards none of them, %s", async (_name, rebuilt) => {
    const feed = await station(rebuilt);

    await feed.runTo(30);
    const at30 = feed.totals();
    await feed.runTo(40);
    const backedUp = between(at30, feed.totals());

    /* The camera's link drops for four seconds while no telemetry arrives at all, and comes back. */
    const at40 = feed.totals();
    await feed.runTo(70, (s) => s >= 50 && s < 54);
    const starved = between(at40, feed.totals());

    await feed.runTo(100);
    const whole = feed.totals();

    /* Telemetry 12 to 18 seconds behind and falling back 0.6 s each second: the frames it has caught up with are shown. */
    expect(backedUp.read).toBe(250);
    expect(backedUp.resets).toBe(0);
    expect(backedUp.flushDropped).toBe(0);
    expect(backedUp.awaitingKeyframeDropped).toBe(0);
    expect(backedUp.presented).toBeGreaterThan(90);
    expect(feed.result.current.stale).toBe(false);

    /* No telemetry at all: the frames wait in the buffer, and none is thrown away. */
    expect(starved.read).toBe(650);
    expect(starved.resets).toBe(0);
    expect(starved.flushDropped).toBe(0);
    expect(starved.awaitingKeyframeDropped).toBe(0);
    expect(starved.buffered).toBeGreaterThan(250);

    expect(whole.resets).toBe(0);
    expect(whole.flushDropped).toBe(0);
    expect(whole.keyframeRequests).toBe(0);
    /* No frame was shown ahead of the newest telemetry the screen had confirmed. */
    expect(feed.ledTelemetryBy()).toBeLessThanOrEqual(0);
    /* Once the telemetry is back on time the picture is too: the last frame shown is under a second old. */
    const last = feed.presented[feed.presented.length - 1];
    expect(gameUt(nowMs) - (last?.ut ?? 0)).toBeLessThan(1);

    feed.pipeline.dispose();
    await act(async () => {});
  });

  it("flushes once for a revert, waits for a keyframe and shows the new timeline", async () => {
    const feed = await station(false);
    await feed.runTo(5);
    const before = feed.totals();
    expect(before.resets).toBe(0);

    /* The game goes back 120 s on a new timeline. The camera's stamps follow a second later. */
    game = { epoch: 1, utOffset: -120 };
    await feed.runTo(6);
    expect(feed.result.current.stale).toBe(true);
    cameraUtOffset = -120;
    await feed.runTo(12);
    const after = between(before, feed.totals());

    expect(after.resets).toBe(1);
    expect(feed.result.current.stale).toBe(false);
    expect(after.keyframeRequests).toBeGreaterThanOrEqual(1);
    expect(after.presented).toBeGreaterThan(100);
    /* After a flush the pacer may hold the picture back by up to its lead limit. */
    const last = feed.presented[feed.presented.length - 1];
    expect(gameUt(nowMs) - (last?.ut ?? 0)).toBeLessThan(DEFAULT_PACING_MAX_LEAD_SECONDS + 0.5);
    /* Nothing from the abandoned timeline was shown once the screen knew of the revert. */
    expect(feed.shownOnNewTimeline().length).toBeGreaterThan(100);
    expect(feed.shownOnNewTimeline().every((frame) => frame.ut < START_UT)).toBe(true);

    feed.pipeline.dispose();
    await act(async () => {});
  });
});
