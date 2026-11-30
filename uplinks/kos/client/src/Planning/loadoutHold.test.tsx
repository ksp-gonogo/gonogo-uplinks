import { getRootProviders } from "@ksp-gonogo/sitrep-sdk";
import { act, createTestTelemetryClient, render, StubTransport, TelemetryProvider } from "@ksp-gonogo/sitrep-sdk/testing";
import { describe, expect, it } from "vitest";
import "./loadoutHold.js";

describe("the kOS plan's root provider", () => {
  it("holds the craft's CPUs on the screen's stream while the game is in the VAB or SPH, and lets go when unmounted", async () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);
    const provider = getRootProviders().find((p) => p.id.endsWith("plan-loadout"));
    expect(provider).toBeDefined();
    const Provider = provider!.Provider;

    const view = render(
      <TelemetryProvider client={client}>
        <Provider screen="main">
          <span />
        </Provider>
      </TelemetryProvider>,
    );
    await act(async () => transport.emit("spaceCenter.scene", { scene: "Editor" }));
    expect(transport.isSubscribed("kos.loadout")).toBe(true);

    view.unmount();
    expect(transport.isSubscribed("kos.loadout")).toBe(false);
  });
});
