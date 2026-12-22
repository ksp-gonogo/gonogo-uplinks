import {
  act,
  pathSourceStandIn,
  setupStreamFixture,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { renderWidget } from "@ksp-gonogo/ui-kit/testing";
import { describe, expect, it } from "vitest";
import scene from "./__fixtures__/mun-l1-holding-station.json" with {
  type: "json",
};
import "./index.js";

describe("LibrationPoints opened on a paused game", () => {
  it("draws the pair once the provider places its bodies, though the instant shown never moves", async () => {
    let answerBodies: () => void = () => {};
    const placed = new Promise<void>((resolve) => {
      answerBodies = resolve;
    });
    const fixture = setupStreamFixture({
      pinnedUt: 1000,
      paths: {
        paths: (asks) => pathSourceStandIn.paths(asks),
        bodies: async (ask, listed) => {
          await placed;
          return pathSourceStandIn.bodies(ask, listed);
        },
      },
    });
    const { container } = renderWidget("libration-points", {
      instanceId: "lp-paused",
      config: { pair: "Mun" },
      wrapper: fixture.Provider,
    });
    act(() => {
      for (const e of scene._stream.emits) fixture.emit(e.topic, e.payload);
    });
    // Long enough for the widget to have read the bodies it was asked to draw.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(container.querySelector("[data-libration-frame]")).toBeNull();

    await act(async () => answerBodies());
    await waitFor(() =>
      expect(container.querySelector("[data-libration-frame]")).not.toBeNull(),
    );
    expect(container.querySelector("[data-libration-vessel]")).not.toBeNull();
  });
});
