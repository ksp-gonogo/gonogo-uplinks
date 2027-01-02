import { act, renderHook } from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSourceGeneration } from "./useSourceGeneration.js";

interface Props {
  flightId: number | null;
  ut: number | null;
  epoch: number;
  warp?: number;
}

function setup(initial: Props) {
  return renderHook(
    (p: Props) => useSourceGeneration(p.flightId, p.ut, p.epoch, p.warp),
    { initialProps: initial },
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

const base: Props = { flightId: 5, ut: 1000, epoch: 1 };

describe("useSourceGeneration", () => {
  it("stays put while the capture time advances", () => {
    const { result, rerender } = setup(base);
    rerender({ ...base, ut: 1001 });
    rerender({ ...base, ut: 1002 });
    expect(result.current).toBe(0);
  });

  it("moves on when the capture time goes backwards, as on a relaunch of the same camera", () => {
    const { result, rerender } = setup(base);
    act(() => rerender({ ...base, ut: 1010 }));
    act(() => rerender({ ...base, ut: 200 }));
    expect(result.current).toBe(1);
  });

  it("ignores a step back of under a second", () => {
    const { result, rerender } = setup(base);
    act(() => rerender({ ...base, ut: 1000.5 }));
    expect(result.current).toBe(0);
  });

  it("ignores the clock correcting itself as time warp drops, by less than a second of real time", () => {
    const { result, rerender } = setup({ ...base, warp: 100 });
    act(() => rerender({ ...base, ut: 960, warp: 1 }));
    expect(result.current).toBe(0);
    act(() => rerender({ ...base, ut: 958, warp: 1 }));
    expect(result.current).toBe(1);
  });

  it("moves on under time warp when the capture time goes back by more than that", () => {
    const { result, rerender } = setup({ ...base, warp: 100 });
    act(() => rerender({ ...base, ut: 850, warp: 1 }));
    expect(result.current).toBe(1);
  });

  it("moves on for a load under time warp, however small", () => {
    const { result, rerender } = setup({ ...base, warp: 100 });
    act(() => rerender({ ...base, ut: 960, warp: 1, epoch: 2 }));
    expect(result.current).toBe(1);
  });

  it("stays put when a new epoch carries on in time, as a change of scene does", () => {
    const { result, rerender } = setup(base);
    act(() => rerender({ ...base, epoch: 2 }));
    act(() => rerender({ ...base, ut: 1001, epoch: 3 }));
    expect(result.current).toBe(0);
  });

  it("moves on when a new epoch starts any time earlier, as a load does", () => {
    const { result, rerender } = setup(base);
    act(() => rerender({ ...base, ut: 999.5, epoch: 2 }));
    expect(result.current).toBe(1);
    act(() => rerender({ ...base, ut: 200, epoch: 3 }));
    expect(result.current).toBe(2);
  });

  it("judges a new epoch that comes with no capture time by the next one", () => {
    const { result, rerender } = setup(base);
    act(() => rerender({ ...base, ut: null, epoch: 2 }));
    expect(result.current).toBe(0);
    act(() => rerender({ ...base, ut: 999.5, epoch: 2 }));
    expect(result.current).toBe(1);
  });

  it("does not compare the times of two cameras", () => {
    const { result, rerender } = setup(base);
    act(() => rerender({ flightId: 9, ut: 200, epoch: 1 }));
    expect(result.current).toBe(0);
  });

  it("does not count the clock's first time as a new timeline, but counts the next step back", () => {
    const { result, rerender } = setup({ ...base, ut: null, epoch: 0 });
    act(() => rerender({ ...base, ut: 1000, epoch: 5 }));
    expect(result.current).toBe(0);
    act(() => rerender({ ...base, ut: 900, epoch: 6 }));
    expect(result.current).toBe(1);
  });

  it("logs the source of a bump with the capture times either side", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { rerender } = setup(base);
    act(() => rerender({ ...base, ut: 900, epoch: 2 }));

    const line = info.mock.calls.map((c) => c.join(" ")).find((l) => l.includes("bump: epoch"));
    expect(line).toContain("1000 to 900");
  });

  it("logs the first clock epoch it ignores", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { rerender } = setup({ ...base, ut: null, epoch: 0 });
    act(() => rerender({ ...base, ut: 1000, epoch: 5 }));

    const lines = info.mock.calls.map((c) => c.join(" "));
    expect(lines.some((l) => l.includes("ignored: first clock epoch"))).toBe(
      true,
    );
  });
});
