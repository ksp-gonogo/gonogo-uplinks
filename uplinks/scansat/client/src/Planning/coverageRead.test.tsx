import {
  act,
  createTestTelemetryClient,
  render,
  StubTransport,
  TelemetryProvider,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../topics.js";
import { relay } from "./coverageRead.js";

const GRID = { width: 2, height: 1, heights: btoa(String.fromCharCode(0, 0, 100, 0)) };

describe("the terrain a scan step's rule is answered from", () => {
  let transport: StubTransport;
  const unmounts: Array<() => void> = [];

  beforeEach(() => {
    transport = new StubTransport();
    const view = render(
      <TelemetryProvider client={createTestTelemetryClient(transport)}>
        <span />
      </TelemetryProvider>,
    );
    unmounts.push(view.unmount);
  });
  afterEach(() => {
    vi.useRealTimers();
    for (const u of unmounts) u();
    unmounts.length = 0;
  });

  it("is read from the topic delivered now as well as the flight one", async () => {
    const answered = relay({ height: { body: "Kerbin" } });
    await waitFor(() => expect(transport.isSubscribed("scansat.savedheight.Kerbin")).toBe(true));
    expect(transport.isSubscribed("scansat.height.Kerbin")).toBe(true);

    act(() => {
      transport.emit("scansat.savedheight.Kerbin", GRID);
    });

    await expect(answered).resolves.toEqual(GRID);
  });

  it("is still answered by the flight topic", async () => {
    const answered = relay({ height: { body: "Mun" } });
    await waitFor(() => expect(transport.isSubscribed("scansat.height.Mun")).toBe(true));

    act(() => {
      transport.emit("scansat.height.Mun", GRID);
    });

    await expect(answered).resolves.toEqual(GRID);
  });

  /*
   * The mod refuses to re-send a Topic's last value to a subscriber that comes back within
   * a few seconds, and in the editor nothing else sends it, so a second read has to be
   * answered from the subscription the first one opened.
   */
  it("answers a second read soon after the first without the mod sending the coverage again", async () => {
    const plane = { bits: btoa(String.fromCharCode(255)) };
    const first = relay({ plane: { body: "Duna", type: 1 } });
    await waitFor(() => expect(transport.isSubscribed("scansat.saved.Duna.1")).toBe(true));
    act(() => {
      transport.emit("scansat.saved.Duna.1", plane);
    });
    await expect(first).resolves.toEqual(plane);

    vi.useFakeTimers();
    await expect(relay({ plane: { body: "Duna", type: 1 } })).resolves.toEqual(plane);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(transport.isSubscribed("scansat.saved.Duna.1")).toBe(false);
    expect(transport.isSubscribed("scansat.mask.Duna.1")).toBe(false);
  });

  it("lets the Topics go once it has held them past the mod's refusal to re-send", async () => {
    const answered = relay({ height: { body: "Eve" } });
    await waitFor(() => expect(transport.isSubscribed("scansat.savedheight.Eve")).toBe(true));
    vi.useFakeTimers();
    act(() => {
      transport.emit("scansat.savedheight.Eve", GRID);
    });
    await expect(answered).resolves.toEqual(GRID);
    expect(transport.isSubscribed("scansat.savedheight.Eve")).toBe(true);

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(transport.isSubscribed("scansat.savedheight.Eve")).toBe(false);
    expect(transport.isSubscribed("scansat.height.Eve")).toBe(false);
  });
});
