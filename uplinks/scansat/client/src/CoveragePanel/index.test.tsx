import {
  AugmentSlot,
  clearRegistry,
  Quality,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  createTestTelemetryClient,
  render,
  StubTransport,
  screen,
  TelemetryProvider,
  waitFor,
  within,
} from "@ksp-gonogo/sitrep-sdk/testing";
import {
  AugmentSettingsProvider,
  getAugmentsForSlot,
  NULL_DISPLAY,
  WidgetScopeProvider,
} from "@ksp-gonogo/ui-kit";
import {
  expectNoA11yViolations,
  visibleText,
} from "@ksp-gonogo/ui-kit/testing";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WithScansatAvailability } from "../test/withScansatAvailability.js";
// Importing the real module (not a throwaway test double) runs its
// module-load `registerAugment(...)` exactly once: same convention as
// FootprintOverlay/index.test.tsx and AnomalyOverlay/slot.test.tsx.
import "./index.js";
import type { SCANScanningVessel } from "../schema.js";

function vessel(over: Partial<SCANScanningVessel>): SCANScanningVessel {
  return {
    vesselId: "v1",
    vesselName: "Mapper",
    body: "Kerbin",
    subLatitude: value("°", 12),
    subLongitude: value("°", 35),
    altitude: value("m", 250_000),
    sensors: [
      {
        type: 2, // AltimetryHiRes
        fov: value("°", 5),
        minAlt: value("m", 5000),
        maxAlt: value("m", 500_000),
        bestAlt: value("m", 250_000),
        inRange: true,
        bestRange: true,
      },
      {
        type: 8, // Biome
        fov: value("°", 5),
        minAlt: value("m", 5000),
        maxAlt: value("m", 500_000),
        bestAlt: value("m", 250_000),
        inRange: true,
        bestRange: false,
      },
    ],
    groundTrackWidthDeg: value("°", 6),
    groundTrackLonHalfDeg: value("°", 6.1),
    trackColor: {
      r: value("count", 0),
      g: value("count", 255),
      b: value("count", 200),
      a: value("count", 200),
    },
    ...over,
  };
}

// `ground-track.sections` is the framework's universal segment and carries no
// props: the mapped body reaches the augment through Ground Track's published SCOPE,
// so a test stands that up the way the real host widget does.
function MappedBody({
  bodyName = "Kerbin" as string | undefined,
  children,
}: {
  bodyName?: string | undefined;
  children: ReactElement;
}) {
  return (
    <WidgetScopeProvider widget="ground-track" scope={{ bodyName }}>
      {children}
    </WidgetScopeProvider>
  );
}

const NO_PROPS: Record<string, never> = {};

/** A `system.uplink.gates` report that holds one Topic behind an unresearched tech node, as the mod publishes it. */
function lockedChannel(topic: string) {
  return {
    gates: [],
    channels: [
      {
        topic,
        verdict: {
          // GateOutcome.Fail, refused as not unlocked, missing one tech node (UnlockKind.Tech).
          outcome: 1,
          errorCode: "notUnlocked",
          detail: "",
          missing: [{ kind: 0, id: "advElectrics", name: "Advanced Electrics" }],
        },
      },
    ],
  };
}

const renderedTrees: Array<() => void> = [];

function renderSlot(ui: ReactElement) {
  const result = render(ui);
  renderedTrees.push(result.unmount);
  return result;
}

describe("CoveragePanel: ground-track.sections slot", () => {
  beforeEach(() => {
    clearRegistry();
  });

  afterEach(() => {
    for (const unmount of renderedTrees) unmount();
    renderedTrees.length = 0;
  });

  it("does not render while the scansat domain has not announced availability", () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);

    renderSlot(
      <TelemetryProvider client={client}>
        <WithScansatAvailability>
          <MappedBody>
            <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
          </MappedBody>
        </WithScansatAvailability>
      </TelemetryProvider>,
    );
    act(() => {
      transport.emit("scansat.coverage.Kerbin.2", 45.6);
    });

    expect(
      screen.queryByRole("region", { name: /Scan coverage for Kerbin/i }),
    ).toBeNull();
  });

  it("stays absent when the scansat domain is unavailable but no provider is mounted", () => {
    // No TelemetryProvider at all: the app-realistic case of a KSP install
    // with no SCANsat mod present: scansat.available never arrives.
    renderSlot(
      <MappedBody>
        <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
      </MappedBody>,
    );

    expect(
      screen.queryByRole("region", { name: /Scan coverage for Kerbin/i }),
    ).toBeNull();
  });

  it("renders per-type coverage percentages and live in-range chips once the domain is live", async () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);

    renderSlot(
      <TelemetryProvider client={client}>
        <WithScansatAvailability>
          <MappedBody>
            <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
          </MappedBody>
        </WithScansatAvailability>
      </TelemetryProvider>,
    );
    // Coverage rides the STREAM (the dynamic `scansat.coverage.*` prefix
    // resolves whole), and so does the vessel list. The per-type rows only subscribe
    // once the panel is mounted (availability live), so emit availability first,
    // wait for the row subscriptions, THEN emit coverage on the transport.
    const meta = { quality: Quality.Loaded, source: "scansat" };
    act(() => {
      transport.emit("scansat.available", true, meta);
    });

    const panel = await screen.findByRole("region", {
      name: /Scan coverage for Kerbin/i,
    });
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.coverage.Kerbin.2")).toBe(true),
    );
    act(() => {
      transport.emit("scansat.scanningVessels", [vessel({})], meta);
      transport.emit("scansat.coverage.Kerbin.2", 45.6, meta);
      transport.emit("scansat.coverage.Kerbin.1", 67.6, meta);
      transport.emit("scansat.coverage.Kerbin.8", 29.6, meta);
      transport.emit("scansat.coverage.Kerbin.256", 7.4, meta);
      transport.emit("scansat.coverage.Kerbin.128", 0, meta);
    });

    // `visibleText`, not `getByText`: the coverage figure renders through
    // <Unit> now, which puts the number and its symbol in separate elements
    // with a thin space between, so no single node holds "46%".
    await waitFor(() => expect(visibleText(panel)).toContain("46%")); // AltHiRes
    expect(visibleText(panel)).toContain("68%"); // AltLoRes
    expect(visibleText(panel)).toContain("30%"); // Biome
    // AltHiRes sensor is bestRange → "best"; Biome sensor inRange → "scan".
    expect(within(panel).getByText("best")).toBeInTheDocument();
    expect(within(panel).getAllByText("scan").length).toBeGreaterThan(0);
  });

  it("draws the null token, not 0%, for a scan type whose coverage was not read", async () => {
    // The mod publishes null on scansat.coverage.<body>.<type> when SCANsat
    // refused the percentage. Read as 0% it says this body is untouched, and
    // that is the figure an operator plans a mapping campaign around: they fly
    // a survey that may already be done.
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);

    renderSlot(
      <TelemetryProvider client={client}>
        <WithScansatAvailability>
          <MappedBody>
            <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
          </MappedBody>
        </WithScansatAvailability>
      </TelemetryProvider>,
    );
    const meta = { quality: Quality.Loaded, source: "scansat" };
    act(() => {
      transport.emit("scansat.available", true, meta);
    });

    const panel = await screen.findByRole("region", {
      name: /Scan coverage for Kerbin/i,
    });
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.coverage.Kerbin.2")).toBe(true),
    );
    act(() => {
      // AltHiRes unread, AltLoRes a real zero: the two must not read alike.
      transport.emit("scansat.coverage.Kerbin.2", null, meta);
      transport.emit("scansat.coverage.Kerbin.1", 0, meta);
    });

    // One real 0% on the panel (AltLoRes) and no second one standing in for
    // the type nobody read.
    const rows = () =>
      Array.from(panel.querySelectorAll("[data-coverage-row]")).map(
        (row) => row.textContent ?? "",
      );
    await waitFor(() =>
      expect(rows().join("|").match(/0\s?%/g) ?? []).toHaveLength(1),
    );
    expect(visibleText(panel)).toContain(NULL_DISPLAY);
  });

  it("excludes scanning vessels on a different body from the in-range chips", async () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);

    renderSlot(
      <TelemetryProvider client={client}>
        <WithScansatAvailability>
          <MappedBody>
            <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
          </MappedBody>
        </WithScansatAvailability>
      </TelemetryProvider>,
    );
    const meta = { quality: Quality.Loaded, source: "scansat" };
    act(() => {
      transport.emit("scansat.available", true, meta);
    });

    const panel = await screen.findByRole("region", {
      name: /Scan coverage for Kerbin/i,
    });
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.coverage.Kerbin.2")).toBe(true),
    );
    act(() => {
      transport.emit("scansat.scanningVessels", [vessel({ body: "Mun" })], meta);
      transport.emit("scansat.coverage.Kerbin.2", 12, meta);
    });
    await waitFor(() => expect(visibleText(panel)).toContain("12%"));
    // The Mun vessel's sensors must not reach Kerbin's chips. The list IS fed
    // and the panel IS subscribed by this point, so an empty chip row is the
    // body filter working rather than a read that never landed.
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.scanningVessels")).toBe(true),
    );
    expect(within(panel).queryByText("best")).toBeNull();
  });

  it("does not render when no body is mapped", () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);

    renderSlot(
      <TelemetryProvider client={client}>
        <WithScansatAvailability>
          <MappedBody bodyName={undefined}>
            <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
          </MappedBody>
        </WithScansatAvailability>
      </TelemetryProvider>,
    );
    act(() => {
      transport.emit("scansat.available", true, {
        quality: Quality.Loaded,
        source: "scansat",
      });
    });

    expect(screen.queryByRole("region")).toBeNull();
  });

  it("passes an a11y smoke with the coverage panel rendered", async () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);

    const { container } = renderSlot(
      <TelemetryProvider client={client}>
        <WithScansatAvailability>
          <MappedBody>
            <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
          </MappedBody>
        </WithScansatAvailability>
      </TelemetryProvider>,
    );
    const meta = { quality: Quality.Loaded, source: "scansat" };
    act(() => {
      transport.emit("scansat.available", true, meta);
    });
    await screen.findByRole("region", { name: /Scan coverage for Kerbin/i });
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.coverage.Kerbin.2")).toBe(true),
    );
    // Every channel the panel draws from, so the smoke walks the populated
    // markup (chips and all) rather than an empty shell.
    act(() => {
      transport.emit("scansat.scanningVessels", [vessel({})], meta);
      transport.emit("scansat.coverage.Kerbin.2", 45.6, meta);
      transport.emit("scansat.coverage.Kerbin.1", 67.6, meta);
      transport.emit("scansat.coverage.Kerbin.8", 29.6, meta);
    });
    await waitFor(() =>
      expect(within(screen.getByRole("region")).getByText("best")).toBeInTheDocument(),
    );

    await expectNoA11yViolations(container);
  });
  // jsdom lays nothing out, so this reads the rules the rows are drawn with
  it("holds the fixed-width single line back until the panel is 12rem wide", async () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);

    renderSlot(
      <TelemetryProvider client={client}>
        <WithScansatAvailability>
          <MappedBody>
            <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
          </MappedBody>
        </WithScansatAvailability>
      </TelemetryProvider>,
    );
    act(() => {
      transport.emit("scansat.available", true, {
        quality: Quality.Loaded,
        source: "scansat",
      });
    });
    await screen.findByRole("region", { name: /Scan coverage for Kerbin/i });

    const css = Array.from(document.querySelectorAll("style"))
      .map((style) => style.textContent)
      .join("")
      .replace(/\s/g, "");
    const oneLine = css.indexOf("@container(min-width:192px)");
    expect(oneLine).toBeGreaterThan(-1);
    expect(css.slice(oneLine)).toContain(
      "grid-template-columns:48px1fr40pxauto",
    );
    expect(css.slice(0, oneLine)).toContain(
      "grid-template-columns:minmax(0,1fr)auto",
    );
    expect(css.slice(0, oneLine)).not.toContain("48px1fr40pxauto");
  });

  it("starts collapsed to one summary line holding the mean of the known scan types, and expands on press", async () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);

    renderSlot(
      <TelemetryProvider client={client}>
        <WithScansatAvailability>
          <MappedBody>
            <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
          </MappedBody>
        </WithScansatAvailability>
      </TelemetryProvider>,
    );
    const meta = { quality: Quality.Loaded, source: "scansat" };
    act(() => {
      transport.emit("scansat.available", true, meta);
    });
    const panel = await screen.findByRole("region", {
      name: /Scan coverage for Kerbin/i,
    });
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.coverage.Kerbin.2")).toBe(true),
    );
    act(() => {
      transport.emit("scansat.coverage.Kerbin.2", 20, meta);
      transport.emit("scansat.coverage.Kerbin.1", 40, meta);
    });

    const toggle = within(panel).getByRole("button", { name: /coverage/i });
    await waitFor(() => expect(visibleText(panel)).toContain("30%"));
    expect(toggle).toHaveTextContent("Mean coverage");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(panel).getByText("Biome")).not.toBeVisible();

    act(() => {
      toggle.click();
    });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(within(panel).getByText("Biome")).toBeVisible();

    act(() => {
      toggle.click();
    });
    expect(within(panel).getByText("Biome")).not.toBeVisible();
  });

  describe("the collapsed chip while scanners are mapping", () => {
    const meta = { quality: Quality.Loaded, source: "scansat" };
    const sensor = (type: number, inRange: boolean) => ({
      type,
      fov: value("°", 5),
      minAlt: value("m", 5000),
      maxAlt: value("m", 500_000),
      bestAlt: value("m", 250_000),
      inRange,
      bestRange: false,
    });

    async function chip(sensors: ReturnType<typeof sensor>[]) {
      const transport = new StubTransport();
      const client = createTestTelemetryClient(transport);
      renderSlot(
        <TelemetryProvider client={client}>
          <WithScansatAvailability>
            <MappedBody>
              <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
            </MappedBody>
          </WithScansatAvailability>
        </TelemetryProvider>,
      );
      act(() => {
        transport.emit("scansat.available", true, meta);
      });
      const panel = await screen.findByRole("region", {
        name: /Scan coverage for Kerbin/i,
      });
      await waitFor(() =>
        expect(transport.isSubscribed("scansat.coverage.Kerbin.2")).toBe(true),
      );
      act(() => {
        transport.emit("scansat.scanningVessels", [vessel({ sensors })], meta);
        transport.emit("scansat.coverage.Kerbin.2", 10, meta);
        transport.emit("scansat.coverage.Kerbin.1", 17, meta);
        transport.emit("scansat.coverage.Kerbin.8", 40, meta);
        transport.emit("scansat.coverage.Kerbin.256", 60, meta);
      });
      await act(async () => {});
      return within(panel).getAllByRole("button")[0] as HTMLElement;
    }

    it("names the one scan type in range with its own figure", async () => {
      const toggle = await chip([sensor(1, true), sensor(2, false)]);
      await waitFor(() =>
        expect(visibleText(toggle)).toContain("Altimetry (Lo)17%"),
      );
      expect(visibleText(toggle)).not.toContain("Mean coverage");
    });

    it("names each of two scan types in range, in SCANsat's order", async () => {
      const toggle = await chip([sensor(8, true), sensor(2, true)]);
      await waitFor(() =>
        expect(visibleText(toggle)).toContain("Altimetry (Hi)10%"),
      );
      const text = visibleText(toggle);
      expect(text.indexOf("Altimetry (Hi)")).toBeLessThan(text.indexOf("Biome"));
      expect(text).toContain("Biome40%");
      expect(text).not.toContain("+");
    });

    it("folds scan types beyond the second into +N", async () => {
      const toggle = await chip([
        sensor(2, true),
        sensor(1, true),
        sensor(8, true),
      ]);
      await waitFor(() => expect(visibleText(toggle)).toContain("+1"));
      expect(visibleText(toggle)).not.toContain("Biome");
    });

    it("keeps the mean when no scanner is in range", async () => {
      const toggle = await chip([sensor(1, false), sensor(2, false)]);
      await waitFor(() =>
        expect(visibleText(toggle)).toContain("Mean coverage32%"),
      );
    });
  });

  it("registers under the label a locked panel is titled with", () => {
    const panel = getAugmentsForSlot("ground-track.sections").find(
      (augment) => augment.id === "scansat-coverage-panel",
    );
    expect(panel?.label).toBe("Scan coverage");
  });

  it("locks only the row whose scan type the save has not unlocked, naming it", async () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);

    renderSlot(
      <TelemetryProvider client={client}>
        <WithScansatAvailability>
          <MappedBody>
            <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
          </MappedBody>
        </WithScansatAvailability>
      </TelemetryProvider>,
    );
    const meta = { quality: Quality.Loaded, source: "scansat" };
    act(() => {
      transport.emit("scansat.available", true, meta);
    });
    const panel = await screen.findByRole("region", {
      name: /Scan coverage for Kerbin/i,
    });
    await waitFor(() =>
      expect(transport.isSubscribed("scansat.coverage.Kerbin.1")).toBe(true),
    );
    act(() => {
      transport.emit("system.uplink.gates", lockedChannel("scansat.coverage.Kerbin.2"), meta);
    });
    await waitFor(() =>
      expect(visibleText(panel)).toContain("Missing tech: Advanced Electrics"),
    );
    act(() => {
      transport.emit("scansat.coverage.Kerbin.1", 67.6, meta);
      transport.emit("scansat.coverage.Kerbin.8", 29.6, meta);
    });
    await waitFor(() => expect(visibleText(panel)).toContain("68%"));
    const locked = within(panel).getByText("Missing tech: Advanced Electrics");
    expect(locked.closest("[data-coverage-row]")?.textContent).toContain("Alt Hi");
    expect(visibleText(panel)).toContain("68%");
    expect(visibleText(panel)).toContain("30%");
    expect(within(panel).getByText("Biome")).toBeInTheDocument();
  });

  it("draws nothing while the widget's Show scan coverage setting is off", async () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);

    // Two Ground Tracks on one screen, one with the setting off: the one left on
    // is the proof the panel had every chance to draw in the other.
    renderSlot(
      <TelemetryProvider client={client}>
        <WithScansatAvailability>
          <AugmentSettingsProvider
            settings={{ "scansat-coverage-panel": { show: false } }}
            setAugmentSetting={() => {}}
          >
            <MappedBody bodyName="Mun">
              <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
            </MappedBody>
          </AugmentSettingsProvider>
          <MappedBody>
            <AugmentSlot name="ground-track.sections" props={NO_PROPS} />
          </MappedBody>
        </WithScansatAvailability>
      </TelemetryProvider>,
    );
    act(() => {
      transport.emit("scansat.available", true, {
        quality: Quality.Loaded,
        source: "scansat",
      });
    });
    await screen.findByRole("region", { name: /Scan coverage for Kerbin/i });
    expect(screen.queryByRole("region", { name: /Scan coverage for Mun/i })).toBeNull();
    expect(transport.isSubscribed("scansat.coverage.Mun.2")).toBe(false);
  });

  it("declares Show scan coverage as a setting that is on by default", () => {
    const panel = getAugmentsForSlot("ground-track.sections").find(
      (augment) => augment.id === "scansat-coverage-panel",
    );
    expect(panel?.settings).toEqual([
      expect.objectContaining({ key: "show", label: "Show scan coverage", default: true }),
    ]);
  });
});
