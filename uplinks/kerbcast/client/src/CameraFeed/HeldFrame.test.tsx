import { act, render, renderHook } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HELD_FRAME_SAMPLE_MS, HeldFrame, useHeldFrame } from "./HeldFrame.js";

const drawImage = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ drawImage }) as unknown as CanvasRenderingContext2D,
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  drawImage.mockClear();
});

function wrapWithVideo(ready: boolean) {
  const wrap = document.createElement("div");
  const video = document.createElement("video");
  Object.defineProperty(video, "readyState", { value: ready ? 4 : 0 });
  Object.defineProperty(video, "videoWidth", { value: 384 });
  Object.defineProperty(video, "videoHeight", { value: 216 });
  wrap.append(video);
  return wrap;
}

describe("useHeldFrame", () => {
  it("copies the picture while sampling and keeps the copy once sampling stops", async () => {
    const wrap = wrapWithVideo(true);
    const { result, rerender } = renderHook(
      ({ sampling }) => useHeldFrame(7, wrap, sampling),
      { initialProps: { sampling: true } },
    );
    expect(result.current.held).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(HELD_FRAME_SAMPLE_MS);
    });
    expect(result.current.held).toBe(true);
    expect(result.current.frame?.width).toBe(384);
    const copies = drawImage.mock.calls.length;

    rerender({ sampling: false });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HELD_FRAME_SAMPLE_MS * 3);
    });
    expect(drawImage.mock.calls.length).toBe(copies);
    expect(result.current.held).toBe(true);
  });

  it("copies nothing from a video with no picture yet", async () => {
    const wrap = wrapWithVideo(false);
    const { result } = renderHook(() => useHeldFrame(7, wrap, true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HELD_FRAME_SAMPLE_MS * 3);
    });
    expect(result.current.held).toBe(false);
    expect(result.current.frame).toBeNull();
  });

  it("drops the copy when the camera changes", async () => {
    const wrap = wrapWithVideo(true);
    const { result, rerender } = renderHook(
      ({ id }) => useHeldFrame(id, wrap, false),
      { initialProps: { id: 7 } },
    );
    const sampled = renderHook(() => useHeldFrame(7, wrap, true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HELD_FRAME_SAMPLE_MS);
    });
    expect(sampled.result.current.held).toBe(true);

    rerender({ id: 8 });
    expect(result.current.held).toBe(false);
    sampled.rerender();
    expect(sampled.result.current.frame).not.toBeNull();
  });
});

describe("HeldFrame", () => {
  it("draws the copy it is given still over the picture", () => {
    const frame = document.createElement("canvas");
    frame.width = 384;
    frame.height = 216;
    const { container } = render(<HeldFrame frame={frame} />);
    const drawn = container.querySelector("[data-kc-held-frame]") as HTMLCanvasElement;
    expect(drawn).not.toBeNull();
    expect(drawn.width).toBe(384);
    expect(drawImage).toHaveBeenCalledWith(frame, 0, 0);
  });
});
