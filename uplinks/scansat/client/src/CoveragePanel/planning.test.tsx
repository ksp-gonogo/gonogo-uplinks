import {
  act,
  createTestTelemetryClient,
  render,
  screen,
  StubTransport,
  TelemetryProvider,
  waitFor,
  within,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { NULL_DISPLAY, WidgetScopeProvider } from "@ksp-gonogo/ui-kit";
import { afterEach, describe, expect, it } from "vitest";
import { CoveragePanelPlanning } from "./index.js";

const trees: Array<() => void> = [];

afterEach(() => {
  for (const unmount of trees.splice(0)) unmount();
});

function mount() {
  const transport = new StubTransport();
  const client = createTestTelemetryClient(transport);
  const result = render(
    <TelemetryProvider client={client}>
      <WidgetScopeProvider widget="ground-track" scope={{ bodyName: "Kerbin" }}>
        <CoveragePanelPlanning />
      </WidgetScopeProvider>
    </TelemetryProvider>,
  );
  trees.push(result.unmount);
  return transport;
}

const rowOf = (label: string) =>
  screen.getByText(label).parentElement as HTMLElement;

describe("the coverage rows in Planning", () => {
  it("read the save's coverage, which a planning screen answers as pending on the Topic reading", async () => {
    const transport = mount();
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.coverage.Kerbin.1")).toBe(true),
    );
    act(() => {
      transport.emit("scansat.coverage.Kerbin.1", 37);
    });
    await waitFor(() =>
      expect(within(rowOf("Alt Lo")).getByText(/37/)).toBeTruthy(),
    );
  });

  it("show a dash only for a scan type whose coverage is not known", async () => {
    const transport = mount();
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.coverage.Kerbin.1")).toBe(true),
    );
    act(() => {
      transport.emit("scansat.coverage.Kerbin.1", 37);
    });
    await waitFor(() =>
      expect(within(rowOf("Alt Lo")).getByText(/37/)).toBeTruthy(),
    );
    for (const label of ["Alt Hi", "Biome", "Res Hi", "Res Lo"]) {
      expect(within(rowOf(label)).getAllByText(NULL_DISPLAY).length).toBeGreaterThan(0);
      expect(within(rowOf(label)).queryByText(/%/)).toBeNull();
    }
  });

  it("show a known zero as 0, not as a dash", async () => {
    const transport = mount();
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.coverage.Kerbin.2")).toBe(true),
    );
    act(() => {
      transport.emit("scansat.coverage.Kerbin.2", 0);
    });
    await waitFor(() =>
      expect(within(rowOf("Alt Hi")).getByText(/0/)).toBeTruthy(),
    );
  });

  const plane = (bit: number, cells: Array<[number, number]>) => {
    const bits = new Uint8Array((360 * 180 + 7) >> 3);
    for (const [ilon, ilat] of cells) {
      const i = ilon * 180 + ilat;
      bits[i >> 3] |= 0x80 >> (i & 7);
    }
    let text = "";
    for (const b of bits) text += String.fromCharCode(b);
    return { width: 360, height: 180, type: bit, bits: btoa(text) };
  };

  it("work a row's percentage out of the save's plane, which is all the editor has", async () => {
    const transport = mount();
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.saved.Kerbin.1")).toBe(true),
    );
    /* The whole of one band of cells at the equator and nothing else: cosine-weighted, so a little over 0 and well under 100. */
    const equator: Array<[number, number]> = [];
    for (let ilon = 0; ilon < 360; ilon++) equator.push([ilon, 89], [ilon, 90]);
    act(() => {
      transport.emit("scansat.saved.Kerbin.1", plane(1, equator));
    });
    await waitFor(() => {
      const figure = Number.parseFloat(
        /\d+(\.\d+)?/.exec(rowOf("Alt Lo").textContent ?? "")?.[0] ?? "NaN",
      );
      expect(figure).toBeGreaterThan(0.5);
      expect(figure).toBeLessThan(5);
    });
    expect(within(rowOf("Biome")).getAllByText(NULL_DISPLAY).length).toBeGreaterThan(0);
  });

  it("shows a plane with nothing covered as 0, and a type with no plane as not known", async () => {
    const transport = mount();
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.saved.Kerbin.8")).toBe(true),
    );
    act(() => {
      transport.emit("scansat.saved.Kerbin.8", plane(8, []));
    });
    await waitFor(() => expect(within(rowOf("Biome")).getByText(/0/)).toBeTruthy());
    expect(within(rowOf("Res Hi")).queryByText(/%/)).toBeNull();
  });
});
