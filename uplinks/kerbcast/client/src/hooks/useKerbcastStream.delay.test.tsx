/**
 * `useKerbcastStream`'s optional delayed-playout wiring.
 * `useDelayedPlayout` returns a discriminated
 * `DelayedPlayoutResult` (`"raw" | "connecting" | "delayed" |
 * "unavailable"`) rather than `MediaStream | null`, and tries two backends
 * in order (Chrome's main-thread Breakout Box, then a worker-hosted one)
 * before ever reporting `"unavailable"`. There is no live-passthrough fallback
 * when delay was requested:
 * a browser that can build neither backend reports `"unavailable"`, full
 * stop: never the raw stream.
 *
 * jsdom can't produce a real WebRTC `MediaStream`/track, has no
 * `MediaStreamTrackProcessor`/`Generator` (Chrome's shape), and has no
 * `Worker` either: so every test in the first `describe` block below
 * exercises the "neither backend can build here" path, which is exactly
 * what a real, fully-unsupported browser would see too. That's the direct
 * successor to this file's old "fallback-path" tests, same real,
 * un-stubbed jsdom behaviour, just asserting the new (correct) outcome:
 * `"unavailable"`, never a live token.
 *
 * The second `describe` block stubs the three WebCodecs/DOM globals
 * `createFrameDelayStream` touches so Backend 1 (main-thread) actually
 * builds: the real build → camera-switch dispose+rebuild →
 * resetEpoch-flush → unmount-dispose wiring in `useDelayedPlayout` runs
 * end to end, same as before this rewrite.
 *
 * The genuine per-frame delay-TIMING proof (frame N released only once the
 * clock reaches frame N's own stamped UT) lives at the pipeline level in
 * `../frameDelay.blockColour.test.ts`. This file proves the hook's
 * lifecycle wiring and backend-selection/status reporting.
 */

import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import { clearRegistry, registerUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearUplinkHandles,
  render,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import {
  type FrameStampFeed,
  SharedDelayedStreams,
} from "@ksp-gonogo/sitrep-sdk/media";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type DelayedPlayoutResult,
  type EncodedDelayTarget,
  useDelayedPlayout,
  useKerbcastStream,
} from "./useKerbcastStream.js";

// Testing Library auto-cleans the DOM after every test, no manual cleanup()
// needed here, only the registry teardown this file actually owns.
afterEach(() => {
  clearRegistry();
  clearUplinkHandles();
});

function manualClock(initialEdge = Number.NEGATIVE_INFINITY): DelayClockLike & {
  setEdge(v: number): void;
} {
  let edge = initialEdge;
  const listeners = new Set<(viewUt: number) => void>();
  return {
    confirmedEdgeUt: () => edge,
    onFrame: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    setEdge(v: number) {
      edge = v;
      listeners.forEach((cb) => {
        cb(v);
      });
    },
  };
}

/** Fake camera handle: an opaque "stream" token stands in for a
 *  `MediaStream` (see file docstring). */
function fakeCameraHandle(initial: unknown = null) {
  let stream = initial;
  const listeners = new Set<(s: unknown) => void>();
  return {
    get mediaStream() {
      return stream;
    },
    on(event: string, cb: (s: unknown) => void) {
      if (event !== "stream") return () => {};
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    emit(next: unknown) {
      stream = next;
      listeners.forEach((cb) => {
        cb(next);
      });
    },
  };
}

function registerFakeKerbcastSource(cam: ReturnType<typeof fakeCameraHandle>) {
  const fake = {
    id: "kerbcast",
    getClient: () => ({ camera: () => cam }),
    subscribeCamera: () => {},
    unsubscribeCamera: () => {},
  };
  registerUplinkHandle("kerbcast", fake);
}

/** A fake "video frame": the minimal `FrameLike` contract `../frameDelay.ts`
 *  requires, plus a spy so tests can assert `.close()` was called. Mirrors
 *  `frameDelay.test.ts`'s `fakeFrame`. */
function fakeFrame(label: string) {
  return {
    label,
    closeCount: 0,
    close() {
      this.closeCount += 1;
    },
  };
}
type FakeFrame = ReturnType<typeof fakeFrame>;

/** A controllable fake video track: `push()` delivers a frame to whichever
 *  `FakeProcessor` reader is currently reading it (immediately if a read is
 *  already pending, queued otherwise): lets a test inject a frame into the
 *  real pipeline built by the hook, without a real `MediaStreamTrack`. */
function fakeControllableVideoTrack() {
  const queue: FakeFrame[] = [];
  let pendingResolve: ((r: { done: false; value: FakeFrame }) => void) | null =
    null;
  return {
    kind: "video" as const,
    push(frame: FakeFrame) {
      if (pendingResolve) {
        const resolve = pendingResolve;
        pendingResolve = null;
        resolve({ done: false, value: frame });
      } else {
        queue.push(frame);
      }
    },
    read(): Promise<{ done: false; value: FakeFrame }> {
      const next = queue.shift();
      if (next) return Promise.resolve({ done: false, value: next });
      return new Promise((resolve) => {
        pendingResolve = resolve;
      });
    },
  };
}
type FakeControllableVideoTrack = ReturnType<typeof fakeControllableVideoTrack>;

/** A raw `MediaStream` stand-in that actually implements `getVideoTracks()`,
 *  unlike the opaque string tokens used elsewhere in this file, this one
 *  can drive the supported path, where `createFrameDelayStream` looks for a
 *  real video track on `raw`. */
function fakeVideoStream(track: FakeControllableVideoTrack): MediaStream {
  return {
    getVideoTracks: () => [track],
  } as unknown as MediaStream;
}

/**
 * Stubs the three WebCodecs/DOM globals `createFrameDelayStream` touches
 * (`MediaStreamTrackProcessor`, `MediaStreamTrackGenerator`, `MediaStream`)
 * with minimal fakes wired to `fakeControllableVideoTrack`, so
 * `isFrameDelaySupported()` reports true and the real pipeline build/
 * dispose code in `frameDelay.ts` (Backend 1, Chrome's main-thread shape)
 * runs against fakes instead of hitting the "neither backend available"
 * path. Each stubbed constructor records every instance it creates (reset
 * per call, since the classes are defined fresh each time) so tests can
 * assert on cancel/close/rebuild.
 */
function installFakeWebCodecs() {
  class FakeProcessor {
    static instances: FakeProcessor[] = [];
    cancelled = false;
    readable: { getReader(): unknown };
    constructor(public init: { track: MediaStreamTrack }) {
      FakeProcessor.instances.push(this);
      const track = init.track as unknown as FakeControllableVideoTrack;
      this.readable = {
        getReader: () => ({
          read: () => track.read(),
          cancel: () => {
            this.cancelled = true;
            return Promise.resolve();
          },
        }),
      };
    }
  }

  class FakeGenerator {
    static instances: FakeGenerator[] = [];
    closed = false;
    written: unknown[] = [];
    writable: { getWriter(): unknown };
    constructor(public init: { kind: string }) {
      FakeGenerator.instances.push(this);
      this.writable = {
        getWriter: () => ({
          write: (frame: unknown) => {
            this.written.push(frame);
            return Promise.resolve();
          },
          close: () => {
            this.closed = true;
            return Promise.resolve();
          },
        }),
      };
    }
  }

  class FakeMediaStream {
    constructor(public tracks: unknown[] = []) {}
    getVideoTracks() {
      return this.tracks;
    }
  }

  vi.stubGlobal("MediaStreamTrackProcessor", FakeProcessor);
  vi.stubGlobal("MediaStreamTrackGenerator", FakeGenerator);
  vi.stubGlobal("MediaStream", FakeMediaStream);

  return {
    FakeProcessor,
    FakeGenerator,
    FakeMediaStream,
    restore: () => vi.unstubAllGlobals(),
  };
}

function StreamProbe({
  flightId,
  clock,
  captureUt,
  resetEpoch,
  encodedTarget,
  frameStamps,
  onResult,
}: {
  flightId: number | null;
  clock: DelayClockLike;
  captureUt: () => number | null;
  resetEpoch?: number;
  encodedTarget?: EncodedDelayTarget;
  frameStamps?: FrameStampFeed;
  onResult: (r: DelayedPlayoutResult) => void;
}): null {
  const raw = useKerbcastStream(flightId);
  const result = useDelayedPlayout(raw, {
    view: clock,
    captureUt,
    frameStamps,
    resetEpoch,
    encodedTarget,
  });
  onResult(result);
  return null;
}

/**
 * The played-out stream from a probe's captured result, rejecting anything
 * that is not a delayed one.
 *
 * A probe's `let` starts at `"unset"` and is only ever reassigned from inside a
 * render callback, which control flow cannot see, so the compiler still holds
 * it at `"unset"` where the stream is read. Asking the value what it is answers
 * that where a cast only silenced it.
 */
function delayedStream(result: DelayedPlayoutResult | "unset"): MediaStream {
  if (result === "unset" || result.kind !== "delayed")
    throw new Error(
      `expected a delayed playout result, got ${result === "unset" ? "unset" : result.kind}`,
    );
  return result.stream;
}

describe("useKerbcastStream: delayed playout wiring", () => {
  it("without a delay option, behaves as the unchanged strict passthrough, no pipeline attempted", () => {
    const cam = fakeCameraHandle("live-token");
    registerFakeKerbcastSource(cam);

    let latest: unknown = "unset";
    function PassthroughProbe({ flightId }: { flightId: number | null }): null {
      latest = useKerbcastStream(flightId);
      return null;
    }
    render(<PassthroughProbe flightId={7} />);

    // No held-back delay: the raw stream surfaces immediately.
    expect(latest).toBe("live-token");
  });

  it("with a delay option, on a browser with NEITHER backend (this test env: no WebCodecs, no snapshot()-capable clock, no Worker), reports unavailable; never a live token, never a throw", () => {
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(0);

    let latest: DelayedPlayoutResult | "unset" = "unset";
    expect(() => {
      render(
        <StreamProbe
          flightId={7}
          clock={clock}
          captureUt={() => 100}
          onResult={(r) => {
            latest = r;
          }}
        />,
      );
    }).not.toThrow();
    expect(latest).toEqual({ kind: "connecting" }); // no camera stream yet

    act(() => {
      cam.emit("stream-token-A");
    });
    // Neither backend can be built here (no WebCodecs track-IO APIs, and the
    // fake clock has no snapshot() for the worker backend to fall back on),
    // this is the "can't delay -> no video" case (decision 5). The
    // opaque token must NEVER surface.
    expect(latest).toMatchObject({ kind: "unavailable" });
    expect(
      (latest as unknown as DelayedPlayoutResult & { kind: "unavailable" })
        .reason,
    ).toEqual(expect.any(String));
  });

  it("reports connecting (not unavailable) when the raw stream disconnects (goes null) after previously being unavailable", () => {
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(0);

    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 50}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );

    act(() => {
      cam.emit("live-token");
    });
    expect(latest).toMatchObject({ kind: "unavailable" }); // no backend here

    act(() => {
      cam.emit(null); // camera disconnect
    });
    // Nothing to attempt building against anymore: back to "connecting",
    // not stuck reporting the previous unavailability.
    expect(latest).toEqual({ kind: "connecting" });
  });

  it("a resetEpoch bump never throws when there's no pipeline to flush (still unavailable)", () => {
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(0);

    let latest: DelayedPlayoutResult | "unset" = "unset";
    const { rerender } = render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 500}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );

    act(() => {
      cam.emit("some-token");
    });

    expect(() => {
      rerender(
        <StreamProbe
          flightId={7}
          clock={clock}
          captureUt={() => 500}
          resetEpoch={1}
          onResult={(r) => {
            latest = r;
          }}
        />,
      );
    }).not.toThrow();
    expect(latest).toMatchObject({ kind: "unavailable" });
  });

  it("switching cameras (a new raw stream reference) never surfaces either camera's live token here (no backend exists to build a pipeline)", () => {
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(0);

    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 10}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );

    act(() => {
      cam.emit("camera-A-token");
    });
    expect(latest).toMatchObject({ kind: "unavailable" });

    act(() => {
      cam.emit("camera-B-token");
    });
    expect(latest).toMatchObject({ kind: "unavailable" });
  });

  it("attempts the worker backend when the clock supports snapshot(), and still reports unavailable in this test env (jsdom has no Worker), proving Backend 2 was reached, not skipped", async () => {
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(0) as DelayClockLike & {
      setEdge(v: number): void;
      snapshot(): unknown;
    };
    clock.snapshot = () => ({
      epoch: 0,
      anchorWall: undefined,
      anchorUt: undefined,
      maxSampleUt: Number.NEGATIVE_INFINITY,
      delaySeconds: 0,
      warpRate: 1,
      slackSeconds: 0,
    });

    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 10}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );

    act(() => {
      cam.emit("camera-A-token");
    });

    await waitFor(() => {
      expect(latest).toMatchObject({ kind: "unavailable" });
    });
    // The reason should reflect "no backend in this browser", not the
    // "clock doesn't support snapshot()" message the previous test's
    // plain `manualClock()` produces: proving a DIFFERENT code path ran.
    expect(
      (latest as unknown as DelayedPlayoutResult & { kind: "unavailable" })
        .reason,
    ).not.toMatch(/snapshot/);
  });
});

describe("useKerbcastStream: delayed playout wiring (SUPPORTED path, stubbed WebCodecs)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("with a delay option and a supported browser, builds a real per-frame pipeline and returns its output stream; never the raw camera stream", () => {
    const { FakeProcessor, FakeGenerator } = installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(0);

    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 100}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );

    act(() => {
      cam.emit(rawStream);
    });

    // A real processor/generator pair was built for the raw track...
    expect(FakeProcessor.instances).toHaveLength(1);
    expect(FakeGenerator.instances).toHaveLength(1);
    expect(FakeProcessor.instances[0]?.init.track).toBe(track);
    // ...and the hook surfaces the PIPELINE's output stream (wrapping the
    // generator), not the raw camera stream: this is the build-happy-path
    // no jsdom-fallback test could previously reach.
    expect(latest).toMatchObject({ kind: "delayed" });
    const delayed = latest as unknown as DelayedPlayoutResult & {
      kind: "delayed";
    };
    expect(delayed.stream).not.toBe(rawStream);
    const generator = FakeGenerator.instances[0];
    expect(
      (
        delayed.stream as unknown as { getVideoTracks(): unknown[] }
      ).getVideoTracks()[0],
    ).toBe(generator);
  });

  it("reports unavailable, not connecting, when building the pipeline throws; a dead camera must not read as still connecting for ever", () => {
    installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    vi.stubGlobal("RTCRtpScriptTransform", class {});
    const clock = { ...manualClock(0), snapshot: () => ({}) };
    const refusing: EncodedDelayTarget = {
      key: {},
      attach: () => {
        throw new Error("receiver lookup refused");
      },
    };

    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 100}
        encodedTarget={refusing}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );

    act(() => {
      cam.emit(fakeVideoStream(track));
    });

    expect(latest).toMatchObject({ kind: "unavailable" });
    expect(
      (latest as unknown as DelayedPlayoutResult & { kind: "unavailable" })
        .reason,
    ).toContain("receiver lookup refused");
  });

  it("switching cameras disposes the OLD pipeline (reader cancelled, writer closed) before building a fresh one for the new track, no leaked pipeline, no cross-camera bleed", () => {
    const { FakeProcessor, FakeGenerator } = installFakeWebCodecs();
    const trackA = fakeControllableVideoTrack();
    const trackB = fakeControllableVideoTrack();
    const streamA = fakeVideoStream(trackA);
    const streamB = fakeVideoStream(trackB);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(0);

    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 10}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );

    act(() => {
      cam.emit(streamA);
    });
    expect(FakeProcessor.instances).toHaveLength(1);
    const [procA] = FakeProcessor.instances;
    const [genA] = FakeGenerator.instances;
    expect(procA?.cancelled).toBe(false);
    expect(genA?.closed).toBe(false);
    expect(latest).toMatchObject({ kind: "delayed" });
    const pipelineAStream = (
      latest as unknown as DelayedPlayoutResult & { kind: "delayed" }
    ).stream;

    act(() => {
      cam.emit(streamB);
    });

    // The OLD pipeline (camera A) is fully torn down on the switch...
    expect(procA?.cancelled).toBe(true);
    expect(genA?.closed).toBe(true);
    // ...and a fresh pipeline is built for the new track...
    expect(FakeProcessor.instances).toHaveLength(2);
    expect(FakeProcessor.instances[1]?.init.track).toBe(trackB);
    // ...surfaced as a NEW output stream, not the torn-down one.
    expect(latest).toMatchObject({ kind: "delayed" });
    const pipelineBStream = (
      latest as unknown as DelayedPlayoutResult & { kind: "delayed" }
    ).stream;
    expect(pipelineBStream).not.toBe(pipelineAStream);
    expect(pipelineBStream).not.toBe(streamB);
  });

  it("a resetEpoch bump flushes the supported-path pipeline's buffer (drops+closes the stale queued frame) WITHOUT disposing the pipeline, the track keeps flowing", async () => {
    const { FakeProcessor, FakeGenerator } = installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    // Edge frozen at -Infinity: nothing this test pushes ever releases on
    // its own, so any frame still queued when we assert must have been
    // dropped by flush(), not delivered.
    const clock = manualClock(Number.NEGATIVE_INFINITY);

    const { rerender } = render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 500}
        resetEpoch={0}
        onResult={() => {}}
      />,
    );

    act(() => {
      cam.emit(rawStream);
    });
    expect(FakeProcessor.instances).toHaveLength(1);
    const [proc] = FakeProcessor.instances;
    const [gen] = FakeGenerator.instances;

    const staleFrame = fakeFrame("held");
    track.push(staleFrame);

    await waitFor(() => {
      expect(staleFrame.closeCount).toBe(0); // pulled off source, queued
    });
    expect(gen?.written).toEqual([]); // not released: edge is -Infinity

    rerender(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 500}
        resetEpoch={1}
        onResult={() => {}}
      />,
    );

    // flush(): the stale queued frame is dropped AND closed, never
    // written to the sink.
    expect(staleFrame.closeCount).toBe(1);
    expect(gen?.written).toEqual([]);
    // flush() ≠ dispose(): same pipeline instance, track still open, no
    // rebuild.
    expect(proc?.cancelled).toBe(false);
    expect(gen?.closed).toBe(false);
    expect(FakeProcessor.instances).toHaveLength(1);
  });

  it("a second consumer mounting on the same camera, or the same epoch again, never flushes the shared pipeline's buffer", async () => {
    const { FakeProcessor } = installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(Number.NEGATIVE_INFINITY);

    const { rerender } = render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 500}
        resetEpoch={3}
        onResult={() => {}}
      />,
    );
    act(() => {
      cam.emit(rawStream);
    });
    expect(FakeProcessor.instances).toHaveLength(1);

    const heldFrame = fakeFrame("held");
    track.push(heldFrame);
    await waitFor(() => {
      expect(heldFrame.closeCount).toBe(0);
    });

    // Same epoch rendered again, and a second consumer of the camera mounting.
    rerender(
      <>
        <StreamProbe
          flightId={7}
          clock={clock}
          captureUt={() => 500}
          resetEpoch={3}
          onResult={() => {}}
        />
        <StreamProbe
          flightId={7}
          clock={clock}
          captureUt={() => 500}
          resetEpoch={3}
          onResult={() => {}}
        />
      </>,
    );

    expect(heldFrame.closeCount).toBe(0);
    expect(FakeProcessor.instances).toHaveLength(1);
  });

  it("does not flush a pipeline built in the render that carries a new epoch, but flushes it on the next one", () => {
    installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(Number.NEGATIVE_INFINITY);
    const flush = vi.fn();
    const acquire = SharedDelayedStreams.prototype.acquire;
    vi.spyOn(SharedDelayedStreams.prototype, "acquire").mockImplementation(
      function (this: SharedDelayedStreams<unknown, unknown>, ...args) {
        const lease = acquire.apply(this, args);
        lease.flush = flush;
        return lease;
      },
    );

    const { rerender } = render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 500}
        resetEpoch={0}
        onResult={() => {}}
      />,
    );
    act(() => {
      cam.emit(rawStream);
      rerender(
        <StreamProbe
          flightId={7}
          clock={clock}
          captureUt={() => 500}
          resetEpoch={1}
          onResult={() => {}}
        />,
      );
    });
    expect(flush).not.toHaveBeenCalled();

    rerender(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 500}
        resetEpoch={2}
        onResult={() => {}}
      />,
    );
    expect(flush).toHaveBeenCalledTimes(1);
  });

  // A gap in the ~1Hz capture-clock samples must not become a claim that the
  // picture has arrived. The stamp decides release entirely
  // (`DelayedPlayoutBuffer` writes every frame whose UT is at or before
  // `confirmedEdgeUt()`), so a frame stamped with a substituted 0 is older
  // than every edge and goes out at once: live video beside delayed
  // telemetry, with nothing on screen saying so.
  it("holds a frame the capture clock could not date, against the last UT the clock did produce, rather than releasing it live", async () => {
    const { FakeGenerator } = installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    // Edge at UT 10: past a fabricated 0, well short of the camera's real
    // capture UT of 500. So the two answers are distinguishable at exactly
    // this edge.
    const clock = manualClock(10);

    let ut: number | null = 500;
    render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => ut}
        onResult={() => {}}
      />,
    );
    act(() => {
      cam.emit(rawStream);
    });
    const [gen] = FakeGenerator.instances;

    const dated = fakeFrame("dated");
    track.push(dated);
    await act(async () => {});

    // The sidecar's clock goes dark mid-stream.
    ut = null;
    const undated = fakeFrame("undated");
    track.push(undated);
    await act(async () => {});

    expect(gen?.written).toEqual([]);

    // Neither is lost: both release once the edge reaches the last UT the
    // clock actually produced, which is what the undated one was held
    // against.
    act(() => {
      clock.setEdge(500);
    });
    await waitFor(() => {
      expect(gen?.written).toEqual([dated, undated]);
    });
  });

  it("with no stamp feed, as after the sidecar's offer is gone, dates frames by capture time and releases them", async () => {
    const { FakeGenerator } = installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(100);

    render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 100}
        frameStamps={undefined}
        onResult={() => {}}
      />,
    );
    act(() => {
      cam.emit(rawStream);
    });
    const [gen] = FakeGenerator.instances;
    const frame = fakeFrame("unstamped");
    track.push(frame);

    await waitFor(() => {
      expect(gen?.written).toEqual([frame]);
    });
  });

  it("dates frames from the camera's own stamps and never consults the capture clock", async () => {
    const { FakeGenerator } = installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(100);
    const listeners = new Set<(s: { rtpTimestamp: number; ut: number; epoch: number }) => void>();
    const feed: FrameStampFeed = {
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };

    // A clock sample that has run 400 s ahead of the frames: stamping from it
    // would hold every frame until the edge reached 500.
    render(
      <StreamProbe
        flightId={7}
        clock={clock}
        captureUt={() => 500}
        frameStamps={feed}
        onResult={() => {}}
      />,
    );
    act(() => {
      cam.emit(rawStream);
    });
    const [gen] = FakeGenerator.instances;

    for (const l of listeners) l({ rtpTimestamp: 3000, ut: 100, epoch: 1 });
    const frame = { ...fakeFrame("stamped"), metadata: () => ({ rtpTimestamp: 3000 }) };
    track.push(frame);

    await waitFor(() => {
      expect(gen?.written).toEqual([frame]);
    });
  });

  it("holds present-stamped frames that come through just after a camera's first order until the view reaches their stamps", async () => {
    const { FakeGenerator } = installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(100);
    const listeners = new Set<(s: { rtpTimestamp: number; ut: number; epoch: number }) => void>();
    const feed: FrameStampFeed = {
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    render(
      <StreamProbe flightId={7} clock={clock} captureUt={() => 1300} frameStamps={feed} onResult={() => {}} />,
    );
    act(() => {
      cam.emit(rawStream);
    });
    const [gen] = FakeGenerator.instances;
    const send = (rtpTimestamp: number, ut: number) => {
      for (const l of listeners) l({ rtpTimestamp, ut, epoch: 1 });
      const frame = { ...fakeFrame(`${ut}`), metadata: () => ({ rtpTimestamp }) };
      track.push(frame);
      return frame;
    };

    /* The camera showed the present; its order lands, and two present frames still come through. */
    const presentA = send(3000, 1300);
    const presentB = send(3090, 1300.03);
    await act(async () => {});
    expect(gen?.written).toEqual([]);

    act(() => {
      clock.setEdge(1300);
    });
    await waitFor(() => {
      expect(gen?.written).toEqual([presentA]);
    });
    act(() => {
      clock.setEdge(1300.03);
    });
    await waitFor(() => {
      expect(gen?.written).toEqual([presentA, presentB]);
    });
  });

  /* A picture drawn from the record is ordered to run up to a second ahead of the edge, so it moves between orders. */
  it("holds frames of the record dated ahead of the view's edge, and never shows those the edge does not reach", async () => {
    const { FakeGenerator } = installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(100);
    const listeners = new Set<(s: { rtpTimestamp: number; ut: number; epoch: number }) => void>();
    const feed: FrameStampFeed = {
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    render(
      <StreamProbe flightId={7} clock={clock} captureUt={() => 1300} frameStamps={feed} onResult={() => {}} />,
    );
    act(() => {
      cam.emit(rawStream);
    });
    const [gen] = FakeGenerator.instances;
    const send = (rtpTimestamp: number, ut: number) => {
      for (const l of listeners) l({ rtpTimestamp, ut, epoch: 1 });
      const frame = { ...fakeFrame(`${ut}`), metadata: () => ({ rtpTimestamp }) };
      track.push(frame);
      return frame;
    };

    const at = send(3000, 100);
    const ahead = send(9030, 100.07);
    send(93000, 101);
    await waitFor(() => {
      expect(gen?.written).toEqual([at]);
    });
    await act(async () => {});
    expect(gen?.written).toEqual([at]);

    /* The craft is lost with the edge here: the last frame is past it and stays unshown. */
    act(() => {
      clock.setEdge(100.5);
    });
    await waitFor(() => {
      expect(gen?.written).toEqual([at, ahead]);
    });
    await act(async () => {});
    expect(gen?.written).toEqual([at, ahead]);
  });

  it("drops present-stamped frames held after a first order when the past begins, so the past plays at its own stamps", async () => {
    const { FakeGenerator } = installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(100);
    const listeners = new Set<(s: { rtpTimestamp: number; ut: number; epoch: number }) => void>();
    const feed: FrameStampFeed = {
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    render(
      <StreamProbe flightId={7} clock={clock} captureUt={() => 1300} frameStamps={feed} onResult={() => {}} />,
    );
    act(() => {
      cam.emit(rawStream);
    });
    const [gen] = FakeGenerator.instances;
    const send = (rtpTimestamp: number, ut: number) => {
      for (const l of listeners) l({ rtpTimestamp, ut, epoch: 1 });
      const frame = { ...fakeFrame(`${ut}`), metadata: () => ({ rtpTimestamp }) };
      track.push(frame);
      return frame;
    };

    send(3000, 1300);
    send(3090, 1300.03);
    await act(async () => {});

    /* The step back to the past is a new run: what was held against the present goes. */
    const past = send(3180, 100.1);
    act(() => {
      clock.setEdge(100.1);
    });
    await waitFor(() => {
      expect(gen?.written).toEqual([past]);
    });
    act(() => {
      clock.setEdge(1301);
    });
    await act(async () => {});
    expect(gen?.written).toEqual([past]);
  });

  // Delay is a property of the CAMERA, not the viewer. Two consumers of one
  // camera (e.g. a CameraFeed and the docking-HUD backdrop) must share ONE
  // delayed pipeline: a MediaStreamTrack admits only one
  // MediaStreamTrackProcessor, and two viewers showing DIFFERENT delays of the
  // same lens would be incoherent anyway. Proven at the hook boundary here;
  // the cache mechanics live in `shared-delayed-streams.test.ts`.
  it("two consumers of ONE camera share a single processor and see the same delayed output", () => {
    const { FakeProcessor, FakeGenerator } = installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    const clock = manualClock(0);

    let resultA: DelayedPlayoutResult | "unset" = "unset";
    let resultB: DelayedPlayoutResult | "unset" = "unset";
    render(
      <>
        <StreamProbe
          flightId={7}
          clock={clock}
          captureUt={() => 100}
          onResult={(r) => {
            resultA = r;
          }}
        />
        <StreamProbe
          flightId={7}
          clock={clock}
          captureUt={() => 100}
          onResult={(r) => {
            resultB = r;
          }}
        />
      </>,
    );

    act(() => {
      cam.emit(rawStream); // the SAME MediaStream object reaches both consumers
    });

    // ONE processor / generator for the shared track, not two colliding ones.
    expect(FakeProcessor.instances).toHaveLength(1);
    expect(FakeGenerator.instances).toHaveLength(1);
    // Both consumers see a delayed stream, and it is the SAME object.
    expect(resultA).toMatchObject({ kind: "delayed" });
    expect(resultB).toMatchObject({ kind: "delayed" });
    expect(delayedStream(resultA)).toBe(delayedStream(resultB));
  });

  it("a feed mounted anew on the same camera under a different clock reads that clock, not the one the pipeline it replaced was built with", async () => {
    const { FakeGenerator } = installFakeWebCodecs();
    const track = fakeControllableVideoTrack();
    const rawStream = fakeVideoStream(track);
    const cam = fakeCameraHandle(null);
    registerFakeKerbcastSource(cam);
    // The first screen's clock stops receiving samples when its provider is gone.
    const deadClock = manualClock(10);
    const liveClock = manualClock(1000);

    const first = render(
      <StreamProbe
        flightId={7}
        clock={deadClock}
        captureUt={() => 500}
        onResult={() => {}}
      />,
    );
    act(() => {
      cam.emit(rawStream);
    });
    track.push(fakeFrame("before"));
    await act(async () => {});
    first.unmount();

    render(
      <StreamProbe
        flightId={7}
        clock={liveClock}
        captureUt={() => 500}
        onResult={() => {}}
      />,
    );
    const after = fakeFrame("after");
    track.push(after);
    await act(async () => {});

    await waitFor(() => {
      expect(FakeGenerator.instances.flatMap((g) => g.written)).toContain(
        after,
      );
    });
  });

  it("a SECOND, different camera builds its own independent processor (both delayed simultaneously)", () => {
    const { FakeProcessor } = installFakeWebCodecs();
    const trackA = fakeControllableVideoTrack();
    const trackB = fakeControllableVideoTrack();
    const streamA = fakeVideoStream(trackA);
    const streamB = fakeVideoStream(trackB);
    const camA = fakeCameraHandle(streamA);
    const camB = fakeCameraHandle(streamB);
    // A source that hands out a DIFFERENT camera per flightId, so the two
    // probes resolve two distinct raw MediaStreams (distinct cache keys).
    registerUplinkHandle("kerbcast", {
      id: "kerbcast",
      getClient: () => ({
        camera: (id: number) => (id === 7 ? camA : camB),
      }),
      subscribeCamera: () => {},
      unsubscribeCamera: () => {},
    });
    const clock = manualClock(0);

    let resultA: DelayedPlayoutResult | "unset" = "unset";
    let resultB: DelayedPlayoutResult | "unset" = "unset";
    render(
      <>
        <StreamProbe
          flightId={7}
          clock={clock}
          captureUt={() => 100}
          onResult={(r) => {
            resultA = r;
          }}
        />
        <StreamProbe
          flightId={8}
          clock={clock}
          captureUt={() => 100}
          onResult={(r) => {
            resultB = r;
          }}
        />
      </>,
    );

    // Two independent processors: the normal multi-camera case works, and the
    // per-camera keying doesn't collapse distinct cameras into one pipeline.
    expect(FakeProcessor.instances).toHaveLength(2);
    expect(resultA).toMatchObject({ kind: "delayed" });
    expect(resultB).toMatchObject({ kind: "delayed" });
    expect(delayedStream(resultA)).not.toBe(delayedStream(resultB));
  });
});
