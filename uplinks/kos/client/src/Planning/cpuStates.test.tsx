import { render, screen } from "@ksp-gonogo/sitrep-sdk/testing";
import { expectNoA11yViolations } from "@ksp-gonogo/ui-kit/testing";
import { describe, expect, it } from "vitest";
import { CpuStateList } from "./CpuStateList.js";
import { cpuStates } from "./cpuStates.js";
import { markOf, type WireEvent } from "./pilot/kosRun.js";

/** A script's events as the pilot publishes them: its marks, with whose they are and the game time. */
function published(events: [t: number, kind: string, text: string, ends?: boolean][]) {
  return events.map(([t, kind, text, ends]) => {
    const wire: WireEvent = { t, kind, text, cpu: "flight", file: "0:/node.ks", line: 5 };
    const mark = markOf(wire);
    if (!mark) throw new Error(`no mark for ${kind}`);
    const holds = kind === "idle" || ends ? { holds: [] } : {};
    return { ...mark, ...holds, ...(ends ? { ends: true } : {}), source: "node.ks", runner: "flight", ut: t };
  });
}

const run = published([
  [1, "start", "0:/node.ks"],
  [2, "waits", "node"],
  [2.1, "idle", "holds nothing"],
  [3, "lock", "steering"],
  [4, "resumes", "node"],
  [9, "end", "program ended", true],
]);

describe("what each CPU is doing at a moment of the predicted flight", () => {
  it.each([
    [1.5, "Running", undefined],
    [2.5, "Waiting", "maneuver node"],
    [3.5, "Waiting", "maneuver node"],
    [5, "Running", undefined],
    [9, "Ended", undefined],
  ])("at %s it is %s", (at, state, detail) => {
    expect(cpuStates(run, at).get("flight")).toEqual({ file: "node.ks", state, ...(detail ? { detail } : {}) });
  });

  it("says nothing of a CPU before its first event", () => {
    expect(cpuStates(run, 0.5).get("flight")).toBeUndefined();
  });

  it("gives the line a script stopped on", () => {
    const failed = published([[2, "error", "No target set", true]]);
    expect(cpuStates(failed, 3).get("flight")).toEqual({ file: "node.ks", state: "Error", detail: "line 5", message: "No target set" });
  });

  it("draws a stopped script's line and kOS's own message under its file", () => {
    render(<CpuStateList cpus={["flight"]} states={cpuStates(published([[2, "error", "No target set", true]]), 3)} />);

    expect(screen.getByRole("listitem").textContent).toBe("flightnode.ksErrorline 5No target set");
  });

  it("does not know a script stopped by a value the prediction does not carry", () => {
    const gap = markOf({ t: 2, kind: "error", text: "SHIP:PARTSNAMED is not in the prediction", cpu: "flight", file: "node.ks", line: 4, gap: true });
    expect(cpuStates([{ ...gap!, source: "node.ks", runner: "flight", ut: 2 }], 3).get("flight")?.state).toBe("Not known");
  });

  it("counts a script stopped at a wait nothing gives as waiting", () => {
    const stuck = published([[2, "waiting", "AG3", true]]);
    expect(cpuStates(stuck, 3).get("flight")).toEqual({ file: "node.ks", state: "Waiting", detail: "action group 3" });
  });

  it.each([
    ["holding nothing", "parked"],
    ["holding a control for good", "keeps"],
  ])("reads a script at a wait that never ends, %s, as waiting on a condition", (_how, kind) => {
    const stuck = published([
      [1, "idle", "holds nothing"],
      [2, kind, kind === "keeps" ? "steering" : "waits for nothing", kind === "parked"],
    ]);

    expect(cpuStates(stuck, 3).get("flight")).toEqual({ file: "node.ks", state: "Waiting", detail: "a condition" });
  });

  it.each([
    ["an action group no step fires", "waiting", "AG3", "action group 3", true],
    ["a node nothing gives", "waits", "node", "maneuver node", false],
  ])("reads a script waiting on %s as waiting, whatever it says of its controls after", (_what, kind, text, detail, ends) => {
    const stuck = published([
      [1, kind, text, ends],
      [1.1, "idle", "holds nothing"],
    ]);

    expect(cpuStates(stuck, 3).get("flight")).toEqual({ file: "node.ks", state: "Waiting", detail });
  });

  it("reads a script in a timed wait as waiting on time until it goes on, and marks neither on the Timeline", () => {
    const slept = published([
      [1, "idle", "holds nothing"],
      [2, "sleeps", "time"],
      [2.5, "lock", "steering"],
      [9, "wakes", "time"],
    ]);

    expect(cpuStates(slept, 3).get("flight")).toEqual({ file: "node.ks", state: "Waiting", detail: "time" });
    expect(cpuStates(slept, 9).get("flight")).toEqual({ file: "node.ks", state: "Running" });
    for (const e of slept.slice(1)) expect(e.step).toBeUndefined();
    expect(slept.filter((e) => e.kind === "note" && e.ends)).toEqual([]);
  });

  it("draws one row a CPU that has run something, and none for one that has run nothing", async () => {
    const { container } = render(<CpuStateList cpus={["flight", "science"]} states={cpuStates(run, 2.5)} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["flightnode.ksWaitingmaneuver node"]);
    await expectNoA11yViolations(container);
  });
});
