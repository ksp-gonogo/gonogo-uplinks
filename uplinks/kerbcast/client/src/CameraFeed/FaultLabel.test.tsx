import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FaultLabel } from "./FaultLabel.js";

const FAULT = { side: "signal", label: "NO SIGNAL", tone: "nogo" } as const;

/** What a test fires when an observed element changes size. */
let resized: Array<() => void> = [];

function stubResizes() {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly changed: () => void) {}
      observe() {
        resized.push(this.changed);
      }
      disconnect() {
        resized = resized.filter((c) => c !== this.changed);
      }
    },
  );
}

afterEach(() => {
  resized = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A feed 100 px down the page whose camera name ends `titleBottom` px below the top of the picture. */
function feed(titleBottom: () => number, children = <FaultLabel fault={FAULT} placement="static" />) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return { top: 100, bottom: this.tagName === "H3" ? 100 + titleBottom() : 300 } as DOMRect;
  });
  return render(
    <div>
      <div data-kc-signal="live">
        <div>
          <div>
            <h3>Cam Relay A</h3>
          </div>
        </div>
      </div>
      {children}
    </div>,
  );
}

const top = () => screen.getByRole("status").style.top;

describe("the label of a feed's fault", () => {
  it("sits below the camera's name, however many lines that takes", () => {
    stubResizes();
    feed(() => 33);
    expect(top()).toMatch(/^calc\(33px \+ var\(/);
  });

  it("moves down with the name when the buttons push it below them", () => {
    stubResizes();
    let bottom = 20;
    feed(() => bottom);
    expect(top()).toMatch(/^calc\(20px/);
    bottom = 48;
    act(() => {
      for (const changed of resized) changed();
    });
    expect(top()).toMatch(/^calc\(48px/);
  });

  it("stays centred over a picture that cannot be shown", () => {
    stubResizes();
    feed(() => 33, <FaultLabel fault={FAULT} placement="centre" />);
    expect(top()).toBe("");
  });
});
