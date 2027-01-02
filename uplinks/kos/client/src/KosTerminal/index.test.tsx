import type { PendingUplinkQueue } from "@ksp-gonogo/sitrep-sdk";
import { clearRegistry } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  fireEvent,
  render,
  screen,
  setupStreamFixture,
  type WireOf,
  waitFor,
 makeMeta,
} from "@ksp-gonogo/sitrep-sdk/testing";
import {
  expectNoA11yViolations,
  installFixedSizeResizeObserver,
  visibleText,
} from "@ksp-gonogo/ui-kit/testing";
import { userEvent } from "@testing-library/user-event";
import { Terminal } from "@xterm/xterm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KosProcessorInfo } from "../__generated__/contract.js";
import { kosSource } from "../dataSource/kos.js";
import { sentCommand, sentCommands } from "../test/recordedCommands.js";
import { KosTerminalComponent } from "./index.js";

/** The two lists of the command queue that every supported Gonogo sends. */
type CommandQueue = Pick<PendingUplinkQueue, "pending" | "settled">;

// xterm.js needs a canvas-capable DOM jsdom doesn't provide. Mock it at the
// library boundary: the real component logic, stream hooks, and command
// dispatch all run, only the renderer is stubbed.
const termSpies = vi.hoisted(() => ({
  loadAddon: vi.fn(),
  open: vi.fn(),
  write: vi.fn((_data: string, parsed?: () => void) => parsed?.()),
  writeln: vi.fn<(data: string) => void>(),
  onData: vi.fn<(handler: (data: string) => void) => void>(),
  attachCustomKeyEventHandler:
    vi.fn<(handler: (event: KeyboardEvent) => boolean) => void>(),
  onResize:
    vi.fn<(handler: (size: { cols: number; rows: number }) => void) => void>(),
  dispose: vi.fn(),
  // Real xterm has one, and the Send button calls it: a click lands on the
  // button, so without handing focus back the next thing typed goes nowhere.
  focus: vi.fn(),
  rows: 24,
  cols: 80,
  buffer: {
    active: { baseY: 0, cursorX: 0, cursorY: 0, getLine: () => undefined },
  },
}));

vi.mock("@xterm/xterm", () => ({
  Terminal: vi.fn(function (this: { options: Record<string, unknown> }) {
    Object.assign(this, termSpies);
    /*
     * Real xterm exposes a live, settable `.options` bag (see the widget's
     * cursor-blink sync effect, which writes `term.options.cursorBlink`
     * whenever line mode toggles): mirror that shape here rather than
     * defensively guarding the component for a test-only gap.
     */
    this.options = {};
  }),
}));

vi.mock("@xterm/addon-fit", () => ({
  FitAddon: vi.fn(function (this: {
    fit: ReturnType<typeof vi.fn>;
    proposeDimensions: ReturnType<typeof vi.fn>;
  }) {
    this.fit = vi.fn();
    this.proposeDimensions = vi.fn(() => ({ cols: 80, rows: 24 }));
  }),
}));

vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

// jsdom has no ResizeObserver; the terminal waits for a sized container.
installFixedSizeResizeObserver({ width: 800, height: 400 });

const ONE_CPU: KosProcessorInfo[] = [
  {
    coreId: 7,
    tag: "lander",
    hasBooted: true,
    bootFilePath: undefined,
    processorMode: "READY", noRoomAtLaunch: [], missingAtLaunch: [], failedAtLaunch: [],
  },
];

const TWO_CPUS: KosProcessorInfo[] = [
  { ...ONE_CPU[0], coreId: 7, tag: "lander" },
  {
    coreId: 9,
    tag: "probe",
    hasBooted: true,
    bootFilePath: undefined,
    processorMode: "READY", noRoomAtLaunch: [], missingAtLaunch: [], failedAtLaunch: [],
  },
];

/**
 * A fixture wired to record every command the widget dispatches, so the tests
 * assert the real open/keystroke/close/resize round-trips (not a mocked
 * hook). `commands` mirrors `setCommandHandler`'s `(command, args)` calls,
 * same shape every existing test here already asserts against; a test that
 * also needs the envelope's `label` reads `fixture.transport.sentCommands`
 * directly (see that field's own doc comment on `StubTransport`).
 */
function terminalFixture(opts?: { pinnedUt?: number }) {
  const fixture = setupStreamFixture({
    pinnedUt: opts?.pinnedUt ?? 10,
  });
  const commands: Array<{ command: string; args: unknown }> = [];
  fixture.transport.setCommandHandler((command, args) => {
    commands.push({ command, args });
    return { success: true };
  });
  return { ...fixture, commands };
}

function getOnData(): (data: string) => void {
  return termSpies.onData.mock.calls[0][0];
}

/**
 * Minimal single-active-line terminal emulator over the sequence of
 * `write()` calls xterm would have received, just enough to distinguish
 * "the typed line was committed to the terminal buffer once" from "twice",
 * without reimplementing VT100. Interprets `\r` (return to column 0), `\n`
 * (commit the current line and start a fresh one), `\b` (destructive
 * backspace, as emitted by handleLineModeChar's `"\b \b"`), and `\x1b[K`
 * (erase from the cursor to end of line, the escape a fix for the
 * double-echo bug retracts a local composition with).
 */
function replayCommittedLines(writes: string[]): string[] {
  const committed: string[] = [];
  let line = "";
  let col = 0;
  for (const chunk of writes) {
    let i = 0;
    while (i < chunk.length) {
      const ch = chunk[i];
      if (ch === "\r") {
        col = 0;
        i++;
        continue;
      }
      if (ch === "\n") {
        committed.push(line);
        line = "";
        col = 0;
        i++;
        continue;
      }
      if (ch === "\x1b" && chunk.slice(i, i + 3) === "\x1b[K") {
        line = line.slice(0, col);
        i += 3;
        continue;
      }
      if (ch === "\b") {
        col = Math.max(0, col - 1);
        i++;
        continue;
      }
      line = line.slice(0, col) + ch + line.slice(col + 1);
      col++;
      i++;
    }
  }
  return committed;
}

describe("KosTerminal: streamed over the Uplink (no proxy)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRegistry();
  });
  afterEach(() => {
    clearRegistry();
  });

  it("says the channel has not reported yet when kos.processors has pushed nothing", () => {
    // Nothing emitted: the channel is SILENT, which is not the same claim as
    // "this vessel carries no kOS CPU". The mod publishes an explicit empty
    // list for the latter (see the next test), so the two are distinguishable
    // on the wire and must not render the same sentence.
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    expect(screen.getByRole("status")).toHaveTextContent(/kos\.processors/i);
    expect(screen.getByRole("status")).not.toHaveTextContent(
      /No kOS CPUs detected/i,
    );
  });

  it("shows the definite no-CPU state once kos.processors reports an empty list", async () => {
    // KosExtension.Ksp.cs publishes an empty list on its kOS-unavailable
    // path specifically so the client can draw a definite "no kOS" rather
    // than hang. This is that render.
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );

    act(() => fixture.emit("kos.processors", []));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        /No kOS CPUs detected/i,
      ),
    );
  });

  it("auto-attaches to the sole CPU and writes downlink frames to xterm", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );

    act(() => fixture.emit("kos.processors", ONE_CPU));

    // The live screen subscribes to that CPU's terminal downlink.
    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(true),
    );

    act(() =>
      fixture.emit("kos.terminal.7", {
        coreId: 7,
        chunk: "hello kOS",
        fullRepaint: true,
      }),
    );
    await waitFor(() =>
      expect(termSpies.write).toHaveBeenCalledWith(
        "hello kOS",
        expect.any(Function),
      ),
    );
  });

  it("tags the screen HELD once the link drops", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU, { validAt: 10 }));
    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(true),
    );
    expect(screen.queryByText("HELD")).toBeNull();

    act(() => {
      fixture.store.setTransportConnected(false);
      fixture.store.beginFrame();
    });
    expect(await screen.findByText("HELD")).toBeTruthy();
  });

  it("sizes the CPU's screen (kos.terminal.resize) on attach, with no claim on the terminal", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));

    await waitFor(() => {
      const resize = sentCommand(fixture.commands, "kos.terminal.resize");
      expect(resize).toBeDefined();
      expect(resize?.args).toEqual({ coreId: 7, cols: 80, rows: 24 });
    });
  });

  it("forwards keystrokes as kos.keystroke commands with just the coreId and the text", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()('PRINT "hi".\r'));

    await waitFor(() => {
      const key = sentCommand(fixture.commands, "kos.keystroke");
      expect(key).toBeDefined();
      expect(key?.args.chars).toBe('PRINT "hi".\r');
      expect(key?.args).toEqual({ coreId: 7, chars: 'PRINT "hi".\r' });
    });
  });

  it("read-only: registers no keystroke handler and sends no resize", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ readOnly: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));

    // It still subscribes to the downlink (a passive viewer)...
    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(true),
    );
    // ...but never wires input or sizes the CPU's screen.
    await new Promise((r) => setTimeout(r, 20));
    expect(termSpies.onData).not.toHaveBeenCalled();
    expect(
      fixture.commands.some((c) => c.command === "kos.terminal.resize"),
    ).toBe(false);
  });

  it("defaults to line mode when no lineMode is configured", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));

    await waitFor(() =>
      expect(screen.getByLabelText("Line-mode input")).toBeInTheDocument(),
    );
  });

  it("keeps the composition bar INSIDE the console's own border", async () => {
    /*
     * The bar used to hang below the frame as a box of its own, which is not
     * the shape of any other widget in the app and made this console and
     * Commcast's read as unrelated components rather than one with two tones.
     * A role query cannot see it: the bar rendered perfectly well outside.
     */
    const fixture = terminalFixture();
    const { container } = render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));

    const bar = await screen.findByRole("group", { name: "Line-mode input" });
    const frame = container.querySelector("[data-console-frame]");
    expect(frame).not.toBeNull();
    expect(frame?.contains(bar)).toBe(true);
  });

  it("char-mode: shows a signal-delay badge with the time to reach the CPU", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: false }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(true),
    );

    act(() =>
      fixture.emit("comms.delay", {
        oneWaySeconds: 3.8,
        source: "SignalDelay",
      }),
    );

    /*
     * The ONE-WAY figure, not twice it. What the operator is waiting on is the
     * keystroke arriving at the CPU; the echo coming back is the acknowledgement
     * and is a separate wait. Doubling 3.8 into "7.6" quoted them the wrong one.
     *
     * `visibleText`, not `toHaveTextContent`: the badge renders through <Unit>,
     * whose raw textContent carries the unit's spoken word for a screen reader
     * ("3.8 s seconds") alongside a thin space. `visibleText` is what a sighted
     * reader sees.
     */
    await waitFor(() =>
      expect(visibleText(screen.getByLabelText("Signal delay"))).toContain(
        "~3.8 s",
      ),
    );
  });

  it("char-mode: hangs the delay reading in the console's own standing slot", async () => {
    /*
     * The same slot Commcast's badge hangs in, so the two consoles put the
     * reading in one place. It used to be a corner of the screen, pinned by
     * this widget with its own absolute rule, which is why the other console
     * could put its copy beside Send and nothing noticed. It is the frame's
     * foot now, over the composition bar's top border, aligned to the
     * column the uplink queue's countdowns run in.
     *
     * A structural query, because position is invisible to a role query: both
     * consoles rendered a perfectly good badge while it hung in two different
     * places.
     */
    const fixture = terminalFixture();
    const { container } = render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: false }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(true),
    );
    act(() =>
      fixture.emit("comms.delay", {
        oneWaySeconds: 0.4,
        source: "SignalDelay",
      }),
    );

    const badge = await screen.findByLabelText("Signal delay");
    const standing = container.querySelector("[data-console-standing]");
    expect(standing).not.toBeNull();
    expect(standing?.contains(badge)).toBe(true);
    /*
     * Never over the emulator screen: char mode is the one arm that always
     * badges, so this is also the state that had a chip on the terminal at
     * every separation.
     */
    const frame = container.querySelector("[data-console-frame]");
    expect(frame?.firstElementChild?.contains(badge)).toBe(false);
  });

  it("char-mode: no measurable path (null oneWaySeconds) hides the badge instead of crashing", async () => {
    // comms-delay-nullable-when-no-path fix: `oneWaySeconds` is null when
    // there is no measurable ControlPath (as opposed to 0 for the
    // delay-disabled-but-connected case). The badge must treat null the same
    // as the old 0 sentinel: hidden, never a runtime crash on `null * 2`.
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: false }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(true),
    );

    act(() =>
      fixture.emit("comms.delay", {
        oneWaySeconds: null,
        source: "None",
      }),
    );

    await waitFor(() => {
      expect(screen.queryByLabelText("Signal delay")).not.toBeInTheDocument();
    });
  });

  it("line-mode: sends the whole composed line as one keystroke on Enter", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    const onData = getOnData();
    act(() => {
      for (const ch of "list.") onData(ch);
      onData("\r");
    });

    await waitFor(() => {
      const keys = sentCommands(fixture.commands, "kos.keystroke");
      expect(keys).toHaveLength(1);
      expect(keys[0].args.chars).toBe("list.\r");
    });
  });

  describe("line-mode: text-editing shortcuts", () => {
    function keyHandler(): (event: KeyboardEvent) => boolean {
      return termSpies.attachCustomKeyEventHandler.mock.calls[0][0];
    }

    function chord(key: string, init: KeyboardEventInit): KeyboardEvent {
      return new KeyboardEvent("keydown", { key, ...init });
    }

    async function mountLineMode() {
      const fixture = terminalFixture();
      render(
        <fixture.Provider>
          <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
        </fixture.Provider>,
      );
      act(() => fixture.emit("kos.processors", ONE_CPU));
      await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());
      return fixture;
    }

    it("Ctrl+Backspace deletes a word and Enter still sends the edited line", async () => {
      const fixture = await mountLineMode();
      const onData = getOnData();
      let passedToXterm = true;
      act(() => {
        for (const ch of "print altitude") onData(ch);
        passedToXterm = keyHandler()(chord("Backspace", { ctrlKey: true }));
        onData("\r");
      });
      expect(passedToXterm).toBe(false);
      await waitFor(() => {
        const keys = sentCommands(fixture.commands, "kos.keystroke");
        expect(keys).toHaveLength(1);
        expect(keys[0].args.chars).toBe("print \r");
      });
    });

    it("Ctrl+Left moves by word so the next character inserts there", async () => {
      const fixture = await mountLineMode();
      const onData = getOnData();
      act(() => {
        for (const ch of "print altitude") onData(ch);
        keyHandler()(chord("ArrowLeft", { ctrlKey: true }));
        onData("X");
        onData("\r");
      });
      await waitFor(() => {
        const keys = sentCommands(fixture.commands, "kos.keystroke");
        expect(keys[0].args.chars).toBe("print Xaltitude\r");
      });
    });

    it("leaves plain arrows and history recall to xterm", async () => {
      const fixture = await mountLineMode();
      const onData = getOnData();
      act(() => {
        for (const ch of "list.") onData(ch);
        onData("\r");
      });
      let passedArrow = false;
      act(() => {
        passedArrow = keyHandler()(chord("ArrowLeft", {}));
        onData("\x1b[A");
        onData("\r");
      });
      expect(passedArrow).toBe(true);
      await waitFor(() => {
        const keys = sentCommands(fixture.commands, "kos.keystroke");
        expect(keys.map((k) => k.args.chars)).toEqual(["list.\r", "list.\r"]);
      });
    });

    it("drops a key sequence the line editor does not handle instead of typing it", async () => {
      const fixture = await mountLineMode();
      const onData = getOnData();
      act(() => {
        for (const ch of "ab") onData(ch);
        onData("\x1b[1;3D");
        onData("\x1b[1;3C");
        onData("\x1bOP");
        onData("\x1bx");
        onData("\r");
      });
      await waitFor(() => {
        const keys = sentCommands(fixture.commands, "kos.keystroke");
        expect(keys).toHaveLength(1);
        expect(keys[0].args.chars).toBe("ab\r");
      });
    });

    it("ignores a key release", async () => {
      await mountLineMode();
      const release = new KeyboardEvent("keyup", {
        key: "Backspace",
        ctrlKey: true,
      });
      expect(keyHandler()(release)).toBe(true);
    });
  });

  it("line-mode: the Send button commits the composed line exactly as Enter does", async () => {
    /*
     * The same affordance the message widget has, on the bar both share. It
     * presses Enter through xterm's own handler rather than reimplementing the
     * commit, so a press and the key cannot drift: what this asserts is that
     * the wire sees the identical `chars`, trailing CR included.
     */
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    const onData = getOnData();
    act(() => {
      for (const ch of "list.") onData(ch);
    });

    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      const keys = sentCommands(fixture.commands, "kos.keystroke");
      expect(keys).toHaveLength(1);
      expect(keys[0].args.chars).toBe("list.\r");
    });
    // The click took focus off the emulator; without this the next keystroke
    // would go to the button and be lost.
    expect(termSpies.focus).toHaveBeenCalled();
  });

  it("line-mode: clicking the input line hands focus to the emulator", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());
    termSpies.focus.mockClear();

    fireEvent.click(screen.getByRole("group", { name: "Line-mode input" }));

    expect(termSpies.focus).toHaveBeenCalledTimes(1);
  });

  it("opening the terminal puts focus in the emulator without a click", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    expect(termSpies.focus).toHaveBeenCalled();
  });

  it("a read-only terminal does not take focus on open", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ readOnly: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.open).toHaveBeenCalled());

    expect(termSpies.focus).not.toHaveBeenCalled();
  });

  it("line-mode: the Send button refuses with no comms path, the same as Enter", async () => {
    // `reduceLineModeChar`'s `canSend` guard is the one that keeps the typed
    // line in the box; the button must not be a way around it.
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());
    act(() => fixture.emit("comms.link", { connected: false }));

    const onData = getOnData();
    act(() => {
      for (const ch of "list.") onData(ch);
    });

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Send" })).toHaveAttribute(
        "aria-disabled",
        "true",
      ),
    );
    expect(sentCommands(fixture.commands, "kos.keystroke")).toHaveLength(0);
    // Still in the box, ready for when the path returns.
    expect(screen.getByLabelText("Line-mode input").textContent).toContain(
      "list.",
    );
  });

  it("line-mode: the composed line is sent as the command's label", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    const onData = getOnData();
    act(() => {
      for (const ch of "run.") onData(ch);
      onData("\r");
    });

    await waitFor(() => {
      const key = sentCommand(fixture.transport.sentCommands, "kos.keystroke");
      expect(key).toBeDefined();
      expect(key?.label).toBe("run.");
      expect(key?.topic).toBe("kos/7");
    });
  });

  describe("a line that got no reply in time", () => {
    /** Sends one line whose reply is held back, and waits for it to be called unconfirmed. */
    async function sendUnanswered() {
      const fixture = terminalFixture();
      render(
        <fixture.Provider>
          <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
        </fixture.Provider>,
      );
      act(() => fixture.emit("kos.processors", ONE_CPU));
      await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

      fixture.transport.holdCommands();
      act(() => {
        for (const ch of "run.") getOnData()(ch);
        getOnData()("\r");
      });
      const sent = sentCommand(fixture.transport.sentCommands, "kos.keystroke");
      act(() =>
        fixture.transport.emitRaw({
          type: "command-accepted",
          requestId: sent?.requestId ?? "",
          oneWaySeconds: 0,
        }),
      );
      await screen.findByText(/Command unconfirmed/, undefined, {
        timeout: 8000,
      });
      return fixture;
    }

    it("takes the warning away once the reply arrives", async () => {
      const fixture = await sendUnanswered();

      act(() => fixture.transport.answerHeldCommands());

      await waitFor(() =>
        expect(screen.queryByText(/Command unconfirmed/)).toBeNull(),
      );
    });

    it("lets the operator dismiss the warning from a named button", async () => {
      await sendUnanswered();

      await userEvent.click(
        screen.getByRole("button", { name: "Dismiss warning" }),
      );

      expect(screen.queryByText(/Command unconfirmed/)).toBeNull();
    });
  });

  describe("a reply that arrives late and says no", () => {
    const REFUSAL = {
      success: false,
      errorCode: "wrongState",
      detail: "the processor has no power",
    };

    /** Sends through `send`, holds the reply until the command is called unconfirmed, then refuses it. */
    async function refuseLate(
      command: "kos.keystroke" | "kos.run",
      send: () => void,
    ) {
      const fixture = terminalFixture();
      render(
        <fixture.Provider>
          <KosTerminalComponent
            id="kos-terminal"
            config={{
              lineMode: true,
              scriptPaths: ["0:/widget_scripts/deorbit.ks"],
            }}
          />
        </fixture.Provider>,
      );
      act(() => fixture.emit("kos.processors", ONE_CPU));
      await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

      fixture.transport.holdCommands();
      act(send);
      const sent = sentCommand(fixture.transport.sentCommands, command);
      const requestId = sent?.requestId ?? "";
      act(() =>
        fixture.transport.emitRaw({
          type: "command-accepted",
          requestId,
          oneWaySeconds: 0,
        }),
      );
      await screen.findByText(/unconfirmed|no reply/i, undefined, {
        timeout: 8000,
      });
      act(() =>
        fixture.transport.emitRaw({
          type: "command-response",
          requestId,
          result: REFUSAL,
          meta: makeMeta(),
        }),
      );
    }

    async function expectRefusalShown() {
      expect(
        await screen.findByText(/processor has no power/i),
      ).toBeInTheDocument();
      await userEvent.click(
        screen.getByRole("button", { name: "Dismiss warning" }),
      );
      expect(screen.queryByText(/processor has no power/i)).toBeNull();
    }

    it("says a typed line was refused", async () => {
      await refuseLate("kos.keystroke", () => {
        for (const ch of "run.") getOnData()(ch);
        getOnData()("\r");
      });

      await expectRefusalShown();
    });

    it("says a script run was refused", async () => {
      await refuseLate("kos.run", () => {
        getOnData()("/");
        for (const ch of "deorbit") getOnData()(ch);
        getOnData()("\r");
        getOnData()("\r");
      });

      await expectRefusalShown();
    });
  });

  it("char-mode: keystrokes carry no label and no topic", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: false }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("a"));

    await waitFor(() => {
      const key = sentCommand(fixture.transport.sentCommands, "kos.keystroke");
      expect(key).toBeDefined();
      expect(key?.label).toBe("");
      expect(key?.topic).toBe("");
    });
  });

  it("line-mode: does not double-render a typed line once the server's delayed echo arrives", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(true),
    );

    const onData = getOnData();
    act(() => {
      for (const ch of "list.") onData(ch);
      onData("\r");
    });

    // Under nonzero signal delay, kOS's OWN echo of the same line arrives
    // later over the downlink: well after the instant local echo above.
    act(() =>
      fixture.emit("kos.terminal.7", {
        coreId: 7,
        chunk: "list.\r\n",
        fullRepaint: false,
      }),
    );

    await waitFor(() => {
      const writes = termSpies.write.mock.calls.map((c) => c[0]);
      const committed = replayCommittedLines(writes);
      /*
       * The server's echo must be the ONLY copy that ends up committed to
       * the terminal buffer: the local composition echo is transient
       * (visible while typing) and gets retracted on Enter rather than
       * scrolled into history, so it must never itself count as a second
       * committed "list." line.
       */
      expect(committed.filter((line) => line === "list.")).toHaveLength(1);
    });
  });

  it("line-mode: a delayed echo for a committed line does not corrupt an in-progress next-line composition", async () => {
    // Gap C (adversarial review of Fix #3): Fix #3 only proved the
    // SAME-line double-render case. This reproduces the deeper bug: the
    // server's delayed, authoritative echo for a line ALREADY committed
    // (typed + Enter) can still land in the middle of the NEXT line's
    // in-progress, not-yet-committed composition: retract-on-Enter moves
    // the cursor back to column 0 for the retracted line, but never
    // accounts for whatever the operator has typed for the line AFTER
    // that by the time the delayed echo actually arrives.
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(true),
    );

    const onData = getOnData();
    // line1: typed and sent (Enter already pressed).
    act(() => {
      for (const ch of "list.") onData(ch);
      onData("\r");
    });

    // line2: composed locally but Enter NOT pressed yet.
    act(() => {
      for (const ch of "printnow") onData(ch);
    });

    // line1's delayed, authoritative echo now arrives over the downlink --
    // well after the local echo, and while line2 is still mid-composition.
    act(() =>
      fixture.emit("kos.terminal.7", {
        coreId: 7,
        chunk: "list.\r\n",
        fullRepaint: false,
      }),
    );

    await waitFor(() => {
      const writes = termSpies.write.mock.calls.map((c) => c[0]);
      const committed = replayCommittedLines(writes);
      expect(committed).toEqual(["list."]);
    });
  });

  it("toggling line mode does NOT tear down and wipe the running terminal", async () => {
    // Bug: the xterm setup effect lists `lineMode` in its dependency array, so
    // flipping the Line-mode config switch disposes and recreates the whole
    // Terminal: but the downlink subscription persists, so nothing reseeds the
    // fresh xterm and the widget goes blank (while the real in-game CPU keeps
    // its screen). The terminal instance must survive a line-mode toggle.
    const fixture = terminalFixture();
    const { rerender } = render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: false }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    // Exactly one Terminal has been constructed so far.
    expect(vi.mocked(Terminal)).toHaveBeenCalledTimes(1);

    // Operator flips Line-mode on in config → the widget re-renders with the
    // new prop.
    rerender(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );

    // The live xterm must NOT have been disposed/recreated, same instance,
    // no wipe.
    expect(termSpies.dispose).not.toHaveBeenCalled();
    expect(vi.mocked(Terminal)).toHaveBeenCalledTimes(1);
  });

  it("uses a fixed 80x24 terminal and imposes it on the CPU once (no dynamic fit)", async () => {
    /*
     * The widget must be a fixed-size grid (like the telnet solution): never
     * fit-to-pixels (which line-wraps kOS's output in a narrow panel) and
     * impose that one size on the shared CPU screen exactly once, rather than
     * streaming a resize on every container change.
     */
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    // The xterm instance is constructed at a fixed size, not left to a fit.
    const opts = vi.mocked(Terminal).mock.calls[0][0] as {
      cols?: number;
      rows?: number;
    };
    expect(opts.cols).toBe(80);
    expect(opts.rows).toBe(24);

    // Exactly one resize command, carrying that fixed size, the CPU is set
    // once, never streamed a per-fit resize.
    await waitFor(() => {
      const resizes = sentCommands(fixture.commands, "kos.terminal.resize");
      expect(resizes).toHaveLength(1);
      expect(resizes[0].args).toMatchObject({ cols: 80, rows: 24, coreId: 7 });
    });
  });

  it("resolves the configured cpuName tagname to its coreId", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ cpuName: "probe" }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", TWO_CPUS));

    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.9")).toBe(true),
    );
    expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(false);
  });

  it("offers a CPU picker when several CPUs and no cpuName; clicking attaches", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", TWO_CPUS));

    const pick = await screen.findByRole("button", { name: "probe" });
    act(() => pick.click());

    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.9")).toBe(true),
    );
  });

  it("labels an untagged CPU by its part name, not a bare CPU <id>", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() =>
      fixture.emit("kos.processors", [
        { coreId: 3, hasBooted: true, processorMode: "READY", noRoomAtLaunch: [], missingAtLaunch: [], failedAtLaunch: [] },
        { coreId: 12, tag: "lander", hasBooted: true, processorMode: "READY", noRoomAtLaunch: [], missingAtLaunch: [], failedAtLaunch: [] },
        {
          coreId: 4,
          partName: "Probe Core",
          hasBooted: true,
          processorMode: "READY", noRoomAtLaunch: [], missingAtLaunch: [], failedAtLaunch: [],
        },
      ] satisfies KosProcessorInfo[]),
    );

    // tag wins when present; part name when there's no tag; bare id as last resort.
    await screen.findByRole("button", { name: "lander" });
    expect(
      screen.getByRole("button", { name: "Probe Core" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "CPU 3" })).toBeInTheDocument();
  });

  it("disambiguates identical untagged parts as 'Probe Core (1)/(2)'", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() =>
      fixture.emit("kos.processors", [
        {
          coreId: 8,
          partName: "Probe Core",
          hasBooted: true,
          processorMode: "READY", noRoomAtLaunch: [], missingAtLaunch: [], failedAtLaunch: [],
        },
        {
          coreId: 9,
          partName: "Probe Core",
          hasBooted: true,
          processorMode: "READY", noRoomAtLaunch: [], missingAtLaunch: [], failedAtLaunch: [],
        },
      ] satisfies KosProcessorInfo[]),
    );

    expect(
      await screen.findByRole("button", { name: "Probe Core (1)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Probe Core (2)" }),
    ).toBeInTheDocument();
  });

  it("the picker has no visible heading, is a labelled group, and each CPU button carries an icon", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", TWO_CPUS));

    // The drab "Pick a CPU:" heading is gone; the group is still named for a11y.
    await screen.findByRole("group", { name: "Pick a kOS CPU" });
    expect(screen.queryByText("Pick a CPU:")).toBeNull();

    // Each CPU button pairs its label with a (decorative) computer icon.
    const lander = screen.getByRole("button", { name: "lander" });
    expect(lander.querySelector("svg")).not.toBeNull();
    expect(screen.getByRole("button", { name: "probe" })).toBeInTheDocument();
  });

  it("offers a Back control with several CPUs that returns to the picker", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", TWO_CPUS));

    const pick = await screen.findByRole("button", { name: "probe" });
    act(() => pick.click());
    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.9")).toBe(true),
    );

    const back = await screen.findByRole("button", { name: "Back" });
    act(() => back.click());

    // Back to the picker: both CPUs are offered again.
    expect(
      await screen.findByRole("button", { name: "lander" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "probe" })).toBeInTheDocument();
  });

  describe("the way back to the terminal menu", () => {
    async function attached(
      cpus: KosProcessorInfo[],
      coreId: number,
      config: { cpuName?: string } = {},
    ) {
      const fixture = terminalFixture();
      const view = render(
        <fixture.Provider>
          <KosTerminalComponent id="kos-terminal" config={config} />
        </fixture.Provider>,
      );
      act(() => fixture.emit("kos.processors", cpus));
      await waitFor(() =>
        expect(
          fixture.transport.isSubscribed(`kos.terminal.${coreId}`),
        ).toBe(true),
      );
      return { ...fixture, ...view };
    }

    const back = () => screen.getByRole("button", { name: /^back/i });

    it("reads Back on a one-CPU craft, which still opens its terminal first", async () => {
      await attached(ONE_CPU, 7);

      expect(back()).toHaveAccessibleName("Back");
      expect(screen.queryByRole("button", { name: "lander" })).toBeNull();
      expect(screen.queryByText("Scripts")).toBeNull();
    });

    it("is offered with a cpuName pinning the first choice", async () => {
      await attached(TWO_CPUS, 9, { cpuName: "probe" });

      act(() => back().click());

      expect(back).toThrow();
      expect(
        screen.getByRole("button", { name: "lander" }),
      ).toBeInTheDocument();
    });

    it("keeps the terminal attached and reopens it with one press, taking the keyboard back", async () => {
      const fixture = await attached(ONE_CPU, 7);
      await waitFor(() =>
        expect(sentCommands(fixture.commands, "kos.terminal.resize")).toHaveLength(
          1,
        ),
      );
      const resizes = () => sentCommands(fixture.commands, "kos.terminal.resize");

      act(() => back().click());

      const cpu = screen.getByRole("button", { name: "lander" });
      expect(cpu).toHaveFocus();
      expect(termSpies.dispose).not.toHaveBeenCalled();
      expect(resizes()).toHaveLength(1);
      expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(true);
      act(() =>
        fixture.emit("kos.terminal.7", {
          coreId: 7,
          chunk: "still here",
          fullRepaint: false,
        }),
      );
      await waitFor(() =>
        expect(termSpies.write).toHaveBeenCalledWith("still here"),
      );

      termSpies.focus.mockClear();
      act(() => screen.getByRole("button", { name: "lander" }).click());

      expect(back()).toBeVisible();
      expect(termSpies.focus).toHaveBeenCalled();
      expect(Terminal).toHaveBeenCalledTimes(1);
    });

    const errorOn = (coreId: number, at = 5) => ({
      coreId,
      activity: "idle",
      recent: [
        {
          script: "0:/node.ks",
          how: "error",
          at,
          errorFile: "0:/node.ks",
          line: 5,
          message: "Tried to push Infinity into the stack.",
        },
      ],
    });

    it("marks itself, in name and with a dot, for an unseen script error on another CPU", async () => {
      const fixture = await attached(TWO_CPUS, 7, { cpuName: "lander" });
      expect(back()).toHaveAccessibleName("Back");

      act(() => fixture.emit("kos.scripts", [errorOn(9)]));

      await waitFor(() =>
        expect(back()).toHaveAccessibleName(
          "Back, script error on probe",
        ),
      );
      expect(back().querySelector('[aria-hidden="true"]:empty')).not.toBeNull();
      // One string, so a browser puts no space between the words and the comma.
      expect(back()).toHaveAttribute("aria-label", "Back, script error on probe");
      await expectNoA11yViolations(fixture.container);

      act(() => back().click());
      act(() => screen.getByRole("button", { name: "lander" }).click());

      expect(back()).toHaveAccessibleName("Back");
      expect(back().querySelector('[aria-hidden="true"]:empty')).toBeNull();

      act(() => fixture.emit("kos.scripts", [errorOn(9, 8)]));
      await waitFor(() =>
        expect(back()).toHaveAccessibleName(
          "Back, script error on probe",
        ),
      );
    });

    it("carries no mark for an error on the CPU whose terminal is open", async () => {
      const fixture = await attached(TWO_CPUS, 7, { cpuName: "lander" });

      act(() => fixture.emit("kos.scripts", [errorOn(7)]));
      await act(async () => {});

      expect(back()).toHaveAccessibleName("Back");
    });
  });

  describe("the Scripts list under the terminal menu", () => {
    async function menu() {
      const fixture = terminalFixture({ pinnedUt: 1000 });
      const view = render(
        <fixture.Provider>
          <KosTerminalComponent id="kos-terminal" config={{}} />
        </fixture.Provider>,
      );
      act(() => fixture.emit("kos.processors", TWO_CPUS, { validAt: 1000 }));
      await screen.findByRole("button", { name: "probe" });
      return { ...fixture, ...view };
    }

    const rows = [
      {
        coreId: 7,
        activity: "idle",
        recent: [
          { script: "1:/boot/launch.ks", how: "ended", at: 100 },
        ],
      },
      {
        coreId: 9,
        activity: "waiting",
        script: "0:/ascent.ks",
        inScript: "0:/lib/stage.ks",
        waitingFor: { kind: "actionGroups", actionGroups: [1, 2] },
        recent: [
          {
            script: "0:/node.ks",
            how: "error",
            at: 200,
            errorFile: "0:/node.ks",
            line: 5,
            message: "Tried to push Infinity into the stack.",
          },
        ],
      },
    ];

    it("says it is waiting for kOS until the rows arrive, then that there are none", async () => {
      const fixture = await menu();
      expect(screen.getByText("Waiting for kOS")).toBeInTheDocument();

      act(() =>
        fixture.emit(
          "kos.scripts",
          [{ coreId: 7, activity: "idle", recent: [] }],
          { validAt: 1000 },
        ),
      );

      expect(await screen.findByText("No scripts yet")).toBeInTheDocument();
    });

    it("keeps an ended script's card when a newer end arrives above it", async () => {
      const fixture = await menu();
      const older = { script: "0:/old.ks", how: "ended", at: 100 };
      const newer = { script: "0:/new.ks", how: "ended", at: 200 };
      const emit = (recent: object[]) =>
        act(() =>
          fixture.emit("kos.scripts", [{ coreId: 7, activity: "idle", recent }], {
            validAt: 1000,
          }),
        );
      emit([older]);
      const card = await screen.findByText("old.ks");

      emit([newer, older]);
      await screen.findByText("new.ks");

      expect(screen.getByText("old.ks")).toBe(card);
    });

    it("lists what runs first, then what ended, newest first, each with its CPU, file and facts", async () => {
      const fixture = await menu();

      act(() => fixture.emit("kos.scripts", rows, { validAt: 1000 }));

      await screen.findByText("Waiting");
      const text = visibleText(fixture.container);
      const order = ["ascent.ks", "node.ks", "boot/launch.ks"].map((f) =>
        text.indexOf(f),
      );
      expect(order.every((i) => i >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      for (const words of [
        "lib/stage.ks",
        "Waiting for",
        "action groups 1, 2",
        "Error",
        "Line",
        "Tried to push Infinity into the stack.",
        "Ended",
      ]) {
        expect(text).toContain(words);
      }
      await expectNoA11yViolations(fixture.container);
    });

    it.each([
      [{ kind: "actionGroups", actionGroups: [1] }, "action group 1"],
      [{ kind: "maneuverNode" }, "maneuver node"],
      [{ kind: "target" }, "target"],
      [{ kind: "time" }, "time"],
      [{ kind: "condition" }, "a condition"],
    ])("words a wait of %o", async (waitingFor, words) => {
      const fixture = await menu();

      act(() =>
        fixture.emit(
          "kos.scripts",
          [{ coreId: 7, activity: "waiting", script: "0:/a.ks", waitingFor, recent: [] }],
          { validAt: 1000 },
        ),
      );

      expect(await screen.findByText(words)).toBeInTheDocument();
    });

    it("shows a CPU in an unknown state as Not known, never as running or ended", async () => {
      const fixture = await menu();

      act(() =>
        fixture.emit("kos.scripts", [{ coreId: 7, recent: [] }], {
          validAt: 1000,
        }),
      );

      expect(await screen.findByText("Not known")).toBeInTheDocument();
      expect(screen.queryByText("Running")).toBeNull();
      expect(screen.queryByText("Ended")).toBeNull();
    });

    it("says a script ended with its CPU off, and a file kOS never named", async () => {
      const fixture = await menu();

      act(() =>
        fixture.emit(
          "kos.scripts",
          [{ coreId: 7, activity: "idle", recent: [{ how: "poweredOff", at: 10 }] }],
          { validAt: 1000 },
        ),
      );

      await screen.findByText("Ended");
      const text = visibleText(fixture.container);
      expect(text).toContain("Power");
      expect(text).toContain("Off");
      expect(text).toContain("Not known");
    });

    it("holds its rows once contact is lost", async () => {
      const fixture = await menu();
      act(() => fixture.emit("kos.scripts", rows, { validAt: 1000 }));
      await screen.findByText("Waiting");

      act(() => {
        fixture.store.setTransportConnected(false);
        fixture.store.beginFrame();
      });

      await waitFor(() =>
        expect(
          screen.getByText("Waiting").querySelector("[data-held-mark]"),
        ).not.toBeNull(),
      );
      expect(screen.getByText("Waiting")).toBeInTheDocument();
      expect(visibleText(fixture.container)).toContain("ascent.ks");
    });
  });

  it("sends nothing to the CPU when it unmounts", async () => {
    const fixture = terminalFixture();
    const { unmount } = render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() =>
      expect(sentCommands(fixture.commands, "kos.terminal.resize")).toHaveLength(
        1,
      ),
    );
    await act(async () => {});

    unmount();
    window.dispatchEvent(new Event("pagehide"));
    await act(async () => {});

    expect(fixture.commands.map((c) => c.command)).toEqual([
      "kos.terminal.resize",
    ]);
  });

  it("lets two screens attach to the same CPU's terminal and both type into it", async () => {
    const first = terminalFixture();
    const second = terminalFixture();
    render(
      <>
        <first.Provider>
          <KosTerminalComponent id="kos-terminal-a" config={{}} />
        </first.Provider>
        <second.Provider>
          <KosTerminalComponent id="kos-terminal-b" config={{}} />
        </second.Provider>
      </>,
    );
    act(() => first.emit("kos.processors", ONE_CPU));
    act(() => second.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalledTimes(2));

    act(() => termSpies.onData.mock.calls[0][0]("PRINT 1.\r"));
    act(() => termSpies.onData.mock.calls[1][0]("PRINT 2.\r"));

    await waitFor(() => {
      expect(sentCommand(first.commands, "kos.keystroke")?.args).toEqual({
        coreId: 7,
        chars: "PRINT 1.\r",
      });
      expect(sentCommand(second.commands, "kos.keystroke")?.args).toEqual({
        coreId: 7,
        chars: "PRINT 2.\r",
      });
    });
    expect(sentCommands(first.commands, "kos.terminal.resize")).toHaveLength(1);
    expect(sentCommands(second.commands, "kos.terminal.resize")).toHaveLength(
      1,
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("has no accessible violations in the waiting state", async () => {
    const fixture = terminalFixture();
    const { container } = render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    await expectNoA11yViolations(container);
  });
});

describe("KosTerminal: in-transit uplink queue strip (prediction-only, never execution-shaped)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRegistry();
  });
  afterEach(() => {
    clearRegistry();
  });

  async function mountLineMode() {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(true),
    );
    return fixture;
  }

  it("renders a predicted up-arrow row in transit, then flips to a down-arrow row once real UT passes dispatchedAt + oneWaySeconds", async () => {
    const fixture = await mountLineMode();

    /*
     * Stamp both the delay fact and the queue entry at real UT 100, the
     * fixture's wall clock hasn't advanced, so this establishes "now" as
     * UT 100 for the strip's real-time clock (`useUtNow`).
     */
    act(() =>
      fixture.emit(
        "comms.delay",
        { oneWaySeconds: 3.8, source: "SignalDelay" },
        { validAt: 100, deliveredAt: 100 },
      ),
    );
    act(() =>
      fixture.emit(
        "system.uplink.pending",
        {
          pending: [
            {
              id: "c1",
              clientRequestId: "req-c1",
              command: "kos.keystroke",
              label: "run.",
              topic: "kos/7",
              vantage: "vessel",
              dispatchedAt: 100,
              oneWaySeconds: 3.8,
              attempts: 1,
              members: ["c1"],
            },
          ],
          settled: [],
        } satisfies WireOf<CommandQueue>,
        { validAt: 100, deliveredAt: 100 },
      ),
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Uplink queue")).toHaveTextContent("run."),
    );
    expect(screen.getByLabelText("Uplink queue")).toHaveTextContent("↑");
    expect(screen.getByLabelText("Uplink queue")).not.toHaveTextContent("↓");
    // The row drops the old "reaching craft"/"reply inbound" prose entirely
    // in favor of a bare humanised countdown.
    expect(screen.getByLabelText("Uplink queue")).not.toHaveTextContent(
      "reaching craft",
    );
    // The char-mode-only badge must NOT also be showing, the two are
    // mutually exclusive above the 1s threshold.
    expect(screen.queryByLabelText("Signal delay")).toBeNull();

    // Advance REAL time (the fixture's wall clock, NOT a view-clock scrub)
    // past dispatchedAt (100) + oneWaySeconds (3.8) = 103.8, the predicted
    // arrival at the craft. Nothing about the engine's actual delivery is
    // consulted; this is purely the client's own real-time clock crossing
    // the predicted threshold.
    act(() => fixture.wall.advanceBy(4));

    await waitFor(() =>
      expect(screen.getByLabelText("Uplink queue")).toHaveTextContent("↓"),
    );
    expect(screen.getByLabelText("Uplink queue")).not.toHaveTextContent("↑");
    expect(screen.getByLabelText("Uplink queue")).not.toHaveTextContent(
      "reply inbound",
    );
  });

  it("the arrow latches ↓ once past the craft, a later sample's earlier deliveredAt re-anchoring useUtNow backward must not judder it back to ↑ (kos-terminal-arrow-judder fix)", async () => {
    const fixture = await mountLineMode();

    act(() =>
      fixture.emit(
        "comms.delay",
        { oneWaySeconds: 3.8, source: "SignalDelay" },
        { validAt: 100, deliveredAt: 100 },
      ),
    );
    act(() =>
      fixture.emit(
        "system.uplink.pending",
        {
          pending: [
            {
              id: "c1",
              clientRequestId: "req-c1",
              command: "kos.keystroke",
              label: "run.",
              topic: "kos/7",
              vantage: "vessel",
              dispatchedAt: 100,
              oneWaySeconds: 3.8,
              attempts: 1,
              members: ["c1"],
            },
          ],
          settled: [],
        } satisfies WireOf<CommandQueue>,
        { validAt: 100, deliveredAt: 100 },
      ),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Uplink queue")).toHaveTextContent("↑"),
    );

    /*
     * Real time crosses dispatchedAt(100) + oneWaySeconds(3.8) = 103.8, the
     * arrow flips to ↓ (reply leg), same crossing the up→down test above
     * exercises.
     */
    act(() => fixture.wall.advanceBy(4));
    await waitFor(() =>
      expect(screen.getByLabelText("Uplink queue")).toHaveTextContent("↓"),
    );

    // A LATER-arriving sample on an UNRELATED channel (ordinary
    // network jitter: nothing to do with this terminal's own CPU) reports
    // an EARLIER `deliveredAt` than the fit already anchored to.
    // `ViewClock.observeSample` re-anchors `utNowEstimate()` to THAT
    // sample's `deliveredAt` regardless of which topic it arrived on (see
    // `ViewClock.observeSample`'s own doc comment): wall time hasn't moved
    // since the advance above, so this snaps `useUtNow()` back below 103.8
    // for exactly this frame. Pre-fix, the raw `stripUtNow < reachUt`
    // compare flipped the arrow straight back to ↑, the operator-reported
    // judder.
    act(() =>
      fixture.emit(
        "comms.delay",
        { oneWaySeconds: 3.8, source: "SignalDelay" },
        { validAt: 101, deliveredAt: 101 },
      ),
    );

    // `useUtNow` only updates via `ViewClock.onFrame`'s own real-wall-clock
    // tick (unrelated to `fixture.wall`, the fake UT clock), the reanchor
    // above is invisible until at least one of those ticks lands. A bare
    // `waitFor(() => toHaveTextContent("↓"))` here would pass trivially on
    // its very first (immediate) check, off the STALE pre-reanchor render,
    // never actually observing what the reanchored estimate does. Settle
    // past several real ticks first, then assert the settled state
    // directly.
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

    /*
     * The arrow must stay latched at ↓, this item already reached the
     * craft once in real time and can never legitimately un-reach it, no
     * matter what the clock estimate does next.
     */
    expect(screen.getByLabelText("Uplink queue")).toHaveTextContent("↓");
    expect(screen.getByLabelText("Uplink queue")).not.toHaveTextContent("↑");
  });

  it("shows the badge, not the strip, when oneWaySeconds <= 1 in line mode", async () => {
    const fixture = await mountLineMode();

    act(() =>
      fixture.emit("comms.delay", { oneWaySeconds: 1, source: "SignalDelay" }),
    );
    act(() =>
      fixture.emit("system.uplink.pending", {
        pending: [
          {
            id: "c1",
            clientRequestId: "req-c1",
            command: "kos.keystroke",
            label: "run.",
            topic: "kos/7",
            vantage: "vessel",
            dispatchedAt: 100,
            oneWaySeconds: 1,
            attempts: 1,
            members: ["c1"],
          },
        ],
        settled: [],
      } satisfies WireOf<CommandQueue>),
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Signal delay")).toBeInTheDocument(),
    );
    expect(screen.queryByLabelText("Uplink queue")).toBeNull();
  });

  it("shows a humanised countdown (formatCountdown), never raw seconds or the old prose", async () => {
    const fixture = await mountLineMode();

    act(() =>
      fixture.emit(
        "comms.delay",
        { oneWaySeconds: 80, source: "SignalDelay" },
        { validAt: 100, deliveredAt: 100 },
      ),
    );
    act(() =>
      fixture.emit(
        "system.uplink.pending",
        {
          pending: [
            {
              id: "c1",
              clientRequestId: "req-c1",
              command: "kos.keystroke",
              label: "run.",
              topic: "kos/7",
              vantage: "vessel",
              /*
               * dispatchedAt (100) + oneWaySeconds (80) - real "now" (100,
               * stamped by this same emit's validAt) = 80s remaining until
               * predicted arrival at the craft.
               */
              dispatchedAt: 100,
              oneWaySeconds: 80,
              attempts: 1,
              members: ["c1"],
            },
          ],
          settled: [],
        } satisfies WireOf<CommandQueue>,
        { validAt: 100, deliveredAt: 100 },
      ),
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Uplink queue")).toHaveTextContent(
        "1min 20s",
      ),
    );
    const strip = screen.getByLabelText("Uplink queue");
    expect(strip).not.toHaveTextContent("80s");
    expect(strip).not.toHaveTextContent("reaching craft");
    expect(strip).not.toHaveTextContent("reply inbound");
  });

  it("filters the strip to this terminal's own CPU (topic), never a sibling CPU's uplinks", async () => {
    const fixture = await mountLineMode();

    act(() =>
      fixture.emit("comms.delay", {
        oneWaySeconds: 3.8,
        source: "SignalDelay",
      }),
    );
    act(() =>
      fixture.emit("system.uplink.pending", {
        pending: [
          {
            id: "c1",
            clientRequestId: "req-c1",
            command: "kos.keystroke",
            label: "run.",
            topic: "kos/7",
            vantage: "vessel",
            dispatchedAt: 100,
            oneWaySeconds: 3.8,
            attempts: 1,
            members: ["c1"],
          },
          {
            id: "c2",
            clientRequestId: "req-c2",
            command: "kos.keystroke",
            label: "print other.",
            topic: "kos/9",
            vantage: "vessel",
            dispatchedAt: 100,
            oneWaySeconds: 3.8,
            attempts: 1,
            members: ["c2"],
          },
        ],
        settled: [],
      } satisfies WireOf<CommandQueue>),
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Uplink queue")).toHaveTextContent("run."),
    );
    expect(screen.getByLabelText("Uplink queue")).not.toHaveTextContent(
      "print other.",
    );
  });

  it("(Issue A regression) renders and clears the strip in REAL time; never one delay-period late behind the delayed view clock", async () => {
    // A non-zero view delay: `useViewUt`'s confirmed edge lags real UT by
    // 20s. If the strip (queue read or countdown) were still riding that
    // delayed clock, a command dispatched (and pruned) in real time would
    // not appear (or clear) until the view clock's confirmed edge caught
    // up 20s of WALL time later. Deliberately no `pinnedUt` (per
    // `setupStreamFixture`'s own doc: a non-zero `delaySeconds` requires a
    // live, unscrubbed clock).
    const fixture = setupStreamFixture({
      delaySeconds: 20,
    });
    fixture.transport.setCommandHandler(() => ({ success: true }));
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    // `kos.processors` is genuine delayed CRAFT telemetry (read via
    // `useStream`, correctly certainty-gated): it only becomes visible once
    // the confirmed edge reaches its own `validAt` (0), which needs at least
    // `delaySeconds` (20s) of real time to elapse. Advance the fixture's
    // wall clock past that and force a frame refresh deterministically, rather
    // than waiting on the provider's own animation-frame tick, before the CPU
    // picker resolves and this terminal mounts/subscribes.
    act(() => {
      fixture.wall.advanceBy(25);
      fixture.store.beginFrame();
    });
    await waitFor(() =>
      expect(fixture.transport.isSubscribed("kos.terminal.7")).toBe(true),
    );

    // Real UT is 25 right now (wall hasn't moved since the advance above),
    // stamp the delay fact and the queue entry at that same real "now" via
    // explicit `validAt`/`deliveredAt` overrides (the default `emit()`
    // stamps 0, which would wrongly rewind the clock's UT<->wall anchor).
    // The delayed view's confirmed edge sits at 25 - 20s = 5. A command
    // dispatched at real UT 25 must show up NOW, off the real-time read,
    // not once the confirmed edge reaches 25 (20s of wall time later).
    act(() =>
      fixture.emit(
        "comms.delay",
        { oneWaySeconds: 5, source: "SignalDelay" },
        { validAt: 25, deliveredAt: 25 },
      ),
    );
    act(() =>
      fixture.emit(
        "system.uplink.pending",
        {
          pending: [
            {
              id: "c1",
              clientRequestId: "req-c1",
              command: "kos.keystroke",
              label: "run.",
              topic: "kos/7",
              vantage: "vessel",
              dispatchedAt: 25,
              oneWaySeconds: 5,
              attempts: 1,
              members: ["c1"],
            },
          ],
          settled: [],
        } satisfies WireOf<CommandQueue>,
        { validAt: 25, deliveredAt: 25 },
      ),
    );

    /*
     * No wall-time advance is needed here, proving this doesn't depend on
     * 20s of (fake) wall time elapsing the way the pre-fix delayed-clock
     * read would have.
     */
    await waitFor(() =>
      expect(screen.getByLabelText("Uplink queue")).toHaveTextContent("run."),
    );
    expect(screen.getByLabelText("Uplink queue")).toHaveTextContent("↑");

    /*
     * Sanity check on the bug this guards against: the delayed view clock
     * genuinely IS still stuck at 5 right now (confirming the fixture models
     * the lag the bug depended on, not that delaySeconds is a no-op), well
     * short of the queue entry's own `validAt` (25), so the OLD
     * `useStream("system.uplink.pending")` read would have returned
     * `undefined` (nothing confirmed yet) at this exact point, showing no
     * strip at all.
     */
    expect(fixture.store.clock.confirmedEdgeUt()).toBeCloseTo(5, 5);

    // The engine prunes the entry once it predicts the round trip complete,
    // modelled here as a later real-time snapshot with an empty queue.
    // The strip must clear immediately off that real-time read too, not
    // wait for the delayed view to catch up.
    act(() =>
      fixture.emit(
        "system.uplink.pending",
        { pending: [], settled: [] } satisfies WireOf<CommandQueue>,
        { validAt: 26, deliveredAt: 26 },
      ),
    );

    await waitFor(() =>
      expect(screen.queryByLabelText("Uplink queue")).toBeNull(),
    );
  });
});

describe("KosTerminal: blocks a send with no comms path", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRegistry();
  });
  afterEach(() => {
    clearRegistry();
  });

  function connectivityFixture() {
    const fixture = setupStreamFixture({
      pinnedUt: 10,
    });
    const commands: Array<{ command: string; args: unknown }> = [];
    fixture.transport.setCommandHandler((command, args) => {
      commands.push({ command, args });
      return { success: true };
    });
    return { ...fixture, commands };
  }

  it("line-mode: does not dispatch and shows a No path warning when comms.link reports connected: false", async () => {
    const fixture = connectivityFixture();
    const { container } = render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => fixture.emit("comms.link", { connected: false }));
    await waitFor(() =>
      expect(
        screen.getByText(/No path: commands are not being sent/),
      ).toBeInTheDocument(),
    );
    /*
     * Bug 2: a second, compact badge right next to the composition bar the
     * operator is actually looking at while typing, distinct from the
     * corner-of-the-terminal warning above.
     */
    expect(screen.getByText("NO PATH")).toBeInTheDocument();
    await expectNoA11yViolations(container);

    const onData = getOnData();
    act(() => {
      for (const ch of "run.") onData(ch);
      onData("\r");
    });

    /*
     * Give any (incorrect) dispatch a chance to land before asserting none
     * did. `sentCommands` also carries the `kos.terminal.resize`
     * request sent on mount, so filter to the command
     * under test rather than asserting on the raw envelope count.
     */
    await Promise.resolve();
    expect(sentCommands(fixture.commands, "kos.keystroke")).toHaveLength(0);
    expect(
      sentCommands(fixture.transport.sentCommands, "kos.keystroke"),
    ).toHaveLength(0);
  });

  it("line-mode: dispatches normally and shows no warning when comms.link reports connected: true", async () => {
    const fixture = connectivityFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => fixture.emit("comms.link", { connected: true }));

    const onData = getOnData();
    act(() => {
      for (const ch of "run.") onData(ch);
      onData("\r");
    });

    await waitFor(() => {
      const keys = sentCommands(fixture.commands, "kos.keystroke");
      expect(keys).toHaveLength(1);
      expect(keys[0].args.chars).toBe("run.\r");
    });
    expect(
      screen.queryByText(/No path: commands are not being sent/),
    ).toBeNull();
  });

  it("line-mode: dispatches normally when comms.link has not reported yet (undefined treated as connected)", async () => {
    const fixture = connectivityFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    expect(
      screen.queryByText(/No path: commands are not being sent/),
    ).toBeNull();

    const onData = getOnData();
    act(() => {
      for (const ch of "run.") onData(ch);
      onData("\r");
    });

    await waitFor(() => {
      const keys = sentCommands(fixture.commands, "kos.keystroke");
      expect(keys).toHaveLength(1);
    });
  });

  it("char-mode: also blocks keystrokes and shows the warning with no comms path", async () => {
    const fixture = connectivityFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: false }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => fixture.emit("comms.link", { connected: false }));
    await waitFor(() =>
      expect(
        screen.getByText(/No path: commands are not being sent/),
      ).toBeInTheDocument(),
    );

    act(() => getOnData()("a"));
    await Promise.resolve();

    expect(sentCommands(fixture.commands, "kos.keystroke")).toHaveLength(0);
  });
});

describe("kOS terminal: `/` script-run composer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRegistry();
  });
  afterEach(() => {
    clearRegistry();
  });

  // Two drives, so the group-by-volume behaviour (`scriptPathOption`) gets
  // real coverage rather than degenerating to a single "Other" bucket.
  const SCRIPTS = [
    "0:/widget_scripts/gravityturn.ks",
    "0:/widget_scripts/deorbit.ks",
    "1:/backup.ks",
  ];

  it("typing / at the start of an empty line opens the picker, listing the configured script paths grouped by volume", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("/"));

    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(
      screen.getByText("0:/widget_scripts/gravityturn.ks"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("0:/widget_scripts/deorbit.ks"),
    ).toBeInTheDocument();
    expect(screen.getByText("1:/backup.ks")).toBeInTheDocument();
    expect(screen.getByText("0:")).toBeInTheDocument();
    expect(screen.getByText("1:")).toBeInTheDocument();
  });

  it("says it is still reading the drives while the live listing is in flight, not that there are no scripts", async () => {
    // No configured scriptPaths, so the live listing dispatches and this
    // fixture never answers it. The picker is looking, and used to claim
    // "No scripts found" for the whole 30-second dispatch window.
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("/"));

    expect(screen.getByText(/Reading the CPU's drives/i)).toBeInTheDocument();
    expect(screen.queryByText("No scripts found")).toBeNull();
  });

  it("typing / mid-line (non-empty composition) types a literal slash instead of opening the picker", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    const onData = getOnData();
    act(() => {
      for (const ch of "cd 0") onData(ch);
      onData("/");
    });

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(
      screen.getByRole("group", { name: "Line-mode input" }),
    ).toHaveTextContent("cd 0/");
  });

  it("ArrowDown highlights an option; Enter confirms it into args mode, and a further Enter sends the run, typing nothing", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    const onData = getOnData();
    act(() => onData("/"));
    act(() => onData("\x1b[B")); // ArrowDown: highlights the first flattened option
    act(() => onData("\r")); // confirm -> args mode

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByRole("group", { name: "Run script" })).toHaveTextContent(
      "0:/widget_scripts/gravityturn.ks",
    );

    act(() => {
      for (const ch of "5 10") onData(ch);
      onData("\r");
    });

    await waitFor(() => {
      const runs = sentCommands(fixture.commands, "kos.run");
      expect(runs).toHaveLength(1);
      expect(runs[0].args).toMatchObject({
        coreId: 7,
        path: "0:/widget_scripts/gravityturn.ks",
        args: [5, 10],
        copyToLocal: false,
      });
    });
    expect(sentCommands(fixture.commands, "kos.keystroke")).toHaveLength(0);
    // Named on the queue by what ran, on the terminal's own topic.
    const run = sentCommand(fixture.transport.sentCommands, "kos.run");
    expect(run?.label).toBe("run 0:/widget_scripts/gravityturn.ks 5 10");
    expect(run?.topic).toBe("kos/7");
  });

  it("typing a query filters the list; Enter with no arrow-navigation picks the first filtered result, with no args", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    const onData = getOnData();
    act(() => onData("/"));
    act(() => {
      for (const ch of "deorbit") onData(ch);
    });

    expect(
      screen.queryByText("0:/widget_scripts/gravityturn.ks"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("0:/widget_scripts/deorbit.ks"),
    ).toBeInTheDocument();

    act(() => onData("\r")); // confirm the sole filtered match
    act(() => onData("\r")); // no args: send immediately

    await waitFor(() => {
      const runs = sentCommands(fixture.commands, "kos.run");
      expect(runs).toHaveLength(1);
      expect(runs[0].args).toMatchObject({
        path: "0:/widget_scripts/deorbit.ks",
        args: [],
      });
    });
  });

  it("Escape cancels the composer back to an empty line-mode input", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    const onData = getOnData();
    act(() => onData("/"));
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    act(() => onData("\x1b"));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(
      screen.getByRole("group", { name: "Line-mode input" }),
    ).toBeInTheDocument();
  });

  it("backspace on an empty query cancels the picker", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    const onData = getOnData();
    act(() => onData("/"));
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    act(() => onData("\x7f"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("clicking a listed script confirms it into args mode the same as Enter", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("/"));
    act(() => fireEvent.pointerDown(screen.getByText("1:/backup.ks")));

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByRole("group", { name: "Run script" })).toHaveTextContent(
      "1:/backup.ks",
    );
  });

  it("no comms path blocks the run but keeps the composer intact for when the path returns", async () => {
    const fixture = setupStreamFixture({
      pinnedUt: 10,
    });
    const commands: Array<{ command: string; args: unknown }> = [];
    fixture.transport.setCommandHandler((command, args) => {
      commands.push({ command, args });
      return { success: true };
    });
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());
    act(() => fixture.emit("comms.link", { connected: false }));

    const onData = getOnData();
    act(() => onData("/"));
    act(() => onData("\r")); // confirm the first (sole) match -> args mode
    act(() => onData("\r")); // blocked send

    await Promise.resolve();
    expect(commands.filter((c) => c.command === "kos.run")).toHaveLength(0);
    // The composer is still alive (not silently dropped), so the operator
    // can send once the path returns instead of retyping.
    expect(screen.getByRole("group", { name: "Run script" })).toHaveTextContent(
      "0:/widget_scripts/gravityturn.ks",
    );
  });

  it("a run the game refuses says why, in the terminal's notice", async () => {
    const fixture = terminalFixture();
    fixture.transport.setCommandHandler((command) =>
      command === "kos.run"
        ? { success: false, errorCode: "notFound", reason: "kos.scriptNotFound" }
        : { success: true },
    );
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    const onData = getOnData();
    act(() => onData("/"));
    act(() => onData("\r"));
    act(() => onData("\r"));

    expect(
      await screen.findByText(/no script at that path/i),
    ).toBeInTheDocument();
  });

  it("has no accessible violations with the picker open", async () => {
    const fixture = terminalFixture();
    const { container } = render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("/"));

    await expectNoA11yViolations(container);
  });
});

describe("kOS terminal: live drive listing + copy-local", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRegistry();
  });
  afterEach(() => {
    clearRegistry();
  });

  const SCRIPTS = ["0:/widget_scripts/gravityturn.ks", "1:/backup.ks"];

  /** Carries "kos.run.7" too, so a test can answer the live listing's own kos.run dispatch. */
  function scriptListingFixture() {
    const fixture = setupStreamFixture({
      pinnedUt: 10,
    });
    const commands: Array<{ command: string; args: unknown }> = [];
    fixture.transport.setCommandHandler((command, args) => {
      commands.push({ command, args });
      return { success: true };
    });
    return { ...fixture, commands };
  }

  function kosRunRequestId(
    commands: readonly { command: string; args: unknown }[],
    index: number,
  ): string {
    return sentCommands(commands, "kos.files.list")[index].args.requestId;
  }

  it("asks the game for each volume's files with kos.files.list and populates the picker once resolved, filtering to *.ks/*.ksm files", async () => {
    const fixture = scriptListingFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    // Warm the kos Uplink executor's OWN kos.processors subscription BEFORE
    // the picker ever dispatches: mirrors KosCpuDiscovery's eager adopt at
    // app-mount (not present in this narrow fixture). Without this, the
    // executor's tagname → coreId map is cold on its first call and
    // rejects immediately (kos-execute-uplink.test.ts documents the same
    // race: "prime it, then publish the CPU list").
    act(() => {
      kosSource.attachTelemetryClient(fixture.client);
      fixture.emit("kos.processors", ONE_CPU);
    });
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("/"));

    /*
     * The two LISTED_VOLUMES dispatches are serialised through the SAME
     * per-CPU FIFO queue (KosUplinkCpuQueue): only one is in flight at a
     * time, so the second doesn't appear until the first is answered.
     */
    await waitFor(() => {
      expect(sentCommands(fixture.commands, "kos.files.list")).toHaveLength(1);
    });
    act(() => {
      fixture.emit("kos.run.7", {
        coreId: 7,
        requestId: kosRunRequestId(fixture.commands, 0),
        fields: {
          op: "list",
          path: "0:",
          listing: JSON.stringify([
            { name: "gravityturn.ks", size: 120, isDir: false },
            { name: "notascript.txt", size: 10, isDir: false },
            { name: "subdir", size: 0, isDir: true },
          ]),
        },
      });
    });

    await waitFor(() => {
      expect(sentCommands(fixture.commands, "kos.files.list")).toHaveLength(2);
    });
    act(() => {
      fixture.emit("kos.run.7", {
        coreId: 7,
        requestId: kosRunRequestId(fixture.commands, 1),
        fields: { op: "list", path: "1:", listing: "[]" },
      });
    });

    await waitFor(() => {
      expect(screen.getByText("0:/gravityturn.ks")).toBeInTheDocument();
    });
    // Non-.ks files and directories never make it into the picker.
    expect(screen.queryByText(/notascript\.txt/)).not.toBeInTheDocument();
    expect(screen.queryByText("subdir")).not.toBeInTheDocument();
  });

  it("tells the operator the listing could not be read rather than claiming the drives are empty", async () => {
    // Both volumes answer, and neither answer parses. a
    // listing that is not valid JSON does this. The picker used to draw "No
    // scripts found".
    const fixture = scriptListingFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => {
      kosSource.attachTelemetryClient(fixture.client);
      fixture.emit("kos.processors", ONE_CPU);
    });
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("/"));

    for (const volume of ["0:", "1:"]) {
      const index = volume === "0:" ? 0 : 1;
      await waitFor(() => {
        expect(sentCommands(fixture.commands, "kos.files.list")).toHaveLength(
          index + 1,
        );
      });
      act(() => {
        fixture.emit("kos.run.7", {
          coreId: 7,
          requestId: kosRunRequestId(fixture.commands, index),
          fields: {
            op: "list",
            path: volume,
            listing: '[{"name":"quote"inside.ks"}]',
          },
        });
      });
    }

    await waitFor(() => {
      expect(screen.getByRole("listbox")).toHaveTextContent(
        /could not be read/i,
      );
    });
    expect(screen.queryByText("No scripts found")).toBeNull();
  });

  it("gracefully shows a hint (never crashes) when the resolved CPU has no tagname to dispatch the live listing to", async () => {
    const UNTAGGED_CPU: KosProcessorInfo[] = [
      {
        coreId: 7,
        tag: undefined,
        hasBooted: true,
        bootFilePath: undefined,
        processorMode: "READY", noRoomAtLaunch: [], missingAtLaunch: [], failedAtLaunch: [],
      },
    ];
    const fixture = scriptListingFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{ lineMode: true }} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", UNTAGGED_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("/"));

    await waitFor(() => {
      expect(screen.getByRole("listbox")).toHaveTextContent(/no tagname/i);
    });
    // The tag check short-circuits before ever calling executeScript.
    expect(sentCommands(fixture.commands, "kos.files.list")).toHaveLength(0);
  });

  it("a configured scriptPaths list wins over the live listing, no executeScript dispatch happens at all", async () => {
    const fixture = scriptListingFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: ["0:/manual.ks"] }}
        />
      </fixture.Provider>,
    );
    act(() => {
      kosSource.attachTelemetryClient(fixture.client);
      fixture.emit("kos.processors", ONE_CPU);
    });
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("/"));

    expect(screen.getByText("0:/manual.ks")).toBeInTheDocument();
    await Promise.resolve();
    expect(sentCommands(fixture.commands, "kos.files.list")).toHaveLength(0);
  });

  it("Ctrl+L toggles 'copy local & run', and the run asks the game to copy the script to the CPU's drive first", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    const onData = getOnData();
    act(() => onData("/"));
    act(() => onData("\r")); // confirm the first match -> args mode
    act(() => onData("\x0c")); // Ctrl+L toggles copy-local

    expect(
      screen.getByRole("checkbox", { name: /Copy local & run/i }),
    ).toBeChecked();

    act(() => {
      for (const ch of "5") onData(ch);
      onData("\r");
    });

    await waitFor(() => {
      const runs = sentCommands(fixture.commands, "kos.run");
      expect(runs).toHaveLength(1);
      expect(runs[0].args).toMatchObject({
        path: "0:/widget_scripts/gravityturn.ks",
        args: [5],
        copyToLocal: true,
      });
    });
  });

  it("clicking the 'Copy local & run' switch also toggles it", async () => {
    const fixture = terminalFixture();
    render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("/"));
    act(() => getOnData()("\r"));

    const toggle = screen.getByRole("checkbox", { name: /Copy local & run/i });
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
  });

  it("has no accessible violations with the copy-local toggle visible", async () => {
    const fixture = terminalFixture();
    const { container } = render(
      <fixture.Provider>
        <KosTerminalComponent
          id="kos-terminal"
          config={{ lineMode: true, scriptPaths: SCRIPTS }}
        />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("/"));
    act(() => getOnData()("\r"));

    await expectNoA11yViolations(container);
  });
});

describe("KosTerminal: attaching and its refusals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRegistry();
  });
  afterEach(() => {
    clearRegistry();
  });

  function mount(
    answer: (command: string, nth: number) => Record<string, unknown>,
  ) {
    const fixture = terminalFixture();
    const seen = new Map<string, number>();
    fixture.transport.setCommandHandler((command, args) => {
      fixture.commands.push({ command, args });
      const nth = (seen.get(command) ?? 0) + 1;
      seen.set(command, nth);
      return { success: true, ...answer(command, nth) };
    });
    render(
      <fixture.Provider>
        <KosTerminalComponent id="kos-terminal" config={{}} />
      </fixture.Provider>,
    );
    act(() => fixture.emit("kos.processors", ONE_CPU));
    return fixture;
  }

  it("retries a size refused while the scene loads until it is accepted", async () => {
    const fixture = mount((command, nth) =>
      command === "kos.terminal.resize" && nth < 3
        ? { success: false, errorCode: "wrongState" }
        : {},
    );

    await waitFor(
      () =>
        expect(
          sentCommands(fixture.commands, "kos.terminal.resize"),
        ).toHaveLength(3),
      { timeout: 4000 },
    );
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says a craft with no link is unreachable before anything is typed, and keeps asking", async () => {
    const fixture = mount((command, nth) =>
      command === "kos.terminal.resize" && nth < 2
        ? { success: false, errorCode: "noConnection" }
        : {},
    );

    expect(await screen.findByRole("status")).toBeTruthy();
    await waitFor(
      () =>
        expect(
          sentCommands(fixture.commands, "kos.terminal.resize"),
        ).toHaveLength(2),
      { timeout: 4000 },
    );
    await act(async () => {});
  });

  it("stops asking at a refusal that will not clear by itself and says why", async () => {
    const fixture = mount((command) =>
      command === "kos.terminal.resize"
        ? { success: false, errorCode: "range" }
        : {},
    );

    expect(await screen.findByRole("status")).toBeTruthy();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
    });
    expect(sentCommands(fixture.commands, "kos.terminal.resize")).toHaveLength(
      1,
    );
  });

  it("shows a refused keystroke on the screen", async () => {
    mount((command) =>
      command === "kos.keystroke"
        ? {
            success: false,
            errorCode: "notClearToProceed",
            reason: "kos.cpuBusy",
          }
        : {},
    );
    await waitFor(() => expect(termSpies.onData).toHaveBeenCalled());

    act(() => getOnData()("x\r"));

    expect(
      await screen.findByText("The CPU is busy and not at its prompt"),
    ).toBeTruthy();
    await act(async () => {});
  });
});
