import { EditorView } from "@codemirror/view";
import { act, clearActionHandlers, screen, TelemetryProvider, waitFor, within } from "@ksp-gonogo/sitrep-sdk/testing";
import { type ReactNode, StrictMode } from "react";
import { installFixedSizeResizeObserver, renderWidget } from "@ksp-gonogo/ui-kit/testing";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kosSource } from "../dataSource/kos.js";
import { FakeKosUplink } from "../test/FakeKosUplink.js";
import "./index.js";

/*
 * The Script Editor with a craft: the Archive and the shared texts over one
 * stream, and the CPUs (their drives and runs) over the kOS data source's.
 */
function renderWithCraft({ arrange }: { arrange?: (cpus: FakeKosUplink) => unknown } = {}) {
  const cpus = FakeKosUplink.install();
  arrange?.(cpus);
  kosSource.attachTelemetryClient(cpus.client);
  cpus.setCpus([{ number: 7, tagname: "flight" }]);
  const { archive, docs } = cpus;
  archive.disk.set("launch.ks", 'RUNONCEPATH("0:/lib/staging.ks").\nstage_when_empty(0.1).\n');
  archive.disk.set("lib/staging.ks", "FUNCTION stage_when_empty {\n  PARAMETER min_fuel.\n  IF STAGE:LIQUIDFUEL < min_fuel { STAGE. }\n}\n");
  archive.folders.add("lib");
  // Strict, as the app mounts it: effects run, clean up and run again.
  const wrapper = ({ children }: { children: ReactNode }) => (
    <StrictMode>
      <TelemetryProvider client={cpus.client}>{children}</TelemetryProvider>
    </StrictMode>
  );
  renderWidget("kos-script-editor", { instanceId: "editor", config: {}, wrapper });
  act(() => archive.publishFiles());
  return { cpus, archive, docs };
}

function stubRangeGeometry() {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => Object.assign([] as unknown as DOMRectList, { item: () => null });
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
}

let restore: () => void = () => {};

describe("Script Editor with a craft", () => {
  beforeEach(() => {
    restore = installFixedSizeResizeObserver({ width: 900, height: 600 });
    stubRangeGeometry();
  });
  afterEach(() => {
    restore();
    clearActionHandlers();
    FakeKosUplink.uninstall();
  });

  it("ticks a CPU to send a file there, and then shows it loaded", async () => {
    const { cpus } = renderWithCraft();
    const column = await screen.findByRole("button", { name: "CPUs for launch.ks" });
    await waitFor(() => expect(column.textContent).toContain("none"));

    await userEvent.click(column);
    const menu = await screen.findByRole("group", { name: "CPUs for launch.ks" });
    await userEvent.click(within(menu).getByRole("checkbox"));

    await waitFor(() => expect(cpus.drives.get(7)?.get("launch.ks")).toContain("stage_when_empty"));
    await waitFor(() => expect(screen.getByRole("button", { name: "CPUs for launch.ks" }).textContent).toBe("flight"));
  });

  it("says a file whose copy raised an error at launch failed to copy, not that the Archive lacked it", async () => {
    const { cpus } = renderWithCraft();
    act(() => cpus.setCpus([{ number: 7, tagname: "flight", failedAtLaunch: ["launch.ks"] }]));

    await userEvent.click(await screen.findByRole("button", { name: "CPUs for launch.ks" }));
    const menu = await screen.findByRole("group", { name: "CPUs for launch.ks" });

    await waitFor(() => expect(menu.textContent).toContain("copy failed at launch"));
    expect(menu.textContent).not.toContain("not in the Archive at launch");
    expect((within(menu).getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  });

  it("names the first CPU holding a file and counts the rest, so two names never run past the column", async () => {
    const { cpus, archive } = renderWithCraft();
    act(() => cpus.setCpus([{ number: 7, tagname: "flight" }, { number: 8, tagname: "upper" }]));
    const text = archive.disk.get("launch.ks")!;
    cpus.driveOf(7).set("launch.ks", text);
    cpus.driveOf(8).set("launch.ks", text);

    await userEvent.click(await screen.findByRole("button", { name: "CPUs for launch.ks" }));
    await screen.findByRole("group", { name: "CPUs for launch.ks" });
    await userEvent.keyboard("{Escape}");

    const column = screen.getByRole("button", { name: "CPUs for launch.ks" });
    await waitFor(() => expect(column.textContent).toBe("flight+1"));
    expect(column.getAttribute("aria-description")).toBe("flight: loaded, upper: loaded");
  });

  it("reads the drives again after a switch to a craft whose CPU has the same name tag", async () => {
    const { cpus, archive } = renderWithCraft();
    cpus.driveOf(7).set("launch.ks", archive.disk.get("launch.ks")!);
    act(() => cpus.setCpus([{ number: 7, tagname: "flight" }]));
    await waitFor(() => expect(screen.getByRole("button", { name: "CPUs for launch.ks" }).textContent).toBe("flight"));

    act(() => cpus.setCpus([{ number: 12, tagname: "flight" }]));

    await waitFor(() => expect(screen.getByRole("button", { name: "CPUs for launch.ks" }).textContent).toContain("none"));
  });

  it("counts a send down from the delay, however long the widget sat idle before it", async () => {
    const { cpus } = renderWithCraft();
    cpus.latencyMs = 300;
    const later = Date.now() + 20_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => later);
    try {
      await userEvent.click(await screen.findByRole("button", { name: "CPUs for launch.ks" }));
      const menu = await screen.findByRole("group", { name: "CPUs for launch.ks" });
      await userEvent.click(within(menu).getByRole("checkbox"));

      expect(menu.textContent).toContain("sending, 0");
      expect(menu.textContent).not.toContain("sending, 20");
    } finally {
      clock.mockRestore();
    }
  });

  it("says a copy is out of date once the Archive moves past it, and Update sends the new text", async () => {
    const { cpus, archive } = renderWithCraft();
    cpus.driveOf(7).set("launch.ks", archive.disk.get("launch.ks")!);
    await act(() => kosSource.fileHashes("flight", "1:").then(() => {}));
    await userEvent.click(await screen.findByRole("button", { name: "CPUs for launch.ks" }));
    await userEvent.keyboard("{Escape}");

    await act(async () => {
      await archive.handle("kos.archive.write", {
        requestId: "x",
        path: "launch.ks",
        text: "PRINT 2.\n",
        expectedHash: archive.newestOf("launch.ks")!.hash,
        by: "Guidance",
      });
      archive.publishFiles();
    });
    const column = await screen.findByRole("button", { name: "CPUs for launch.ks" });
    await waitFor(() => expect(column.getAttribute("aria-description")).toBe("flight: out of date"));

    await userEvent.click(column);
    const menu = await screen.findByRole("group", { name: "CPUs for launch.ks" });
    await userEvent.click(await within(menu).findByRole("button", { name: "Update" }));
    await waitFor(() => expect(cpus.drives.get(7)?.get("launch.ks")).toBe("PRINT 2.\n"));
  });

  it("offers to keep the Archive's or take the CPU's when the copy was changed on the craft", async () => {
    const { cpus, archive } = renderWithCraft();
    cpus.driveOf(7).set("launch.ks", "PRINT \"edited in the kOS terminal\".\n");
    await userEvent.click(await screen.findByRole("button", { name: "CPUs for launch.ks" }));
    const menu = await screen.findByRole("group", { name: "CPUs for launch.ks" });
    expect(await within(menu).findByRole("button", { name: "Keep the Archive's" })).toBeTruthy();

    await userEvent.click(within(menu).getByRole("button", { name: "Take flight's" }));

    await waitFor(() => expect(archive.disk.get("launch.ks")).toBe("PRINT \"edited in the kOS terminal\".\n"));
    await waitFor(() => expect(screen.getByRole("button", { name: "CPUs for launch.ks" }).textContent).toBe("flight"));
  });

  it("runs the saved text on a CPU as one command, and says it ended", async () => {
    const { cpus } = renderWithCraft();
    cpus.registerScript("1:/launch.ks", () => ({ ended: true }));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));

    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));

    await waitFor(() => expect(screen.getAllByText("Ended on flight: launch.ks rev 1").length).toBeGreaterThan(0));
    expect(cpus.drives.get(7)?.get("launch.ks")).toContain("RUNONCEPATH");
  });

  it("leaves a copy changed on the craft since it was last read alone when Run is pressed, and says so in Send's words", async () => {
    const { cpus, archive } = renderWithCraft();
    cpus.driveOf(7).set("launch.ks", archive.disk.get("launch.ks")!);
    cpus.registerScript("1:/launch.ks", () => ({ ended: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "CPUs for launch.ks" }).textContent).toBe("flight"));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    cpus.driveOf(7).set("launch.ks", "PRINT \"logged by the craft\".\n");

    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));

    expect(await screen.findByText("The copy of launch.ks on flight has changed, so nothing ran. Press Run again to replace it.")).toBeTruthy();
    expect(cpus.driveOf(7).get("launch.ks")).toBe("PRINT \"logged by the craft\".\n");
    expect(screen.queryByText(/(Run sent to|Stopped on|Ended on) flight/)).toBeNull();
    await act(async () => {});
  });

  it("says the same of a copy it had not seen when Run is pressed, and a second press replaces it", async () => {
    const { cpus } = renderWithCraft();
    cpus.registerScript("1:/launch.ks", () => ({ ended: true }));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    await act(async () => {});
    cpus.driveOf(7).set("launch.ks", "PRINT \"made on the craft\".\n");

    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));
    expect(await screen.findByText("The copy of launch.ks on flight has changed, so nothing ran. Press Run again to replace it.")).toBeTruthy();
    expect(cpus.driveOf(7).get("launch.ks")).toBe("PRINT \"made on the craft\".\n");

    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));

    await waitFor(() => expect(screen.getAllByText("Ended on flight: launch.ks rev 1").length).toBeGreaterThan(0));
    expect(cpus.driveOf(7).get("launch.ks")).toContain("RUNONCEPATH");
    await act(async () => {});
  });

  it("runs a file whose copy was removed on the craft since it was last read", async () => {
    const { cpus, archive } = renderWithCraft();
    cpus.driveOf(7).set("launch.ks", archive.disk.get("launch.ks")!);
    cpus.registerScript("1:/launch.ks", () => ({ ended: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "CPUs for launch.ks" }).textContent).toBe("flight"));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    cpus.driveOf(7).delete("launch.ks");

    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));

    await waitFor(() => expect(screen.getAllByText("Ended on flight: launch.ks rev 1").length).toBeGreaterThan(0));
    expect(cpus.drives.get(7)?.get("launch.ks")).toContain("RUNONCEPATH");
    await act(async () => {});
  });

  it("runs a file whose changed copy was put back on the craft since it was last read", async () => {
    const { cpus, archive } = renderWithCraft();
    const saved = archive.disk.get("launch.ks")!;
    cpus.driveOf(7).set("launch.ks", saved);
    cpus.registerScript("1:/launch.ks", () => ({ ended: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "CPUs for launch.ks" }).textContent).toBe("flight"));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    cpus.driveOf(7).set("launch.ks", "PRINT \"logged by the craft\".\n");
    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));
    await screen.findAllByText(/The copy of launch\.ks on flight has changed/);
    cpus.driveOf(7).set("launch.ks", saved);

    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));

    await waitFor(() => expect(screen.getAllByText("Ended on flight: launch.ks rev 1").length).toBeGreaterThan(0));
    expect(screen.queryAllByText(/The copy of launch\.ks on flight has changed/)).toHaveLength(0);
    await act(async () => {});
  });

  it("takes down the changed-copy refusal once a later run of that file saves over the copy", async () => {
    const { cpus, archive } = renderWithCraft();
    cpus.driveOf(7).set("launch.ks", archive.disk.get("launch.ks")!);
    cpus.registerScript("1:/launch.ks", () => ({ ended: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "CPUs for launch.ks" }).textContent).toBe("flight"));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    cpus.driveOf(7).set("launch.ks", "PRINT \"logged by the craft\".\n");
    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));
    await screen.findAllByText(/The copy of launch\.ks on flight has changed/);

    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));

    await waitFor(() => expect(screen.getAllByText("Ended on flight: launch.ks rev 1").length).toBeGreaterThan(0));
    expect(screen.queryAllByText(/The copy of launch\.ks on flight has changed/)).toHaveLength(0);
    await act(async () => {});
  });

  it("runs new text over the copy its own last run left, pressed again before the drive's listing is back", async () => {
    const { cpus, archive } = renderWithCraft();
    cpus.driveOf(7).set("launch.ks", "PRINT \"an older copy\".\n");
    cpus.registerScript("1:/launch.ks", () => ({ ended: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "CPUs for launch.ks" }).textContent).toBe("flight"));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    cpus.latencyMs = 150;
    const press = async () => {
      await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
      await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));
    };
    await press();
    await waitFor(() => expect(screen.getAllByText("Ended on flight: launch.ks rev 1").length).toBeGreaterThan(0));
    const view = EditorView.findFromDOM(document.querySelector(".cm-content") as HTMLElement)!;
    act(() => view.dispatch({ changes: { from: 0, insert: "// second\n" } }));

    await press();

    await waitFor(() => expect(cpus.invocations()).toHaveLength(2));
    await waitFor(() => expect(screen.getAllByText("Ended on flight: launch.ks rev 2").length).toBeGreaterThan(0));
    expect(cpus.driveOf(7).get("launch.ks")).toBe(archive.disk.get("launch.ks"));
    expect(archive.disk.get("launch.ks")).toContain("// second");
    await act(async () => {});
  });

  it("shows where a run stopped, opens the import at the line, and shows the text as it ran", async () => {
    const { cpus } = renderWithCraft();
    cpus.registerScript("1:/launch.ks", () => ({
      error: "Undefined Variable Name 'min_fuel'",
      trace: [
        { path: "0:/lib/staging.ks", line: 3, column: 26, rev: 1, savedDuringRun: null },
        { path: "1:/launch.ks", line: 2, column: 1, rev: null, savedDuringRun: null },
      ],
    }));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));

    const stopped = await screen.findByRole("button", { name: "lib/staging.ks line 3, rev 1" });
    expect(screen.getByRole("button", { name: "launch.ks line 2, rev 1" })).toBeTruthy();
    await userEvent.click(stopped);
    await waitFor(() => expect(document.querySelector(".cm-stopLine")?.textContent).toBe("  IF STAGE:LIQUIDFUEL < min_fuel { STAGE. }"));

    expect(document.querySelector(".cm-stopLine")?.getAttribute("title")).toBe("Stopped here in rev 1, line 3");

    await userEvent.click(screen.getByRole("button", { name: "Show as run" }));
    await waitFor(() => expect(document.querySelector('[aria-label="lib/staging.ks rev 1, as it ran"]')).toBeTruthy());
    expect(EditorView.findFromDOM(document.querySelector('[aria-label="lib/staging.ks rev 1, as it ran"]') as HTMLElement)?.state.readOnly).toBe(true);
  });

  it("names the file in the Run menu", async () => {
    renderWithCraft();
    await userEvent.click(await screen.findByRole("treeitem", { name: "staging.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));

    const menu = await screen.findByRole("group", { name: "Run on a CPU" });
    expect(within(menu).getByText("Run staging.ks")).toBeTruthy();
    expect(within(menu).getByRole("button", { name: "Run on flight" })).toBeTruthy();
  });

  it("leaves the open tab and the cursor where they were when a run stops, until View error inline is pressed", async () => {
    const { cpus } = renderWithCraft();
    cpus.registerScript("1:/launch.ks", () => ({
      error: "Undefined Variable Name 'min_fuel'",
      trace: [
        { path: "0:/lib/staging.ks", line: 3, column: 26, rev: 1, savedDuringRun: null },
        { path: "1:/launch.ks", line: 2, column: 1, rev: null, savedDuringRun: null },
      ],
    }));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    const view = EditorView.findFromDOM(document.querySelector(".cm-content") as HTMLElement)!;
    act(() => view.dispatch({ selection: { anchor: 5 } }));
    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));

    await screen.findByText("Stopped on flight: Undefined Variable Name 'min_fuel'");
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["launch.ks"]);
    expect(view.state.selection.main.head).toBe(5);
    expect(document.querySelector(".cm-stopLine")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "View error inline" }));
    await waitFor(() => expect(document.querySelector(".cm-stopLine")?.textContent).toBe("  IF STAGE:LIQUIDFUEL < min_fuel { STAGE. }"));
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("staging.ks");
  });

  it("names who edited the file since the run when an edit above the stopped line moved it", async () => {
    const { cpus, archive } = renderWithCraft();
    cpus.registerScript("1:/launch.ks", () => ({
      error: "Undefined Variable Name 'min_fuel'",
      trace: [
        { path: "0:/lib/staging.ks", line: 3, column: 26, rev: 1, savedDuringRun: null },
        { path: "1:/launch.ks", line: 2, column: 1, rev: null, savedDuringRun: null },
      ],
    }));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));
    const stopped = await screen.findByRole("button", { name: "lib/staging.ks line 3, rev 1" });

    const path = "lib/staging.ks";
    act(() => {
      archive.handle("kos.archive.write", {
        requestId: "guidance-save",
        path,
        text: `// one\n// two\n${archive.disk.get(path)}`,
        expectedHash: archive.newestOf(path)?.hash,
        by: "Guidance",
      });
    });
    await userEvent.click(stopped);

    await waitFor(() => expect(document.querySelector(".cm-stopLine")?.getAttribute("title")).toBe("Stopped here in rev 1, line 3. Edited since by Guidance"));
    expect(document.querySelector(".cm-stopLine")?.textContent).toBe("  IF STAGE:LIQUIDFUEL < min_fuel { STAGE. }");
  });

  it("sends one run of a file to a CPU while that run is unanswered, however often Run is pressed", async () => {
    const { cpus } = renderWithCraft();
    act(() => cpus.setCpus([{ number: 7, tagname: "flight" }, { number: 8, tagname: "upper" }]));
    let end: () => void = () => {};
    cpus.registerScript("1:/launch.ks", () => new Promise((resolve) => (end = () => resolve({ ended: true }))));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));
    await waitFor(() => expect(cpus.invocations()).toHaveLength(1));

    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    const again = await screen.findByRole("button", { name: /Run on flight/ });
    expect(again.getAttribute("aria-disabled")).toBe("true");
    expect(again.getAttribute("aria-label") ?? again.textContent).toContain("Run on flight");
    expect(screen.getByRole("button", { name: /Run on upper/ }).getAttribute("aria-disabled")).not.toBe("true");
    await userEvent.click(again);
    expect(cpus.invocations()).toHaveLength(1);

    await act(async () => end());
    await waitFor(() => expect(screen.getByRole("button", { name: /Run on flight/ }).getAttribute("aria-disabled")).not.toBe("true"));
  });

  for (const [why, arrange] of [
    ["has not answered", (cpus: FakeKosUplink) => (cpus.latencyMs = 60_000)],
    ["refused to answer", (cpus: FakeKosUplink) => (cpus.refuseHashes = true)],
  ] as const) {
    it(`says a CPU that ${why} what it holds is not known, never that no CPU has the file`, async () => {
      const { cpus } = renderWithCraft({ arrange });
      cpus.driveOf(7).set("launch.ks", "PRINT 1.\n");
      const column = await screen.findByRole("button", { name: "CPUs for launch.ks" });

      expect(column.textContent).toBe("not known");
      expect(column.getAttribute("aria-description")).toBe("flight: not known");
      await userEvent.click(column);
      const menu = await screen.findByRole("group", { name: "CPUs for launch.ks" });
      const box = within(menu).getByRole("checkbox") as HTMLInputElement;
      expect(box.indeterminate).toBe(true);
      expect(menu.textContent).toContain("not known");
    });
  }

  it("says a copy listed with no hash is not known, never out of date", async () => {
    const { cpus } = renderWithCraft({
      arrange: (cpus) => {
        cpus.driveOf(7).set("launch.ks", "PRINT 1.\n");
        cpus.unhashed.add("launch.ks");
      },
    });
    const column = await screen.findByRole("button", { name: "CPUs for launch.ks" });
    await userEvent.click(column);
    const menu = await screen.findByRole("group", { name: "CPUs for launch.ks" });

    await waitFor(() => expect(column.getAttribute("aria-description")).toBe("flight: not known"));
    expect(menu.textContent).not.toContain("out of date");
    const box = within(menu).getByRole("checkbox") as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(true);
    expect(within(menu).queryByRole("button", { name: "Keep the Archive's" })).toBeNull();
    expect(cpus.drives.get(7)?.has("launch.ks")).toBe(true);
  });

  it("disables sending, removing, taking and running on a CPU while a run there is unfinished", async () => {
    const { cpus } = renderWithCraft({
      arrange: (cpus) => cpus.driveOf(7).set("launch.ks", "PRINT \"edited in the kOS terminal\".\n"),
    });
    act(() => cpus.setCpus([{ number: 7, tagname: "flight" }, { number: 8, tagname: "upper" }]));
    await userEvent.click(await screen.findByRole("button", { name: "CPUs for launch.ks" }));
    await screen.findByRole("button", { name: "Take flight's" });
    await userEvent.keyboard("{Escape}");
    let end: () => void = () => {};
    cpus.registerScript("1:/lib/staging.ks", () => new Promise((resolve) => (end = () => resolve({ ended: true }))));
    await userEvent.click(screen.getByRole("treeitem", { name: "staging.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));
    await waitFor(() => expect(cpus.invocations()).toHaveLength(1));

    const why = "Run sent to flight: lib/staging.ks";
    await userEvent.click(screen.getByRole("button", { name: "CPUs for launch.ks" }));
    const menu = await screen.findByRole("group", { name: "CPUs for launch.ks" });
    const [flight, upper] = within(menu).getAllByRole("checkbox") as HTMLInputElement[];
    expect(flight!.disabled).toBe(true);
    expect(flight!.title).toBe(why);
    expect(upper!.disabled).toBe(false);
    for (const name of [/Keep the Archive's/, /Take flight's/]) {
      expect(within(menu).getByRole("button", { name }).getAttribute("aria-disabled")).toBe("true");
    }
    await userEvent.click(within(menu).getByRole("button", { name: /Take flight's/ }));
    expect(cpus.transport.sentCommands.filter((c) => c.command === "kos.files.read")).toHaveLength(0);
    await userEvent.keyboard("{Escape}");

    await userEvent.click(screen.getByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    expect((await screen.findByRole("button", { name: /Run on flight/ })).getAttribute("aria-disabled")).toBe("true");

    await act(async () => end());
    await waitFor(() => expect(screen.getByRole("button", { name: /Run on flight/ }).getAttribute("aria-disabled")).not.toBe("true"));
  });

  it("disables a CPU's controls while a run this screen started elsewhere is unfinished", async () => {
    const { cpus } = renderWithCraft();
    cpus.registerScript("0:/mission.ks", () => new Promise(() => {}));
    await screen.findByRole("button", { name: "CPUs for launch.ks" });
    act(() => {
      void kosSource.executeScript("flight", "0:/mission.ks", [], undefined, { untimed: true }).catch(() => {});
    });

    await userEvent.click(screen.getByRole("button", { name: "CPUs for launch.ks" }));
    const menu = await screen.findByRole("group", { name: "CPUs for launch.ks" });

    await waitFor(() => expect((within(menu).getByRole("checkbox") as HTMLInputElement).disabled).toBe(true));
    expect((within(menu).getByRole("checkbox") as HTMLInputElement).title).toBe("Run sent to flight: 0:/mission.ks");
  });

  it("stops saying a script runs on a CPU that leaves the craft before it ends", async () => {
    const { cpus } = renderWithCraft();
    cpus.registerScript("1:/launch.ks", () => new Promise(() => {}));
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => document.querySelector(".cm-content"));
    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    await userEvent.click(await screen.findByRole("button", { name: "Run on flight" }));
    await waitFor(() => expect(screen.getAllByText(/Running on flight/).length).toBeGreaterThan(0));

    act(() => cpus.setCpus([{ number: 8, tagname: "upper" }]));

    await waitFor(() => expect(screen.queryByText(/Running on flight/)).toBeNull());
    expect(screen.getByText("That CPU is no longer on the craft.")).toBeTruthy();
    expect(screen.queryByText(/Stopped on flight|Ended on flight/)).toBeNull();

    act(() => cpus.setCpus([{ number: 7, tagname: "flight" }]));
    await userEvent.click(screen.getByRole("button", { name: "Run on a CPU" }));
    expect((await screen.findByRole("button", { name: /Run on flight/ })).getAttribute("aria-disabled")).not.toBe("true");
  });
});
