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
});
