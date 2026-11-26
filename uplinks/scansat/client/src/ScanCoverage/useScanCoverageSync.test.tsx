import type { BodyDefinition } from "@ksp-gonogo/sitrep-sdk";
import {
  type CoverageMaskCache,
  CoverageMaskCacheProvider,
  clearCoverageSources,
  clearRegistry,
  useCoverageMaskCache,
} from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  createTestTelemetryClient,
  render,
  StubTransport,
  TelemetryProvider,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SCAN_TYPE, type SCANCoverageBitmap } from "../schema.js";
import "../topics.js";
import { useScanCoverageSync } from "./useScanCoverageSync.js";

const BODY: BodyDefinition = {
  id: "Kerbin",
  name: "Kerbin",
  radius: 600000,
  hasAtmosphere: true,
  maxAtmosphere: 70000,
};
const LAYER_ID = "scansat:AltimetryHiRes";

/** Fork-shaped bitmap with a single tile set, same shape used by scanCoverageSync.test.ts. */
function bitmapWithTile(ilon: number, ilat: number): SCANCoverageBitmap {
  const w = 360;
  const h = 180;
  const bits = new Uint8Array((w * h + 7) >> 3);
  const idx = ilon * h + ilat;
  bits[idx >> 3] |= 0x80 >> (idx & 7);
  let binary = "";
  for (let i = 0; i < bits.length; i++) binary += String.fromCharCode(bits[i]);
  return {
    width: w,
    height: h,
    type: SCAN_TYPE.AltimetryHiRes,
    bits: btoa(binary),
  };
}

function Harness({
  body,
  onCache,
  planning = false,
}: {
  body: BodyDefinition | undefined;
  onCache: (cache: CoverageMaskCache | null) => void;
  planning?: boolean;
}) {
  useScanCoverageSync(body, planning);
  const cache = useCoverageMaskCache();
  useEffect(() => {
    onCache(cache);
  }, [cache, onCache]);
  return null;
}

describe("useScanCoverageSync: real TelemetryClient subscribe path (no getDataSource)", () => {
  let client: ReturnType<typeof createTestTelemetryClient>;
  let transport: StubTransport;
  let cache: CoverageMaskCache | null;
  const renderedTrees: Array<() => void> = [];

  beforeEach(() => {
    clearRegistry();
    transport = new StubTransport();
    client = createTestTelemetryClient(transport);
    cache = null;
  });

  afterEach(() => {
    for (const unmount of renderedTrees) unmount();
    renderedTrees.length = 0;
    clearCoverageSources();
  });

  function renderHarness(body: BodyDefinition | undefined, planning = false) {
    const result = render(
      <TelemetryProvider client={client}>
        <CoverageMaskCacheProvider>
          <Harness
            planning={planning}
            body={body}
            onCache={(c) => {
              cache = c;
            }}
          />
        </CoverageMaskCacheProvider>
      </TelemetryProvider>,
    );
    renderedTrees.push(result.unmount);
    return result;
  }

  it("subscribes to scansat.mask.<body>.<type> on the real TelemetryClient once scansat.available flips true, and merges an arriving bitmap into the coverage mask", async () => {
    renderHarness(BODY);
    act(() => {
      transport.emit("scansat.available", true);
    });

    const key = `scansat.mask.${BODY.name}.${SCAN_TYPE.AltimetryHiRes}`;
    await waitFor(() => expect(transport.isSubscribed(key)).toBe(true));

    act(() => {
      transport.emit(key, bitmapWithTile(180, 90));
    });

    await waitFor(() => {
      const mask = cache?.get(BODY.id, LAYER_ID);
      expect(mask).toBeDefined();
      if (!mask) return;
      // ilon=180, ilat=90 (no axis offset) lands at the mask's centre pixel.
      expect(mask.data[511 * mask.width + 1024]).toBe(255);
    });
  });

  it("never subscribes while scansat.available stays false (unchanged gate behaviour)", async () => {
    renderHarness(BODY);
    const key = `scansat.mask.${BODY.name}.${SCAN_TYPE.AltimetryHiRes}`;
    // Give any (incorrect) eager subscription a chance to happen.
    await act(async () => {
      await Promise.resolve();
    });
    expect(transport.isSubscribed(key)).toBe(false);
  });

  it("moves its subscriptions with the body, releasing the old body's", async () => {
    const mun: BodyDefinition = { ...BODY, id: "Mun", name: "Mun", radius: 200000 };
    const { rerender } = renderHarness(BODY);
    act(() => {
      transport.emit("scansat.available", true);
    });
    const kerbin = `scansat.mask.${BODY.name}.${SCAN_TYPE.AltimetryHiRes}`;
    await waitFor(() => expect(transport.isSubscribed(kerbin)).toBe(true));

    rerender(
      <TelemetryProvider client={client}>
        <CoverageMaskCacheProvider>
          <Harness body={mun} onCache={() => {}} />
        </CoverageMaskCacheProvider>
      </TelemetryProvider>,
    );

    const munKey = `scansat.mask.Mun.${SCAN_TYPE.AltimetryHiRes}`;
    await waitFor(() => expect(transport.isSubscribed(munKey)).toBe(true));
    expect(transport.isSubscribed(kerbin)).toBe(false);
  });

  it("tears down the mask subscription when the widget unmounts", async () => {
    const { unmount } = renderHarness(BODY);
    act(() => {
      transport.emit("scansat.available", true);
    });
    const key = `scansat.mask.${BODY.name}.${SCAN_TYPE.AltimetryHiRes}`;
    await waitFor(() => expect(transport.isSubscribed(key)).toBe(true));

    unmount();
    renderedTrees.length = 0; // already unmounted above, don't double-unmount in afterEach

    expect(transport.isSubscribed(key)).toBe(false);
  });

  it("in Planning reads the save's own plane, delivered now, and merges it like a mask", async () => {
    renderHarness(BODY, true);
    const saved = `scansat.saved.${BODY.name}.${SCAN_TYPE.AltimetryHiRes}`;
    const mask = `scansat.mask.${BODY.name}.${SCAN_TYPE.AltimetryHiRes}`;
    /* Planning cannot say SCANsat is up, so it subscribes without scansat.available and reads both planes. */
    await waitFor(() => expect(transport.isSubscribed(saved)).toBe(true));
    expect(transport.isSubscribed(mask)).toBe(true);

    act(() => {
      transport.emit(saved, bitmapWithTile(180, 90));
    });

    await waitFor(() => {
      const plane = cache?.get(BODY.id, LAYER_ID);
      expect(plane).toBeDefined();
      if (!plane) return;
      expect(plane.data[511 * plane.width + 1024]).toBe(255);
    });
  });

  it("outside Planning never reads the save's plane", async () => {
    renderHarness(BODY);
    act(() => {
      transport.emit("scansat.available", true);
    });
    await waitFor(() =>
      expect(
        transport.isSubscribed(`scansat.mask.${BODY.name}.${SCAN_TYPE.AltimetryHiRes}`),
      ).toBe(true),
    );
    expect(
      transport.isSubscribed(`scansat.saved.${BODY.name}.${SCAN_TYPE.AltimetryHiRes}`),
    ).toBe(false);
  });
});
