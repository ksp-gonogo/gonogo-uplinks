import {
  act,
  createTestTelemetryClient,
  render,
  StubTransport,
  TelemetryProvider,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../topics.js";
import { useSavedBiomeGrid, useSavedHeightGrid } from "./useScanLayers.js";

function Grids({ body }: { body: string }) {
  const heights = useSavedHeightGrid(body);
  const biomes = useSavedBiomeGrid(body);
  return (
    <output>
      {heights ? `height ${heights.width}x${heights.height}` : "no height"};{" "}
      {biomes ? `biome ${biomes.width}x${biomes.height}` : "no biome"}
    </output>
  );
}

const heightGrid = {
  width: 2,
  height: 1,
  minMetres: 0,
  maxMetres: 100,
  heights: btoa(String.fromCharCode(0, 0, 100, 0)),
};
const biomeGrid = {
  width: 2,
  height: 1,
  biomes: [{ name: "Water", colour: 0x0000ff }],
  indices: btoa(String.fromCharCode(0, 0)),
};

describe("the grids a Planning screen paints from", () => {
  let transport: StubTransport;
  const unmounts: Array<() => void> = [];

  beforeEach(() => {
    transport = new StubTransport();
  });
  afterEach(() => {
    for (const u of unmounts) u();
    unmounts.length = 0;
  });

  function mount() {
    const view = render(
      <TelemetryProvider client={createTestTelemetryClient(transport)}>
        <Grids body="Kerbin" />
      </TelemetryProvider>,
    );
    unmounts.push(view.unmount);
    return view;
  }

  it("subscribes to the topics delivered now as well as the flight ones, for both grids", async () => {
    mount();
    await waitFor(() => expect(transport.isSubscribed("scansat.savedheight.Kerbin")).toBe(true));
    expect(transport.isSubscribed("scansat.height.Kerbin")).toBe(true);
    expect(transport.isSubscribed("scansat.savedbiome.Kerbin")).toBe(true);
    expect(transport.isSubscribed("scansat.biome.Kerbin")).toBe(true);
  });

  it("takes a grid that arrives on the topic delivered now, as the editor's only one does", async () => {
    const view = mount();
    await waitFor(() => expect(transport.isSubscribed("scansat.savedheight.Kerbin")).toBe(true));
    act(() => {
      transport.emit("scansat.savedheight.Kerbin", heightGrid);
      transport.emit("scansat.savedbiome.Kerbin", biomeGrid);
    });
    await waitFor(() => expect(view.container.textContent).toBe("height 2x1; biome 2x1"));
  });
});
