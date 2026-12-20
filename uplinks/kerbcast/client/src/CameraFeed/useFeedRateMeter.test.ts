import type { CameraState } from "@ksp-gonogo/kerbcast";
import { registerUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import { act, renderHook } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { feedRung, RATE_LOG_MS, useFeedRateMeter } from "./useFeedRateMeter.js";

const { info, tag } = vi.hoisted(() => {
  const info = vi.fn();
  return { info, tag: vi.fn(() => ({ info })) };
});

vi.mock("@ksp-gonogo/sitrep-sdk", async (original) => ({
  ...(await original<typeof import("@ksp-gonogo/sitrep-sdk")>()),
  logger: { tag },
}));

let bytes = 0;

function clientReceiving() {
  const client = {
    inboundVideoStats: async () =>
      new Map([[7, { packetsReceived: 1, bytesReceived: bytes, framesReceived: 1, framesDecoded: 1, jitter: 0, framesPerSecond: 0 }]]),
  };
  registerUplinkHandle("kerbcast", { getClient: () => client } as never);
}

const camera = (render: number, asked: number) =>
  ({ renderWidth: render, renderHeight: render, operatorWidth: asked, operatorHeight: asked }) as CameraState;

beforeEach(() => {
  vi.useFakeTimers();
  bytes = 0;
  clientReceiving();
});

afterEach(() => {
  vi.useRealTimers();
  info.mockClear();
});

describe("feedRung", () => {
  it("is full at the size asked for and reduced below it", () => {
    expect(feedRung(camera(384, 384))).toBe("full");
    expect(feedRung(camera(192, 384))).toBe("reduced");
    expect(feedRung(undefined)).toBe("unknown");
  });
});

describe("useFeedRateMeter", () => {
  it("logs the received kilobits per second and the rung every five seconds", async () => {
    renderHook(() => useFeedRateMeter(7, camera(192, 384)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    bytes = 625_000;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RATE_LOG_MS);
    });
    expect(tag).toHaveBeenCalledWith("kerbcast:rate");
    expect(info).toHaveBeenCalledWith("cam=7 rung=reduced kbps=1000");
  });

  it("logs nothing when the counter goes backwards", async () => {
    bytes = 1_000_000;
    renderHook(() => useFeedRateMeter(7, camera(384, 384)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    bytes = 10;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RATE_LOG_MS);
    });
    expect(info).not.toHaveBeenCalled();
  });

  it("logs nothing with no camera bound", async () => {
    renderHook(() => useFeedRateMeter(null, undefined));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RATE_LOG_MS * 2);
    });
    expect(info).not.toHaveBeenCalled();
  });
});
