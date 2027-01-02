/**
 * Backend 0: encoded transform on the receiver. Proves the wiring is real: when
 * the caller gives an encoded target and `RTCRtpScriptTransform` exists, this
 * backend is tried first and, on success, surfaces `raw` itself (unchanged) as
 * the delayed stream, no new track, the delay happens in place upstream of
 * decode.
 *
 * Deliberately A separate file from `useKerbcastStream.delay.test.tsx`:
 * `kerbcastDelayWorkerClient.ts` caches its shared `Worker` in module-level
 * state (`getSharedWorker()`, `sharedWorker !== undefined` short-circuit):
 * once any test in a given module graph resolves it to `null` (because
 * `Worker` was undefined in jsdom at that moment), every later test in the
 * same file inherits that cached `null`, even after stubbing `Worker`.
 * Vitest gives each test file its own fresh module graph by default, so a
 * separate file is the correct isolation boundary here, not reordering
 * (fragile to future edits) and not `vi.resetModules()` (this module has no
 * exported reset hook, and reaching into its internals would be more
 * fragile than just not sharing the file).
 */

import type { DelayClockLike } from "@ksp-gonogo/sitrep-sdk";
import { clearRegistry, registerUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import {
  clearUplinkHandles,
  render,
  renderHook,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import {
  type CaptureClockSample,
  DEFAULT_PACING_MAX_LEAD_SECONDS,
  type EncodedFrameDelayHandle,
} from "@ksp-gonogo/sitrep-sdk/media";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  type DelayedPlayoutResult,
  ENCODED_HOLD_MAX_BYTES,
  FIRST_KEYFRAME_WAIT_MS,
  type EncodedDelayTarget,
  PIPELINE_RELEASE_GRACE_MS,
  useDelayedPlayout,
  useEncodedDelayTarget,
  useKerbcastStream,
} from "./useKerbcastStream.js";

// Testing Library auto-cleans the DOM after every test, no manual
// cleanup() needed here, only the registry/global teardown this file
// actually owns.
afterEach(() => {
  clearRegistry();
  clearUplinkHandles();
  vi.unstubAllGlobals();
});

function manualClock(initialEdge = Number.NEGATIVE_INFINITY): DelayClockLike & {
  setEdge(v: number): void;
  snapshot(): unknown;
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
    // Backend 0 (like backend 2) only attempts when the clock is
    // snapshot()-capable: see useKerbcastStream.ts's module doc.
    snapshot: () => ({
      epoch: 0,
      anchorWall: undefined,
      anchorUt: undefined,
      maxSampleUt: Number.NEGATIVE_INFINITY,
      delaySeconds: 0,
      warpRate: 1,
      slackSeconds: 0,
    }),
  };
}

/**
 * Minimal fake `Worker`: `getSharedWorker()` is shared, module-level
 * state (`kerbcastDelayWorkerClient.ts`), so stubbing `Worker` to make
 * Backend 0 reachable also makes Backend 2 (`createWorkerFrameDelayStream`)
 * reachable if Backend 0 falls through: it awaits a `pipelineReady`/
 * `pipelineError` reply that a truly no-op fake would never send, hanging
 * the test forever at `{kind: "connecting"}`. Replying `pipelineError`
 * immediately to any `createPipeline` message keeps Backend 2 resolving
 * to `"unavailable"` quickly instead, matching what a real browser without
 * genuine worker-side track support would do. Backend 0
 * (`attachEncodedWorkerFrameDelay`) never awaits a reply at all (see
 * `kerbcastDelayWorkerClient.ts`'s doc on why that attach is effectively
 * synchronous), so this only matters for tests that fall through to
 * Backend 2.
 */
class FakeWorker {
  static posted: Array<{ type?: string; pipelineId?: string }> = [];
  static instances: FakeWorker[] = [];
  onmessage: ((ev: MessageEvent) => void) | null = null;
  constructor() {
    FakeWorker.instances.push(this);
  }

  /** Reports a lead limit for a pipeline, as the worker's pacer does. */
  static reportLeadLimit(pipelineId: string, seconds: number) {
    for (const worker of FakeWorker.instances) {
      worker.onmessage?.({
        data: { type: "pipelineLeadLimit", pipelineId, seconds },
      } as MessageEvent);
    }
  }

  /** Reports an error of a running pipeline, as the worker does: as text. */
  static reportError(pipelineId: string, reason: string) {
    for (const worker of FakeWorker.instances) {
      worker.onmessage?.({
        data: { type: "pipelineNonFatalError", pipelineId, reason },
      } as MessageEvent);
    }
  }
  postMessage(msg: { type?: string; pipelineId?: string }) {
    FakeWorker.posted.push(msg);
    if (msg?.type === "createPipeline") {
      queueMicrotask(() => {
        this.onmessage?.({
          data: {
            type: "pipelineError",
            pipelineId: msg.pipelineId,
            reason: "fake worker: no real pipeline support in this test",
          },
        } as MessageEvent);
      });
    }
  }
}

function TargetedStreamProbe({
  shown,
  target,
  clock,
  onResult,
}: {
  shown: MediaStream | null;
  target: EncodedDelayTarget | null;
  clock: DelayClockLike;
  onResult: (r: DelayedPlayoutResult) => void;
}): null {
  const result = useDelayedPlayout(shown, {
    view: clock,
    captureUt: () => 10,
    encodedTarget: target,
  });
  onResult(result);
  return null;
}

/** A camera shown through kerbcast's noise canvas: `shown` is the canvas, and the delay is wanted on the WebRTC track behind it. */
function CameraProbe({
  flightId,
  clock,
  onResult,
  getCaptureSample,
}: {
  flightId: number;
  clock: DelayClockLike;
  onResult: (r: DelayedPlayoutResult) => void;
  getCaptureSample?: () => CaptureClockSample;
}): null {
  const shown = useKerbcastStream(flightId);
  const target = useEncodedDelayTarget(flightId);
  const result = useDelayedPlayout(shown, {
    view: clock,
    captureUt: () => 10,
    getCaptureSample,
    encodedTarget: target,
  });
  onResult(result);
  return null;
}

function stubTransforms() {
  class FakeRTCRtpScriptTransform {
    static instances: FakeRTCRtpScriptTransform[] = [];
    constructor(
      public worker: unknown,
      public options: unknown,
    ) {
      FakeRTCRtpScriptTransform.instances.push(this);
    }
  }
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("RTCRtpScriptTransform", FakeRTCRtpScriptTransform);
  return FakeRTCRtpScriptTransform;
}

const fakeStream = () =>
  ({ getVideoTracks: () => [{}] }) as unknown as MediaStream;
const fakeReceiver = () =>
  ({ transform: null }) as unknown as RTCRtpReceiver & { transform: unknown };
const targetOn = (receiver: RTCRtpReceiver & { transform: unknown }) => ({
  key: {},
  receiver,
  attach: (install: (r: RTCRtpReceiver) => EncodedFrameDelayHandle | null) =>
    install(receiver),
});

describe("useDelayedPlayout with an encoded target behind the shown stream", () => {
  it("attaches the transform to the target's receiver and surfaces the shown stream unchanged", async () => {
    const Transform = stubTransforms();
    const shown = fakeStream();
    const receiver = fakeReceiver();

    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <TargetedStreamProbe
        shown={shown}
        target={targetOn(receiver)}
        clock={manualClock()}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );

    await waitFor(() => {
      expect(latest).toMatchObject({ kind: "delayed" });
    });
    expect(Transform.instances).toHaveLength(1);
    expect(receiver.transform).toBe(Transform.instances[0]);
    expect((latest as unknown as { stream: MediaStream }).stream).toBe(shown);
  });

  it("asks the worker for frame totals every time, so a playtest log always carries them", async () => {
    const Transform = stubTransforms();
    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <TargetedStreamProbe
        shown={fakeStream()}
        target={targetOn(fakeReceiver())}
        clock={manualClock()}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );
    await waitFor(() => {
      expect(latest).toMatchObject({ kind: "delayed" });
    });

    const [only] = Transform.instances as unknown as Array<{
      options: { statsIntervalMs?: number };
    }>;
    expect(only?.options.statsIntervalMs).toBeGreaterThan(0);
  });

  describe("when the receiver's frames end while the delay still holds some", () => {
    const ENDED =
      "Error: the frame source ended after 205 frames while the delay was still running";
    const WRITE_TO_CLOSED =
      "InvalidStateError: Failed to execute 'write' on 'WritableStreamDefaultWriter': Invalid state.";

    async function runningPipeline() {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      onTestFinished(() => warn.mockRestore());
      const Transform = stubTransforms();
      let latest: DelayedPlayoutResult | "unset" = "unset";
      render(
        <TargetedStreamProbe
          shown={fakeStream()}
          target={targetOn(fakeReceiver())}
          clock={manualClock()}
          onResult={(r) => {
            latest = r;
          }}
        />,
      );
      await waitFor(() => {
        expect(latest).toMatchObject({ kind: "delayed" });
      });
      const { pipelineId } = Transform.instances[0]?.options as { pipelineId: string };
      return {
        report: (reason: string) => FakeWorker.reportError(pipelineId, reason),
        warnings: () =>
          warn.mock.calls
            .map((call) => JSON.stringify(call))
            .filter((text) => text.includes("frame pipeline error")),
      };
    }

    it("warns of the end once, and not of each held frame that no longer has anywhere to go", async () => {
      const { report, warnings } = await runningPipeline();
      report(ENDED);
      for (let i = 0; i < 10; i += 1) report(WRITE_TO_CLOSED);
      expect(warnings()).toHaveLength(1);
      expect(warnings()[0]).toContain("the frame source ended");
    });

    it("still warns of a frame it could not write while the frames keep coming", async () => {
      const { report, warnings } = await runningPipeline();
      report(WRITE_TO_CLOSED);
      expect(warnings()).toHaveLength(1);
    });

    it("still warns of any other error after the end", async () => {
      const { report, warnings } = await runningPipeline();
      report(ENDED);
      report("TypeError: frame has no timestamp");
      expect(warnings()).toHaveLength(2);
    });
  });

  it("falls through to the next backend, never throwing, when the transform cannot be built", async () => {
    class ThrowingTransform {
      constructor() {
        throw new Error("receiver already has a transform");
      }
    }
    vi.stubGlobal("Worker", FakeWorker);
    vi.stubGlobal("RTCRtpScriptTransform", ThrowingTransform);

    let latest: DelayedPlayoutResult | "unset" = "unset";
    expect(() => {
      render(
        <TargetedStreamProbe
          shown={fakeStream()}
          target={targetOn(fakeReceiver())}
          clock={manualClock()}
          onResult={(r) => {
            latest = r;
          }}
        />,
      );
    }).not.toThrow();

    // No WebCodecs here either, so every backend is out.
    await waitFor(() => {
      expect(latest).toMatchObject({ kind: "unavailable" });
    });
  });

  it("does not try the encoded transform without a target", async () => {
    const Transform = stubTransforms();

    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <TargetedStreamProbe
        shown={fakeStream()}
        target={null}
        clock={manualClock()}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );

    await waitFor(() => {
      expect(latest).toMatchObject({ kind: "unavailable" });
    });
    expect(Transform.instances).toHaveLength(0);
  });

  it("moves the delay to the new receiver when the target changes behind the same canvas", async () => {
    const Transform = stubTransforms();
    const canvas = fakeStream();
    const first = targetOn(fakeReceiver());
    const second = targetOn(fakeReceiver());
    const clock = manualClock();

    let latest: DelayedPlayoutResult | "unset" = "unset";
    const onResult = (r: DelayedPlayoutResult) => {
      latest = r;
    };
    const { rerender } = render(
      <TargetedStreamProbe
        shown={canvas}
        target={first}
        clock={clock}
        onResult={onResult}
      />,
    );
    await waitFor(() => {
      expect(first.receiver.transform).not.toBeNull();
    });

    rerender(
      <TargetedStreamProbe
        shown={canvas}
        target={second}
        clock={clock}
        onResult={onResult}
      />,
    );
    await waitFor(() => {
      expect(second.receiver.transform).toBe(Transform.instances[1]);
    });
    expect(first.receiver.transform).toBeNull();
    expect((latest as unknown as { stream: MediaStream }).stream).toBe(canvas);
  });

  it("keeps one attachment while the canvas behind it is replaced, and shows the new canvas", async () => {
    const Transform = stubTransforms();
    const target = targetOn(fakeReceiver());
    const clock = manualClock();
    const before = fakeStream();
    const after = fakeStream();

    let latest: DelayedPlayoutResult | "unset" = "unset";
    const onResult = (r: DelayedPlayoutResult) => {
      latest = r;
    };
    const { rerender } = render(
      <TargetedStreamProbe
        shown={before}
        target={target}
        clock={clock}
        onResult={onResult}
      />,
    );
    await waitFor(() => {
      expect(latest).toMatchObject({ kind: "delayed" });
    });
    rerender(
      <TargetedStreamProbe
        shown={after}
        target={target}
        clock={clock}
        onResult={onResult}
      />,
    );
    expect((latest as unknown as { stream: MediaStream }).stream).toBe(after);
    expect(Transform.instances).toHaveLength(1);
  });

  it("is connecting while the target is known and nothing is shown yet", async () => {
    stubTransforms();

    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <TargetedStreamProbe
        shown={null}
        target={targetOn(fakeReceiver())}
        clock={manualClock()}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );
    await waitFor(() => {
      expect(latest).toEqual({ kind: "connecting" });
    });
  });
});


describe("useEncodedDelayTarget, an older attach disposed late", () => {
  it("leaves the newer attach's delay installed, and clears it once the newer one goes", () => {
    const installs: unknown[] = [];
    const cam = {
      mediaStream: fakeStream(),
      on: () => () => {},
      setEncodedTransform: (factory: unknown) => {
        installs.push(factory);
      },
    };
    registerUplinkHandle("kerbcast", {
      id: "kerbcast",
      getClient: () => ({ encodedTransformPath: "script", camera: () => cam, on: () => () => {} }),
      subscribeCamera: () => {},
      unsubscribeCamera: () => {},
    });
    const install = (receiver: RTCRtpReceiver) => {
      (receiver as unknown as { transform: unknown }).transform = {};
      return { dispose() {}, flush() {}, leadLimitSeconds: () => 0 };
    };
    const { result } = renderHook(() => useEncodedDelayTarget(7));
    const target = result.current;
    if (!target) throw new Error("no encoded delay target");

    const older = target.attach(install, () => 0);
    const newer = target.attach(install, () => 0);
    const newerFactory = installs[installs.length - 1];
    older?.dispose();
    expect(installs[installs.length - 1]).toBe(newerFactory);
    expect(installs).not.toContain(null);

    newer?.dispose();
    expect(installs[installs.length - 1]).toBeNull();
  });
});

describe("useEncodedDelayTarget, through Kerbcast's setEncodedTransform", () => {
  type Factory = (ctx: { flightId: number; path: string }) => unknown;

  /** A Kerbcast client whose camera shows `canvas` and records what it is told to install. */
  function registerKerbcast(opts: {
    canvas: MediaStream;
    path: "script" | "streams" | null;
    state?: unknown;
    slotBinding?: () => object | null;
    stamps?: boolean;
  }) {
    const installs: Array<Factory | null> = [];
    const options: Array<{ holdMs?: () => number } | undefined> = [];
    const holdsAtInstall: Array<number | undefined> = [];
    const stateListeners: Array<(state: unknown) => void> = [];
    const errorListeners: Array<(error: unknown) => void> = [];
    const cam = {
      flightId: 7,
      mediaStream: opts.canvas,
      state: opts.state,
      on: (event: string, cb: (state: unknown) => void) => {
        if (event === "change") stateListeners.push(cb);
        return () => {};
      },
      setEncodedTransform: (
        factory: Factory | null,
        opt?: { holdMs?: () => number },
      ) => {
        installs.push(factory);
        options.push(opt);
        holdsAtInstall.push(opt?.holdMs?.());
      },
    };
    const client = {
      encodedTransformPath: opts.path,
      camera: () => cam,
      on: (_event: string, cb: (error: unknown) => void) => {
        errorListeners.push(cb);
        return () => {};
      },
    };
    registerUplinkHandle("kerbcast", {
      id: "kerbcast",
      getClient: () => client,
      slotBinding: opts.slotBinding,
      stampsOffered: () => opts.stamps === true,
      subscribeCamera: () => {},
      unsubscribeCamera: () => {},
    });
    return {
      installs,
      options,
      holdsAtInstall,
      cam,
      change(state: unknown) {
        cam.state = state;
        for (const cb of stateListeners) cb(state);
      },
      fail(error: unknown) {
        for (const cb of errorListeners) cb(error);
      },
    };
  }

  /** The hold told is `ms` with the keyframe wait, and the little time the test itself has taken since the feed began. */
  function expectHold(told: { holdMs?: () => number } | undefined, ms: number) {
    const over = (told?.holdMs?.() ?? Number.NaN) - ms - FIRST_KEYFRAME_WAIT_MS;
    expect(over).toBeGreaterThanOrEqual(0);
    expect(over).toBeLessThan(900);
  }

  it("with static on, hands Kerbcast the delay for the camera's receiver and shows the canvas", async () => {
    const Transform = stubTransforms();
    const canvas = fakeStream();
    const { installs } = registerKerbcast({ canvas, path: "script" });

    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <CameraProbe
        flightId={7}
        clock={manualClock()}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );

    await waitFor(() => {
      expect(latest).toMatchObject({ kind: "delayed" });
    });
    expect((latest as unknown as { stream: MediaStream }).stream).toBe(canvas);
    expect(installs).toHaveLength(1);
    const installed = installs[0]?.({ flightId: 7, path: "script" });
    expect(installed).toBeInstanceOf(Transform);
    expect(Transform.instances).toHaveLength(2);
    expect(installed).toBe(Transform.instances[1]);
    expect(installed).not.toBe(Transform.instances[0]);
  });

  it("tells Kerbcast how long a frame can be held: the delay from the clock edge and warp rate, plus the default lead limit before a pipeline is installed", async () => {
    stubTransforms();
    const { options } = registerKerbcast({ canvas: fakeStream(), path: "script" });
    const clock = manualClock(6);
    // atMs in the future keeps the interpolated capture UT at the sample's own 10
    const sample = { ut: 10, warpRate: 2, atMs: performance.now() + 1e9 };

    render(
      <CameraProbe
        flightId={7}
        clock={clock}
        getCaptureSample={() => sample}
        onResult={() => {}}
      />,
    );

    await waitFor(() => {
      expect(options[0]?.holdMs).toBeTypeOf("function");
    });
    const lead = DEFAULT_PACING_MAX_LEAD_SECONDS * 1000;
    expectHold(options[0], 2000 + lead);
    clock.setEdge(8);
    expectHold(options[0], 1000 + lead);
    clock.setEdge(12);
    expectHold(options[0], lead);
  });

  /* Kerbcast reads the hold of a transform as it takes it off a receiver, by
     when the feed's clock has gone, and replaces the next one on that receiver
     unchecked where it is unknown. It need not have asked before then. */
  it("still says how long a frame was held as the transform comes off a feed that has gone", async () => {
    stubTransforms();
    const { installs, options } = registerKerbcast({
      canvas: fakeStream(),
      path: "script",
    });
    const sample = { ut: 10, warpRate: 1, atMs: performance.now() + 1e9 };
    const getCaptureSample = vi.fn(() => sample);
    const view = render(
      <CameraProbe
        flightId={7}
        clock={manualClock(6)}
        getCaptureSample={getCaptureSample}
        onResult={() => {}}
      />,
    );
    await waitFor(() => {
      expect(installs[0]).toBeTypeOf("function");
    });
    installs[0]?.({ flightId: 7, path: "script" });
    getCaptureSample.mockClear();
    await waitFor(() => {
      expect(getCaptureSample).toHaveBeenCalled();
    });

    view.unmount();
    await waitFor(() => {
      expect(installs.at(-1)).toBeNull();
    });

    expectHold(options[0], 4000 + DEFAULT_PACING_MAX_LEAD_SECONDS * 1000);
  });

  it("holds for the delay plus the lead limit the installed pipeline reports", async () => {
    const Transform = stubTransforms();
    const { installs, options } = registerKerbcast({
      canvas: fakeStream(),
      path: "script",
    });
    const clock = manualClock(6);
    const sample = { ut: 10, warpRate: 2, atMs: performance.now() + 1e9 };

    render(
      <CameraProbe
        flightId={7}
        clock={clock}
        getCaptureSample={() => sample}
        onResult={() => {}}
      />,
    );

    await waitFor(() => {
      expect(options[0]?.holdMs).toBeTypeOf("function");
    });
    expectHold(options[0], 2000 + 2000);

    installs[0]?.({ flightId: 7, path: "script" });
    const { pipelineId } = Transform.instances[
      Transform.instances.length - 1
    ]?.options as { pipelineId: string };
    FakeWorker.reportLeadLimit(pipelineId, 2);
    expectHold(options[0], 2000 + 2000);

    FakeWorker.reportLeadLimit(pipelineId, 9.5);
    expectHold(options[0], 2000 + 9500);
  });

  /* Kerbcast replaces a transform, and everything it holds, once packets have
     arrived with no frame decoded for the hold plus 2 s. */
  it.each([
    ["at 0.956 of real time", () => 0.956],
    ["at half of real time", () => 0.5],
    ["slower only once the wait has begun", (s: number) => (s < 60 ? 1 : 0.4)],
    ["paused for a minute", (s: number) => (s > 60 && s < 120 ? 0 : 1)],
  ])("lets the first picture come due before Kerbcast gives up on it: a game running %s", async (_name, rateAt) => {
    stubTransforms();
    const { options } = registerKerbcast({ canvas: fakeStream(), path: "script" });
    const delay = 176;
    const loadUt = 1000;
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    const clock = manualClock(loadUt - delay);
    let ut = loadUt;
    render(
      <CameraProbe
        flightId={7}
        clock={clock}
        getCaptureSample={() => ({ ut, warpRate: 1, atMs: performance.now() })}
        onResult={() => {}}
      />,
    );
    await waitFor(() => {
      expect(options[0]?.holdMs).toBeTypeOf("function");
    });

    const firstKeyframeSeconds = 3.4;
    const step = 0.25;
    let firstPictureUt = Number.POSITIVE_INFINITY;
    let gaveUpAt: number | null = null;
    let dueAt: number | null = null;
    for (let s = 0; s < 1000 && gaveUpAt === null; s += step) {
      now.mockReturnValue(s * 1000);
      clock.setEdge(ut - delay);
      if (s >= firstKeyframeSeconds) firstPictureUt = Math.min(firstPictureUt, ut);
      if (dueAt === null && ut - delay >= firstPictureUt) dueAt = s;
      if (s * 1000 > (options[0]?.holdMs?.() ?? Number.NaN) + 2000) gaveUpAt = s;
      ut += rateAt(s) * step;
    }
    now.mockRestore();

    expect(dueAt).not.toBeNull();
    expect(gaveUpAt).not.toBeNull();
    /* And a feed that never decodes is still renewed soon after. */
    expect((gaveUpAt ?? 0) - (dueAt ?? 0)).toBeGreaterThan(2);
    expect((gaveUpAt ?? 0) - (dueAt ?? 0)).toBeLessThan(30);
  });

  /* Kerbcast reads the hold as it installs, and replaces a transform whose hold
     it could not read as soon as packets arrive, losing the keyframe in it. */
  it("says how long a frame can be held at the moment the transform is handed over", async () => {
    stubTransforms();
    const { options, holdsAtInstall } = registerKerbcast({
      canvas: fakeStream(),
      path: "script",
    });
    const sample = { ut: 10, warpRate: 2, atMs: performance.now() + 1e9 };

    render(
      <CameraProbe
        flightId={7}
        clock={manualClock(6)}
        getCaptureSample={() => sample}
        onResult={() => {}}
      />,
    );

    await waitFor(() => {
      expect(options[0]?.holdMs).toBeTypeOf("function");
    });
    expectHold(
      { holdMs: () => holdsAtInstall[0] ?? Number.NaN },
      2000 + DEFAULT_PACING_MAX_LEAD_SECONDS * 1000,
    );
  });

  it("reports the hold as unknown while the capture clock has no time", async () => {
    stubTransforms();
    const { options } = registerKerbcast({ canvas: fakeStream(), path: "script" });

    render(<CameraProbe flightId={7} clock={manualClock(6)} onResult={() => {}} />);

    await waitFor(() => {
      expect(options[0]?.holdMs).toBeTypeOf("function");
    });
    expect(options[0]?.holdMs?.()).toBeNaN();
  });

  it("holds the encoded video for minutes rather than the worker's default cap", async () => {
    const Transform = stubTransforms();
    registerKerbcast({ canvas: fakeStream(), path: "script" });

    render(
      <CameraProbe flightId={7} clock={manualClock()} onResult={() => {}} />,
    );

    await waitFor(() => {
      expect(Transform.instances).toHaveLength(1);
    });
    expect(Transform.instances[0]?.options).toMatchObject({
      maxBufferedBytes: ENCODED_HOLD_MAX_BYTES,
    });
  });

  it("makes a fresh transform for each receiver the camera lands on, retiring the previous pipeline", async () => {
    const Transform = stubTransforms();
    FakeWorker.posted = [];
    const { installs } = registerKerbcast({
      canvas: fakeStream(),
      path: "script",
    });

    render(<CameraProbe flightId={7} clock={manualClock()} onResult={() => {}} />);
    await waitFor(() => {
      expect(installs).toHaveLength(1);
    });
    const factory = installs[0];
    const first = factory?.({ flightId: 7, path: "script" });
    const second = factory?.({ flightId: 7, path: "script" });

    expect(second).toBeInstanceOf(Transform);
    expect(second).not.toBe(first);
    const [firstOptions] = Transform.instances.map(
      (t) => (t as unknown as { options: { pipelineId: string } }).options,
    );
    expect(FakeWorker.posted).toContainEqual({
      type: "dispose",
      pipelineId: firstOptions?.pipelineId,
    });
  });

  describe("when Kerbcast asks for the transform of a network again", () => {
    async function networkFeed({ stamps = true } = {}) {
      const Transform = stubTransforms();
      FakeWorker.posted = [];
      let slot: object = {};
      const state = {
        flightId: 7,
        attach: 1,
        vesselName: "Relay watch",
        commandCentre: { stationId: "ground:vessel:1", network: { state: "ok", vantages: [] } },
      };
      const kerbcast = registerKerbcast({
        canvas: fakeStream(),
        path: "script",
        state,
        slotBinding: () => slot,
        stamps,
      });
      render(<CameraProbe flightId={7} clock={manualClock()} onResult={() => {}} />);
      await waitFor(() => {
        expect(kerbcast.installs).toHaveLength(1);
      });
      const ask = () => kerbcast.installs.at(-1)?.({ flightId: 7, path: "script" });
      const first = ask();
      const heldBy = (Transform.instances.at(-1) as unknown as { options: { pipelineId: string } })
        .options.pipelineId;
      return {
        first,
        ask,
        disposed: () =>
          FakeWorker.posted.some((m) => m.type === "dispose" && m.pipelineId === heldBy),
        /* Kerbcast tells the camera's state before it asks for the transform. */
        now: (change: object) => kerbcast.change({ ...kerbcast.cam.state as object, ...change }),
        rebind: () => {
          slot = {};
        },
        fail: () => kerbcast.fail({ message: "no", source: "client", flightId: 7 }),
        installs: kerbcast.installs,
      };
    }

    it("hands back the running delay, with the frames it holds, after each rename", async () => {
      const feed = await networkFeed();
      feed.now({ attach: 2, vesselName: "Relay eye" });
      expect(feed.ask()).toBe(feed.first);
      feed.now({ attach: 3, vesselName: "Relay three" });
      expect(feed.ask()).toBe(feed.first);
      expect(feed.disposed()).toBe(false);
    });

    it("hands it back when the renamed network comes back on another member", async () => {
      const feed = await networkFeed();
      feed.now({
        attach: 2,
        vesselName: "Relay eye",
        commandCentre: { stationId: "ground:vessel:2", network: { state: "ok", vantages: [] } },
      });
      expect(feed.ask()).toBe(feed.first);
    });

    it.each([
      ["the network under the same name", {}],
      [
        "it on another member",
        { commandCentre: { stationId: "ground:vessel:2", network: { state: "ok", vantages: [] } } },
      ],
      ["a camera that is no network", { vesselName: "Kerbal X", commandCentre: undefined }],
    ])("hands it back when a change of scene attaches %s again", async (_, change) => {
      const feed = await networkFeed();
      feed.now({ attach: 2, ...change });
      expect(feed.ask()).toBe(feed.first);
      expect(feed.disposed()).toBe(false);
    });

    it("makes a new one when no stamp would say that the game has gone back", async () => {
      const feed = await networkFeed({ stamps: false });
      feed.now({ attach: 2 });
      expect(feed.ask()).not.toBe(feed.first);
      expect(feed.disposed()).toBe(true);
    });

    it("makes a new one in a browser that refuses the running one", async () => {
      const feed = await networkFeed();
      feed.now({ attach: 2, vesselName: "Relay eye" });
      expect(feed.ask()).toBe(feed.first);
      const before = feed.installs.length;
      feed.fail();
      expect(feed.installs).toHaveLength(before + 1);
      expect(feed.ask()).not.toBe(feed.first);
      expect(feed.disposed()).toBe(true);
    });

    it("leaves the delay alone on an error that is not about handing it back", async () => {
      const feed = await networkFeed();
      feed.now({ attach: 2, vesselName: "Relay eye" });
      feed.ask();
      await Promise.resolve();
      const before = feed.installs.length;
      feed.fail();
      expect(feed.installs).toHaveLength(before);
    });

    it("makes a new one when nothing decoded through the last", async () => {
      const feed = await networkFeed();
      expect(feed.ask()).not.toBe(feed.first);
      expect(feed.disposed()).toBe(true);
    });

    it("makes a new one when the renamed network has moved to another slot or connection", async () => {
      const feed = await networkFeed();
      feed.rebind();
      feed.now({ attach: 2, vesselName: "Relay eye" });
      expect(feed.ask()).not.toBe(feed.first);
      expect(feed.disposed()).toBe(true);
    });
  });

  it("keeps the delay on the receiver when a feed is mounted anew for the same camera", async () => {
    stubTransforms();
    FakeWorker.posted = [];
    const { installs } = registerKerbcast({
      canvas: fakeStream(),
      path: "script",
    });
    const clock = manualClock();

    const first = render(
      <CameraProbe flightId={7} clock={clock} onResult={() => {}} />,
    );
    await waitFor(() => {
      expect(installs).toHaveLength(1);
    });
    first.unmount();
    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <CameraProbe
        flightId={7}
        clock={clock}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, PIPELINE_RELEASE_GRACE_MS + 50));

    expect(installs).toHaveLength(1);
    expect(latest).toMatchObject({ kind: "delayed" });
  });

  it("detaches from Kerbcast when the last consumer goes", async () => {
    stubTransforms();
    const { installs } = registerKerbcast({
      canvas: fakeStream(),
      path: "script",
    });

    const { unmount } = render(
      <CameraProbe flightId={7} clock={manualClock()} onResult={() => {}} />,
    );
    await waitFor(() => {
      expect(installs).toHaveLength(1);
    });
    unmount();

    await waitFor(() => {
      expect(installs).toHaveLength(2);
    });
    expect(installs[1]).toBeNull();
  });

  it.each([
    "streams",
    null,
  ] as const)("leaves the delay to the shown stream where Kerbcast's install path is %s", async (path) => {
    const Transform = stubTransforms();
    const { installs } = registerKerbcast({ canvas: fakeStream(), path });

    let latest: DelayedPlayoutResult | "unset" = "unset";
    render(
      <CameraProbe
        flightId={7}
        clock={manualClock()}
        onResult={(r) => {
          latest = r;
        }}
      />,
    );

    await waitFor(() => {
      expect(latest).toMatchObject({ kind: "unavailable" });
    });
    expect(installs).toHaveLength(0);
    expect(Transform.instances).toHaveLength(0);
  });
});
