import { UnlockKind } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearActionHandlers,
  screen,
  setupStreamFixture,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { LockScope } from "@ksp-gonogo/ui-kit";
import { renderWidget } from "@ksp-gonogo/ui-kit/testing";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import "./index.js";

/** A tech lock on one of MechJeb's commands locks that control, and the others stay in use. */

afterEach(() => {
  clearActionHandlers();
});

/** The widget inside the lock scope the dashboard puts round every widget. */
function renderLocked(command: string, tech: string) {
  const fixture = setupStreamFixture();
  renderWidget("mechjeb", {
    instanceId: "mj",
    config: { defaultAscentAltitudeKm: 100 },
    wrapper: ({ children }: { children: ReactNode }) => (
      <fixture.Provider>
        <LockScope fallback={<span>whole widget locked</span>}>
          {children}
        </LockScope>
      </fixture.Provider>
    ),
  });
  act(() => {
    fixture.emit("system.uplink.gates", {
      channels: [],
      gates: [
        {
          command,
          verdict: {
            outcome: 1,
            errorCode: "notUnlocked",
            detail: "",
            missing: [{ kind: UnlockKind.Tech, id: tech, name: tech }],
          },
        },
      ],
    });
  });
}

const button = (name: RegExp) => screen.getByRole("button", { name });

describe("MechJeb with one command not yet researched", () => {
  it("keeps the ascent and node controls where landing is locked", async () => {
    renderLocked("mechjeb.landAtTarget", "Unmanned Tech");
    await act(async () => {});

    expect(screen.queryByText("whole widget locked")).toBeNull();
    expect(button(/engage ascent autopilot/i)).toBeEnabled();
    expect(button(/execute next node/i)).toBeEnabled();
    expect(button(/land at target/i)).toHaveAttribute("aria-disabled", "true");
    expect(button(/land at target/i)).toHaveAccessibleDescription(
      /Missing tech: Unmanned Tech/,
    );
  });

  it("locks the ascent section alone where the ascent autopilot is locked", async () => {
    renderLocked("mechjeb.engageAscentAutopilot", "Flight Control");
    await act(async () => {});

    expect(screen.queryByText("whole widget locked")).toBeNull();
    expect(screen.getByText("Missing tech: Flight Control")).toBeInTheDocument();
    expect(button(/execute next node/i)).toBeEnabled();
    expect(button(/land at target/i)).toBeEnabled();
  });
});
