import { render, screen, TelemetryProvider, waitFor } from "@ksp-gonogo/sitrep-sdk/testing";
import { expectNoA11yViolations } from "@ksp-gonogo/ui-kit/testing";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeKosUplink } from "../test/FakeKosUplink.js";
import { COPY_AT_LAUNCH, CopyAtLaunch, copyQuestion, NOT_NOW } from "./copyAtLaunch.js";

const ASKS = copyQuestion("launch.ks", "flight");

const FLIGHT = { partId: "1", part: "KAL9000", tag: "flight", bootFile: null, capacity: 10000, files: ["lib/staging.ks"] };

function renderDialog() {
  const fake = FakeKosUplink.install();
  fake.setLoadout([FLIGHT]);
  const onDone = vi.fn();
  const view = render(
    <TelemetryProvider client={fake.client}>
      <CopyAtLaunch client={fake.client} cpu={FLIGHT} file="launch.ks" onDone={onDone} />
    </TelemetryProvider>,
  );
  return { fake, onDone, ...view };
}

afterEach(() => FakeKosUplink.uninstall());

describe("copying a script step's file to its CPU at launch", () => {
  it("asks by file and CPU name, and confirming adds the file to that CPU's launch files", async () => {
    expect(ASKS).toBe("Copy launch.ks to flight at launch?");
    const { fake, onDone, container } = renderDialog();
    await expectNoA11yViolations(container);

    await userEvent.click(screen.getByRole("button", { name: COPY_AT_LAUNCH }));

    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true));
    expect(fake.loadout[0]?.files).toEqual(["lib/staging.ks", "launch.ks"]);
  });

  it("shows the game's refusal and leaves the dialog open", async () => {
    const { fake, onDone } = renderDialog();
    fake.setLoadout([{ ...FLIGHT, partId: "2" }]);

    await userEvent.click(screen.getByRole("button", { name: COPY_AT_LAUNCH }));

    expect((await screen.findByRole("alert")).textContent).toBe("That CPU is no longer on the craft.");
    expect(onDone).not.toHaveBeenCalled();
    expect(fake.loadout[0]?.files).toEqual(["lib/staging.ks"]);
  });

  it("declining sends nothing and leaves the CPU as it was", async () => {
    const { fake, onDone } = renderDialog();

    await userEvent.click(screen.getByRole("button", { name: NOT_NOW }));

    expect(onDone).toHaveBeenCalledWith(false);
    expect(fake.loadout[0]?.files).toEqual(["lib/staging.ks"]);
  });
});
