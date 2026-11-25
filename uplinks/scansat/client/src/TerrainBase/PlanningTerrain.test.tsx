import { clearRegistry, registerStockBodies, type SlotProps } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  createTestTelemetryClient,
  render,
  StubTransport,
  TelemetryProvider,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SCANHeightGrid } from "../schema.js";
import { ALTIMETRY_LAYER_ID, AltimetryBasePlanning } from "./AltimetryBase.js";
import { BiomeBasePlanning } from "./BiomeBase.js";
import { closedWhereUnknown, coverageAlphaForTile } from "./paintTile.js";

const encode = (values: number[]): string => {
  const buf = Buffer.alloc(values.length * 2);
  values.forEach((v, i) => {
    buf.writeInt16LE(v, i * 2);
  });
  return buf.toString("base64");
};

const heights = (): SCANHeightGrid => ({
  width: 2,
  height: 2,
  minMetres: 0,
  maxMetres: 1000,
  heights: encode([0, 250, 750, 1000]),
});

const gate = (fill: number, hasAnySource = true) => ({
  data: new Uint8Array(16).fill(fill),
  version: 1,
  width: 4,
  height: 4,
  hasAnySource,
});

const props = (over: Partial<SlotProps<"ground-track.base">>): SlotProps<"ground-track.base"> => ({
  bodyId: "Kerbin",
  width: 900,
  height: 500,
  augmentSettings: undefined,
  coverageGate: gate(0),
  onLayer: vi.fn(),
  ...over,
});

describe("the gate a planning screen paints through", () => {
  it("is the gate itself where the save's coverage has been read", () => {
    const read = gate(255);
    expect(closedWhereUnknown(read)).toBe(read);
  });

  it("reveals nothing without a coverage source, without data, or without a size", () => {
    const unknown = [
      { data: null, hasAnySource: false, width: 0, height: 0 },
      { data: null, hasAnySource: true, width: 4, height: 4 },
      { data: new Uint8Array(16), hasAnySource: false, width: 4, height: 4 },
      { data: new Uint8Array(16), hasAnySource: true, width: 0, height: 0 },
    ];
    for (const g of unknown) {
      expect(coverageAlphaForTile(10, 10, {}, closedWhereUnknown(g))).toBe(0);
      expect(coverageAlphaForTile(10, 10, {}, g)).toBe(1);
    }
  });
});

describe("terrain in Planning", () => {
  let original: typeof HTMLCanvasElement.prototype.getContext;
  let paints: string[];
  const trees: Array<() => void> = [];

  beforeEach(() => {
    clearRegistry();
    registerStockBodies();
    paints = [];
    original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = ((id: string): unknown =>
      id === "2d"
        ? {
            clearRect: (...a: number[]) => paints.push(`clearRect ${a.join(",")}`),
            fillRect: (...a: number[]) => paints.push(`fillRect ${a.join(",")}`),
            fillStyle: "",
          }
        : null) as typeof HTMLCanvasElement.prototype.getContext;
  });

  afterEach(() => {
    for (const unmount of trees) unmount();
    trees.length = 0;
    HTMLCanvasElement.prototype.getContext = original;
  });

  function mount(ui: ReactElement) {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);
    const result = render(<TelemetryProvider client={client}>{ui}</TelemetryProvider>);
    trees.push(result.unmount);
    return transport;
  }

  async function paintedWith(over: Partial<SlotProps<"ground-track.base">>) {
    const onLayer = vi.fn();
    const transport = mount(<AltimetryBasePlanning {...props({ ...over, onLayer })} />);
    await waitFor(() => expect(transport.isSubscribed("scansat.height.Kerbin")).toBe(true));
    act(() => {
      transport.emit("scansat.height.Kerbin", heights());
    });
    return { onLayer };
  }

  it("shows no terrain in a cell the save has not scanned", async () => {
    const { onLayer } = await paintedWith({ coverageGate: gate(0) });
    await waitFor(() => expect(onLayer).toHaveBeenCalled());
    expect(paints.every((p) => p.startsWith("clearRect"))).toBe(true);
  });

  it("shows no terrain where the coverage is not known", async () => {
    for (const unknown of [
      { data: null, version: 0, width: 0, height: 0, hasAnySource: false },
      { data: null, version: 0, width: 4, height: 4, hasAnySource: true },
    ]) {
      for (const unmount of trees.splice(0)) unmount();
      paints.length = 0;
      const { onLayer } = await paintedWith({ coverageGate: unknown });
      await waitFor(() => expect(onLayer).toHaveBeenCalled());
      expect(paints.filter((p) => !p.startsWith("clearRect")), JSON.stringify(unknown)).toEqual([]);
    }
  });

  it("shows no terrain at all with the layer switched off", async () => {
    const { onLayer } = await paintedWith({
      coverageGate: gate(255),
      augmentSettings: { [ALTIMETRY_LAYER_ID]: { show: false } },
    });
    await waitFor(() => expect(onLayer).toHaveBeenCalledWith(ALTIMETRY_LAYER_ID, null, 0));
    expect(paints).toEqual([]);
  });

  it("shows terrain where the save has scanned", async () => {
    const { onLayer } = await paintedWith({ coverageGate: gate(255) });
    await waitFor(() => expect(onLayer).toHaveBeenCalled());
    expect(paints.some((p) => p.startsWith("fillRect"))).toBe(true);
  });

  it("holds for the biome layer too, with the layer off and with unknown coverage", async () => {
    const off = vi.fn();
    mount(
      <BiomeBasePlanning
        {...props({ onLayer: off, coverageGate: gate(255), augmentSettings: { "scansat:biome": { show: false } } })}
      />,
    );
    await waitFor(() => expect(off).toHaveBeenCalledWith("scansat:biome", null, 0));
    expect(paints).toEqual([]);
  });
});
