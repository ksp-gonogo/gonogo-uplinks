/**
 * Integration proof for the kOS Script Runner widget: the real component,
 * the real `useStream("kos.processors")` CPU read, and the real
 * `kosSource.executeScript` dispatch → correlate → resolve pipeline, over a
 * real `TelemetryProvider`. Nothing internal is mocked: only the wire is
 * faked, via `FakeKosUplink` (the same `StubTransport`-backed responder the
 * executeScript / CPU-discovery integration tests use).
 */

import {
  act,
  fireEvent,
  render,
  screen,
  TelemetryProvider,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { expectNoA11yViolations } from "@ksp-gonogo/ui-kit/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeKosUplink } from "../test/FakeKosUplink.js";
import { kosSource } from "../dataSource/kos.js";
import { KosScriptRunnerComponent } from "./index.js";

function renderWidget(config: { cpuName?: string; scriptPath?: string } = {}) {
  const fake = FakeKosUplink.install();
  const utils = render(
    <TelemetryProvider client={fake.client}>
      <KosScriptRunnerComponent id="kos-script-runner-1" config={config} />
    </TelemetryProvider>,
  );
  return { fake, ...utils };
}

describe("KosScriptRunner", () => {
  afterEach(() => {
    kosSource.disconnect();
    FakeKosUplink.uninstall();
    localStorage.clear();
  });

  it("dispatches the script with typed args and shows the correlated result", async () => {
    const { fake } = renderWidget();
    fake.setCpus([{ number: 7, tagname: "lander" }]);
    fake.registerScript(
      "0:/deltav.ks",
      (inv) => ({ fields: { dv: inv.args[0] as number, ok: true } }),
    );

    // The sole CPU auto-selects: its tagname shows up as the target.
    await waitFor(() => expect(screen.getByText("lander")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Script path"), {
      target: { value: "0:/deltav.ks" },
    });
    fireEvent.change(screen.getByLabelText("Arguments"), {
      target: { value: "42" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    await waitFor(() => expect(screen.getByText("OK")).toBeInTheDocument());
    // The returned fields are surfaced inline.
    expect(screen.getByText("dv")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("ok")).toBeInTheDocument();

    // The number arg reached the script as a bare number, not a quoted string.
    const [invocation] = fake.invocations();
    expect(invocation.script).toBe("0:/deltav.ks");
    expect(invocation.args).toEqual([42]);
  });

  it("draws a returned list and vector through the whole pipeline", async () => {
    const { fake } = renderWidget();
    fake.setCpus([{ number: 7, tagname: "lander" }]);
    fake.registerScript("0:/report.ks", () => ({
      fields: {
        engines: {
          kind: "list",
          type: "List",
          omitted: 0,
          items: ["LV-T45", "LV-909"],
        },
        v: { kind: "vector", x: 1, y: 2, z: 3, magnitude: 3.7417 },
      },
    }));
    await waitFor(() => expect(screen.getByText("lander")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Script path"), {
      target: { value: "0:/report.ks" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    await waitFor(() => expect(screen.getByText("OK")).toBeInTheDocument());
    expect(screen.getByText("[1]")).toBeInTheDocument();
    expect(screen.getByText("LV-909")).toBeInTheDocument();
    expect(screen.getByText("3.7417")).toBeInTheDocument();
  });

  it("shows the latest logged value and a short history while the run goes on", async () => {
    const { fake } = renderWidget();
    fake.setCpus([{ number: 7, tagname: "lander" }]);
    fake.registerScript("0:/watch.ks", (_inv, run) => {
      run.log(100);
      run.log(200);
      run.log({ kind: "vector", x: 1, y: 2, z: 3, magnitude: 3.7417 });
      return { fields: { done: true } };
    });
    await waitFor(() => expect(screen.getByText("lander")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Script path"), {
      target: { value: "0:/watch.ks" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    await waitFor(() => expect(screen.getByText("OK")).toBeInTheDocument());
    expect(screen.getByText("3 values")).toBeInTheDocument();
    expect(screen.getByText("#0")).toBeInTheDocument();
    expect(screen.getByText("#2")).toBeInTheDocument();
    expect(screen.getByText("done")).toBeInTheDocument();
  });

  it("says no run has happened before the first press", async () => {
    const { fake } = renderWidget();
    fake.setCpus([{ number: 7, tagname: "lander" }]);
    await waitFor(() => expect(screen.getByText("lander")).toBeInTheDocument());

    expect(screen.getByText("No run yet")).toBeInTheDocument();
  });

  it("runs the script once when Run is pressed twice before the screen redraws", async () => {
    const { fake } = renderWidget();
    fake.setCpus([{ number: 7, tagname: "lander" }]);
    fake.registerScript("0:/deltav.ks", () => ({ fields: { ok: true } }));
    await waitFor(() => expect(screen.getByText("lander")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Script path"), {
      target: { value: "0:/deltav.ks" },
    });

    const run = screen.getByRole("button", { name: "Run" });
    act(() => {
      run.click();
      run.click();
    });

    await waitFor(() => expect(screen.getByText("OK")).toBeInTheDocument());
    expect(fake.invocations()).toHaveLength(1);
  });

  it("surfaces a script-author fault as a script error, inline", async () => {
    const { fake } = renderWidget();
    fake.setCpus([{ number: 7, tagname: "lander" }]);
    fake.registerScript(
      "0:/bad.ks",
      () => ({ error: "undefined variable FOO" }),
    );

    await waitFor(() => expect(screen.getByText("lander")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Script path"), {
      target: { value: "0:/bad.ks" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    await waitFor(() =>
      expect(screen.getByText("Script error")).toBeInTheDocument(),
    );
    expect(screen.getByText(/undefined variable FOO/)).toBeInTheDocument();
  });

  it("offers a CPU picker and dispatches to the picked CPU when several are present", async () => {
    const { fake } = renderWidget();
    fake.setCpus([
      { number: 7, tagname: "lander" },
      { number: 9, tagname: "probe" },
    ]);
    fake.registerScript("0:/ping.ks", () => ({ fields: { pong: 1 } }));

    const select = await screen.findByLabelText("CPU");
    fireEvent.change(select, { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("Script path"), {
      target: { value: "0:/ping.ks" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    await waitFor(() => expect(screen.getByText("OK")).toBeInTheDocument());
    expect(fake.invocations()[0].cpu.tagname).toBe("probe");
  });

  it("lists an untagged CPU by its part name and dispatches to its core", async () => {
    const { fake } = renderWidget();
    fake.setCpus([
      { number: 7, tagname: "lander" },
      { number: 12, tagname: null, part: "CX-4181" },
    ]);
    fake.registerScript("0:/ping.ks", () => ({ fields: { pong: 1 } }));

    const select = await screen.findByLabelText("CPU");
    expect(screen.getByRole("option", { name: "lander" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "CX-4181" })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Script path"), {
      target: { value: "0:/ping.ks" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    await waitFor(() => expect(screen.getByText("OK")).toBeInTheDocument());
    expect(fake.invocations()[0].cpu.coreId).toBe(12);
    expect(screen.getByText("on CX-4181")).toBeInTheDocument();
  });

  it("degrades gracefully before kos.processors has reported: Run is disabled and the silence is named", async () => {
    renderWidget();
    // No setCpus(): the channel has said NOTHING. That is not evidence the
    // vessel carries no CPU, so the copy must not claim it is.
    await waitFor(() =>
      expect(screen.getByText(/kos\.processors/i)).toBeInTheDocument(),
    );
    expect(screen.queryByText(/No kOS CPU available/)).toBeNull();
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
  });

  it("degrades gracefully with a reported-empty CPU list: Run is disabled and a clear reason is shown", async () => {
    const { fake } = renderWidget();
    fake.setCpus([]);
    await waitFor(() =>
      expect(screen.getByText(/No kOS CPU available/)).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "Run" })).toBeDisabled();
  });

  /*
   * The round-trip chip had no coverage at all: no match for
   * `comms.delay`, `round-trip` or `oneWay` anywhere in this file. It reads a
   * WRAPPED `Value<"s">`, and nothing here would have noticed the widget
   * reaching for the wrong field of it, or quoting the one-way figure where
   * the operator waits out two.
   */
  it("quotes the DOUBLED round-trip in the result header when a one-way delay is being published", async () => {
    const { fake } = renderWidget();
    fake.setCpus([{ number: 7, tagname: "lander" }]);
    await waitFor(() => expect(screen.getByText("lander")).toBeInTheDocument());

    act(() =>
      fake.transport.emit("comms.delay", {
        oneWaySeconds: 3.8,
        source: "SignalDelay",
      }),
    );

    const chip = await screen.findByLabelText("Signal round-trip");
    // 2 x 3.8, the wait the operator actually sits through: dispatch out and
    // result back.
    expect(chip.textContent).toContain("7.6");
  });

  it("draws no round-trip chip when nothing is publishing a delay, and says so for a measured zero", async () => {
    const { fake } = renderWidget();
    fake.setCpus([{ number: 7, tagname: "lander" }]);
    await waitFor(() => expect(screen.getByText("lander")).toBeInTheDocument());

    // Nothing on comms.delay: no figure exists, so none is quoted.
    expect(screen.queryByLabelText("Signal round-trip")).toBeNull();

    // A measured zero is a different fact from silence: the link IS instant,
    // and the operator is told so rather than shown the same blank.
    act(() =>
      fake.transport.emit("comms.delay", {
        oneWaySeconds: 0,
        source: "NoCommsModel",
      }),
    );

    const chip = await screen.findByLabelText("Signal round-trip");
    expect(chip.textContent).toContain("instant");
  });

  it("has no accessibility violations", async () => {
    const { fake, container } = renderWidget();
    fake.setCpus([{ number: 7, tagname: "lander" }]);
    await waitFor(() => expect(screen.getByText("lander")).toBeInTheDocument());
    await expectNoA11yViolations(container);
  });

  it("keeps waiting on a long run past the call timeout instead of cutting it off", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { fake } = renderWidget();
      fake.setCpus([{ number: 7, tagname: "lander" }]);
      fake.registerScript("0:/launch.ks", () => new Promise(() => {}));
      await waitFor(() => expect(screen.getByText("lander")).toBeInTheDocument());

      fireEvent.change(screen.getByLabelText("Script path"), {
        target: { value: "0:/launch.ks" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Run" }));
      await waitFor(() => expect(fake.invocations()).toHaveLength(1));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(screen.queryByText(/did not respond/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

