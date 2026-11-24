import { Staleness, value } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  createTestTelemetryClient,
  render,
  screen,
  setupStreamFixture,
  StubTransport,
  TelemetryProvider,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it } from "vitest";
import { rememberCraft } from "../Planning/scanners.js";
import { ScanBadge } from "./index.js";

const trees: Array<() => void> = [];
afterEach(() => {
  for (const unmount of trees.splice(0)) unmount();
  rememberCraft(undefined);
});

const row = (over: Record<string, unknown> = {}) => ({
  partId: "1",
  partTitle: "R-EO-1 Radar Antenna",
  types: 1,
  fov: 3.5,
  minAlt: 50_000,
  maxAlt: 500_000,
  bestAlt: 100_000,
  requireLight: false,
  rate: 1,
  scanning: true,
  ...over,
});

function mount() {
  const transport = new StubTransport();
  const client = createTestTelemetryClient(transport);
  const result = render(
    <TelemetryProvider client={client}>
      <ScanBadge />
    </TelemetryProvider>,
  );
  trees.push(result.unmount);
  return transport;
}

function inFlight(
  transport: StubTransport,
  scanners: Array<Record<string, unknown>>,
  altitude: number,
) {
  act(() => {
    transport.emit("spaceCenter.scene", { scene: "Flight" });
    transport.emit("scansat.vessel.scanners", {
      daylightCheck: true,
      homeRadius: 600_000,
      scanners,
    });
    transport.emit("vessel.flight", { altitudeAsl: value("m", altitude) });
  });
}

describe("the scan badge in flight", () => {
  it("compares the craft's height with its own scanner's range", async () => {
    const transport = mount();
    inFlight(transport, [row()], 77_540);
    expect(await screen.findByText("IMAGING")).toBeTruthy();
  });

  it("says TOO LOW below the scanner's range, which a body's own window would not", async () => {
    const transport = mount();
    inFlight(transport, [row({ minAlt: 100_000 })], 77_540);
    expect(await screen.findByText("TOO LOW")).toBeTruthy();
  });

  it("says NO LIGHT for a scanner that needs light when the mod says the craft is in the dark", async () => {
    const transport = mount();
    inFlight(transport, [row({ requireLight: true, lit: false })], 200_000);
    expect(await screen.findByText("NO LIGHT")).toBeTruthy();
  });

  it("ignores the dark for a scanner that needs no light", async () => {
    const transport = mount();
    inFlight(transport, [row({ requireLight: false, lit: false })], 200_000);
    expect(await screen.findByText("IMAGING")).toBeTruthy();
  });

  it("says LIGHT UNKNOWN for a scanner that needs light while the mod does not say, rather than IMAGING or NO LIGHT", async () => {
    const transport = mount();
    inFlight(transport, [row({ requireLight: true })], 200_000);
    expect(await screen.findByText("LIGHT UNKNOWN")).toBeTruthy();
    expect(screen.queryByText("IMAGING")).toBeNull();
  });

  it("says nothing for a craft with no scanner", async () => {
    const transport = mount();
    inFlight(transport, [], 200_000);
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.vessel.scanners")).toBe(true),
    );
    for (const label of ["IMAGING", "TOO LOW", "TOO HIGH", "NO DATA"])
      expect(screen.queryByText(label)).toBeNull();
  });

  it("says SCANNERS OFF when every scanner is switched off", async () => {
    const transport = mount();
    inFlight(transport, [row({ scanning: false })], 200_000);
    expect(await screen.findByText("SCANNERS OFF")).toBeTruthy();
  });

  it("says nothing in flight for a craft only a plan has read", async () => {
    rememberCraft({ scanners: [row()], daylightCheck: true, homeRadius: 600_000 });
    const transport = mount();
    act(() => {
      transport.emit("spaceCenter.scene", { scene: "Flight" });
      transport.emit("vessel.flight", { altitudeAsl: value("m", 77_540) });
    });
    await expect(screen.findByText("IMAGING", {}, { timeout: 300 })).rejects.toThrow();
  });

  it("says nothing while the height is not known", async () => {
    const transport = mount();
    act(() => {
      transport.emit("spaceCenter.scene", { scene: "Flight" });
      transport.emit("scansat.vessel.scanners", {
        daylightCheck: true,
        homeRadius: 600_000,
        scanners: [row()],
      });
    });
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.vessel.scanners")).toBe(true),
    );
    expect(screen.queryByText("IMAGING")).toBeNull();
    expect(screen.queryByText("NO DATA")).toBeNull();
  });
});

describe("the scan badge when the readings stop arriving", () => {
  async function badgeAfter(stop: boolean) {
    const fixture = setupStreamFixture({ pinnedUt: 1000 });
    const view = render(
      <fixture.Provider>
        <ScanBadge />
      </fixture.Provider>,
    );
    trees.push(view.unmount);
    act(() => {
      fixture.emit("spaceCenter.scene", { scene: "Flight" });
      fixture.emit(
        "scansat.vessel.scanners",
        { daylightCheck: true, homeRadius: 600_000, scanners: [row()] },
        stop ? { staleness: Staleness.Held } : {},
      );
      fixture.emit("vessel.flight", { altitudeAsl: value("m", 77_540) });
    });
    const text = await screen.findByText("IMAGING");
    return text.closest("span") as HTMLElement;
  }

  it("draws a verdict from current readings with no held mark", async () => {
    const badge = await badgeAfter(false);
    expect(badge.querySelector("[data-held-mark]")).toBeNull();
  });

  it("marks the verdict held while the scanners it rests on are held", async () => {
    const badge = await badgeAfter(true);
    expect(badge.querySelector("[data-held-mark]")).not.toBeNull();
  });
});
