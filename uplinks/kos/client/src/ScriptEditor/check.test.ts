import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  createTestTelemetryClient,
  setActiveTelemetryClientForTests,
  StubTransport,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../uplink.js";
import {
  CHECK_DELAY_MS,
  CHECK_MAX_CHARS,
  checkInGame,
  diagnosticDecorations,
  isScript,
  type KosDiagnostic,
  ScriptChecker,
  setDiagnostics,
} from "./check.js";

const problem: KosDiagnostic = { line: 2, column: 5, message: "Unexpected token '.' found." };

describe("checking a script as it is typed", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sends the text once, a delay after it stops changing", async () => {
    const check = vi.fn(async () => [problem]);
    const report = vi.fn();
    const checker = new ScriptChecker("launch.ks", check, report);

    checker.changed("p");
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS / 2);
    checker.changed("pr");
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS / 2);
    checker.changed("print 1.");
    expect(check).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS);

    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith("print 1.", "launch.ks");
    expect(report).toHaveBeenCalledWith("print 1.", [problem]);
  });

  it("keeps one check in flight, sends the newest text after it and drops the stale answer", async () => {
    const answers: ((found: KosDiagnostic[]) => void)[] = [];
    const check = vi.fn((_text: string) => new Promise<KosDiagnostic[]>((resolve) => answers.push(resolve)));
    const report = vi.fn();
    const checker = new ScriptChecker("launch.ks", check, report);

    checker.changed("a");
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS);
    checker.changed("ab");
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS);
    checker.changed("abc");
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS);
    expect(check).toHaveBeenCalledTimes(1);

    answers[0]!([problem]);
    await vi.advanceTimersByTimeAsync(0);
    expect(report).not.toHaveBeenCalled();
    expect(check).toHaveBeenCalledTimes(2);
    expect(check).toHaveBeenLastCalledWith("abc", "launch.ks");

    answers[1]!([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith("abc", []);
  });

  it("clears the problems when the check fails, never keeping ones from an older text, and says why it was not checked", async () => {
    const report = vi.fn();
    const checker = new ScriptChecker("launch.ks", async () => Promise.reject(new Error("No game is connected")), report);

    checker.changed("print 1.");
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS);

    expect(report).toHaveBeenCalledWith("print 1.", [], "No game is connected");
  });

  it("reports a text kOS checked with no reason beside it", async () => {
    const report = vi.fn();
    const checker = new ScriptChecker("launch.ks", async () => [], report);

    checker.changed("print 1.");
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS);

    expect(report).toHaveBeenCalledWith("print 1.", []);
  });

  it("does not send a text longer than the limit", async () => {
    const check = vi.fn(async () => [problem]);
    const report = vi.fn();
    const checker = new ScriptChecker("launch.ks", check, report);

    checker.changed("x".repeat(CHECK_MAX_CHARS + 1));
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS);

    expect(check).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(expect.any(String), [], "The script is too long to check as it is typed");
  });

  it("sends nothing once stopped", async () => {
    const check = vi.fn(async () => []);
    const checker = new ScriptChecker("launch.ks", check, vi.fn());

    checker.changed("print 1.");
    checker.stop();
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS * 2);

    expect(check).not.toHaveBeenCalled();
  });
});

describe("the check request", () => {
  afterEach(() => setActiveTelemetryClientForTests(undefined));

  it("goes over kos.sim as a check of the text and reads kOS's answer", async () => {
    const transport = new StubTransport();
    transport.setCommandHandler((command, args) => {
      if (command !== "kos.sim") return { success: true };
      const { requestId } = args as { requestId: string };
      queueMicrotask(() =>
        transport.emit("kos.sim.result", {
          requestId,
          body: JSON.stringify({ diagnostics: [{ line: 2, column: null, message: "bad" }] }),
        }),
      );
      return { success: true };
    });
    setActiveTelemetryClientForTests(createTestTelemetryClient(transport));

    const found = await checkInGame("print 1.\nset x to .\n", "launch.ks");

    expect(found).toEqual([{ line: 2, column: null, message: "bad" }]);
    const sent = transport.sentCommands.find((c) => c.command === "kos.sim");
    expect(JSON.parse((sent?.args as { body: string }).body)).toEqual({
      op: "check",
      path: "launch.ks",
      text: "print 1.\nset x to .\n",
      taken: true,
    });
  });

  it("rejects with no game connected", async () => {
    await expect(checkInGame("print 1.", "launch.ks")).rejects.toThrow("No game is connected");
  });
});

describe("drawing the problems", () => {
  it("marks the line, underlines from the column and writes kOS's message after it", () => {
    const view = new EditorView({
      state: EditorState.create({ doc: "print 1.\nset x to .\nprint 2.", extensions: diagnosticDecorations }),
      parent: document.body,
    });

    view.dispatch({ effects: setDiagnostics.of([{ line: 2, column: 10, message: "Unexpected token '.' found." }]) });

    expect(view.dom.querySelector(".cm-kosDiagnosticLine")?.getAttribute("title")).toBe(
      "kOS: line 2, column 10: Unexpected token '.' found.",
    );
    expect(view.dom.querySelector(".cm-kosDiagnostic")?.textContent).toBe(".");
    expect(view.dom.querySelector(".cm-kosDiagnostic__note")?.textContent).toBe("Unexpected token '.' found.");

    view.dispatch({ effects: setDiagnostics.of([]) });
    expect(view.dom.querySelector(".cm-kosDiagnosticLine")).toBeNull();
    view.destroy();
  });

  it("checks only kerboscript files", () => {
    expect(isScript("boot/launch.ks")).toBe(true);
    expect(isScript("notes.txt")).toBe(false);
  });
});
