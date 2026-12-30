import { EditorView } from "@codemirror/view";
import { dispatchAction } from "@ksp-gonogo/sitrep-sdk";
import {
  act,
  clearActionHandlers,
  createTestTelemetryClient,
  fireEvent,
  screen,
  StubTransport,
  setupStreamFixture,
  TelemetryProvider,
  waitFor,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { expectNoA11yViolations, installFixedSizeResizeObserver, renderWidget } from "@ksp-gonogo/ui-kit/testing";
import { userEvent } from "@testing-library/user-event";
import { type ReactNode, StrictMode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeKosArchive } from "../test/FakeKosArchive.js";
import { FakeKosDoc } from "../test/FakeKosDoc.js";
import "./index.js";

/*
 * The Script Editor over the real stream pipeline, with the Archive and the
 * shared-text authority answered in memory as the mod answers them.
 */
function renderEditor(width = 900) {
  restoreResizeObserver();
  restoreResizeObserver = installFixedSizeResizeObserver({ width, height: 600 });
  const fixture = setupStreamFixture();
  const archive = new FakeKosArchive(fixture.transport);
  const docs = new FakeKosDoc(fixture.transport, archive);
  fixture.transport.setCommandHandler((command, args) => {
    const a = (args ?? {}) as Record<string, unknown>;
    if (command.startsWith("kos.doc.")) return docs.handle(command, a);
    if (command.startsWith("kos.archive.")) return archive.handle(command, a);
    return { success: true };
  });
  archive.disk.set("launch.ks", 'RUNONCEPATH("0:/lib/staging.ks").\nstage_when_empty(0.1).\n');
  archive.disk.set("lib/staging.ks", "PARAMETER min_fuel.\n");
  archive.folders.add("lib");
  const view = renderWidget("kos-script-editor", {
    instanceId: "editor",
    config: {},
    // Strict, as the app mounts it: effects run, clean up and run again.
    wrapper: ({ children }: { children: ReactNode }) => (
      <StrictMode>
        <fixture.Provider>{children}</fixture.Provider>
      </StrictMode>
    ),
  });
  act(() => archive.publishFiles());
  return { fixture, archive, docs, view };
}

function editorView(): EditorView {
  const content = document.querySelector(".cm-content");
  if (!content) throw new Error("no editor is open");
  return EditorView.findFromDOM(content as HTMLElement)!;
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 60)));

/* jsdom lays nothing out, and CodeMirror measures text ranges as it draws. */
function stubRangeGeometry() {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => Object.assign([] as unknown as DOMRectList, { item: () => null });
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
}

let restoreResizeObserver: () => void = () => {};

/** A link to a game with one script in its Archive. The first `unanswered` asks to open a shared text are refused, as by a game still loading. */
function link(unanswered = 0) {
  const transport = new StubTransport();
  const client = createTestTelemetryClient(transport);
  const archive = new FakeKosArchive(transport);
  const docs = new FakeKosDoc(transport, archive);
  transport.setCommandHandler((command, args) => {
    const a = (args ?? {}) as Record<string, unknown>;
    if (command === "kos.doc.open" && unanswered-- > 0) {
      return { success: false, errorCode: "timeout" };
    }
    if (command.startsWith("kos.doc.")) return docs.handle(command, a);
    if (command.startsWith("kos.archive.")) return archive.handle(command, a);
    return { success: true };
  });
  archive.disk.set("launch.ks", "PRINT 1.\n");
  return { client, archive, docs };
}

describe("Script Editor", () => {
  beforeEach(() => {
    restoreResizeObserver = installFixedSizeResizeObserver({ width: 900, height: 600 });
    stubRangeGeometry();
  });
  afterEach(() => {
    restoreResizeObserver();
    clearActionHandlers();
  });

  it("lists the Archive's files, folders first, with the name of a screen that has one open", async () => {
    const { fixture } = renderEditor();
    act(() =>
      fixture.transport.emit("kos.doc", {
        kind: "presence",
        path: "lib/staging.ks",
        peers: [{ clientId: "g1", name: "Guidance", head: 0, anchor: 0, version: 0 }],
      }),
    );

    const rows = await screen.findAllByRole("treeitem");
    expect(rows.map((r) => r.textContent)).toEqual(["lib/", "staging.ksGuidance", "launch.ks"]);
    expect(screen.getByTitle("Guidance has this file open")).toBeTruthy();
  });

  it("narrows the Archive list to the files the filter box matches, with the folders above them", async () => {
    renderEditor();
    await screen.findAllByRole("treeitem");

    await userEvent.type(screen.getByRole("searchbox", { name: "Filter files" }), "stag");

    expect((await screen.findAllByRole("treeitem")).map((r) => r.textContent)).toEqual(["lib/", "staging.ks"]);

    await userEvent.clear(screen.getByRole("searchbox", { name: "Filter files" }));
    await userEvent.type(screen.getByRole("searchbox", { name: "Filter files" }), "zzz");
    expect(await screen.findByText("No file matches the filter")).toBeTruthy();
  });

  it("leaves dot folders such as .git out of the tree", async () => {
    const { archive } = renderEditor();
    archive.folders.add(".git");
    archive.folders.add(".git/objects");
    archive.disk.set(".git/config.txt", "core\n");
    archive.disk.set(".git/objects/ab.txt", "blob\n");
    archive.disk.set(".gitignore.txt", "*.log\n");
    act(() => archive.publishFiles());

    await waitFor(() =>
      expect(screen.getAllByRole("treeitem").map((r) => r.textContent)).toEqual(["lib/", "staging.ks", "launch.ks"]),
    );
  });

  it("sits in a panel with its title row, the editor filling the body", async () => {
    renderEditor();

    const files = await screen.findByRole("navigation", { name: "Archive files" });
    expect(document.querySelector("[data-panel-header]")?.textContent).toContain("kOS SCRIPT EDITOR");
    const fill = files.closest("[data-section-fill]");
    expect(fill).not.toBeNull();
    expect(fill?.closest("[data-panel-body]")).not.toBeNull();
  });

  it("shows a file it cannot edit muted, with why, and does not open it", async () => {
    const { fixture, archive } = renderEditor();
    archive.disk.set("lib/staging.ksm", "compiled");
    archive.disk.set("readme.md", "# notes\n");
    act(() => archive.publishFiles());

    const compiled = await screen.findByRole("treeitem", { name: /^staging\.ksm/ });
    const notes = screen.getByRole("treeitem", { name: /^readme\.md/ });
    for (const row of [compiled, notes]) {
      expect(row.getAttribute("aria-disabled")).toBe("true");
      expect(row.getAttribute("data-tooltip")).toBe("Only .ks, .txt and .json files can be edited here.");
    }
    for (const editable of ["lib/", "staging.ks", "launch.ks"]) {
      expect(screen.getByRole("treeitem", { name: editable }).hasAttribute("aria-disabled")).toBe(false);
    }

    await userEvent.click(notes);
    await userEvent.click(compiled);
    await settle();
    expect(fixture.transport.sentCommands.filter((c) => c.command === "kos.doc.open")).toEqual([]);
    expect(screen.getByText("Open a file from the Archive")).toBeTruthy();
  });

  it("opens a file into the shared text and shows its saved revision", async () => {
    renderEditor();
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));

    await waitFor(() => expect(editorView().state.doc.toString()).toContain("stage_when_empty"));
    expect(screen.getByText("rev 1")).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.hasAttribute("disabled") || save.getAttribute("aria-disabled") === "true").toBe(true);
  });

  it("says a script runs only on a craft in flight, where there is no CPU to run it on", async () => {
    renderEditor();
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));

    const play = await screen.findByRole("button", { name: /^Run on a CPU/ });
    expect(play.getAttribute("aria-disabled")).toBe("true");
    expect(play.getAttribute("data-tooltip")).toBe("Run on a CPU: Scripts run only on a craft in flight");
    expect(play.getAttribute("aria-description")).toBe("Run on a CPU: Scripts run only on a craft in flight");
  });

  it("shows unsaved edits by name, and Save writes them as the next revision", async () => {
    const { archive } = renderEditor();
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => editorView());

    act(() => editorView().dispatch({ changes: { from: 0, insert: "// launch\n" } }));
    await settle();
    expect(screen.getByText("Unsaved edits by Unnamed screen")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText("rev 2")).toBeTruthy());
    expect(archive.disk.get("launch.ks")).toMatch(/^\/\/ launch\n/);
    expect(screen.queryByText(/Unsaved edits/)).toBeNull();
  });

  it("closes a tab whose file is still opening without a warning", async () => {
    renderEditor();
    // Closed in the same tick it is opened, before the mod can answer.
    fireEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    fireEvent.click(screen.getByRole("button", { name: "Close file" }));
    await settle();

    expect(screen.queryByText(/The Archive did not answer/)).toBeNull();
    expect(screen.queryByRole("tab", { name: "launch.ks" })).toBeNull();
  });

  it("keeps the tab of a file opened again straight after being closed while it was opening", async () => {
    renderEditor();
    const item = await screen.findByRole("treeitem", { name: "launch.ks" });
    fireEvent.click(item);
    fireEvent.click(screen.getByRole("button", { name: "Close file" }));
    fireEvent.click(item);
    await settle();

    expect(screen.getByRole("tab", { name: "launch.ks" })).toBeTruthy();
    expect(screen.queryByText(/The Archive did not answer/)).toBeNull();
    await waitFor(() => editorView());
  });

  it("follows an open file renamed by another screen, and saves it under the new name", async () => {
    const { archive, docs } = renderEditor();
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => editorView());

    archive.disk.set("flight.ks", archive.disk.get("launch.ks")!);
    archive.disk.delete("launch.ks");
    act(() => docs.rename("launch.ks", "flight.ks"));
    await settle();
    expect(screen.getByRole("tab", { name: "flight.ks" })).toBeTruthy();

    act(() => editorView().dispatch({ changes: { from: 0, insert: "// renamed\n" } }));
    await settle();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(archive.disk.get("flight.ks")).toMatch(/^\/\/ renamed\n/));
  });

  it("moves an open file onto a new link to the game, so unsaved typing from before it and typing after it are both in the text", async () => {
    const first = link();
    const second = link();
    let swap: (client: typeof first.client) => void = () => {};
    function Link({ children }: { children: ReactNode }) {
      const [client, setClient] = useState(first.client);
      swap = setClient;
      return <TelemetryProvider client={client}>{children}</TelemetryProvider>;
    }
    renderWidget("kos-script-editor", { instanceId: "editor", config: {}, wrapper: Link });
    act(() => first.archive.publishFiles());
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => editorView());
    // Reached the mod and never saved; the second link is to a game that has started again.
    act(() => editorView().dispatch({ changes: { from: 0, insert: "// one\n" } }));
    await settle();
    act(() => editorView().dispatch({ changes: { from: 0, insert: "// two\n" } }));
    await settle();
    expect(first.docs.textOf("launch.ks")).toBe("// two\n// one\nPRINT 1.\n");

    act(() => swap(second.client));
    await waitFor(() => expect(second.docs.peersOf("launch.ks")).toEqual(["Unnamed screen"]));
    await waitFor(() => editorView());
    act(() => editorView().dispatch({ changes: { from: 0, insert: "// after\n" } }));
    await settle();

    expect(second.docs.textOf("launch.ks")).toBe("// after\n// two\n// one\nPRINT 1.\n");
  });

  it("keeps the tab and the unsaved typing of an open file while a restarted game is not answering yet", async () => {
    const first = link();
    const second = link(1);
    let swap: (client: typeof first.client) => void = () => {};
    function Link({ children }: { children: ReactNode }) {
      const [client, setClient] = useState(first.client);
      swap = setClient;
      return <TelemetryProvider client={client}>{children}</TelemetryProvider>;
    }
    renderWidget("kos-script-editor", { instanceId: "editor", config: {}, wrapper: Link });
    act(() => first.archive.publishFiles());
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => editorView());
    act(() => editorView().dispatch({ changes: { from: 0, insert: "// typed\n" } }));
    await settle();

    act(() => swap(second.client));
    await settle();
    expect(second.docs.textOf("launch.ks")).toBeUndefined();
    expect(screen.getByRole("tab", { name: "launch.ks" })).toBeTruthy();
    expect(screen.getAllByText(/The Archive did not answer/).length).toBeGreaterThan(0);

    await waitFor(() => expect(second.docs.textOf("launch.ks")).toBe("// typed\nPRINT 1.\n"), { timeout: 5000 });
    await waitFor(() => expect(editorView().state.doc.toString()).toBe("// typed\nPRINT 1.\n"));
    expect(screen.queryByText(/The Archive did not answer/)).toBeNull();
  });

  it("saves from the keyboard with Ctrl+S and from a bound input", async () => {
    const { archive } = renderEditor();
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => editorView());

    act(() => editorView().dispatch({ changes: { from: 0, insert: "A" } }));
    await settle();
    editorView().focus();
    await userEvent.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(archive.disk.get("launch.ks")).toMatch(/^A/));

    act(() => editorView().dispatch({ changes: { from: 0, insert: "B" } }));
    await settle();
    act(() => dispatchAction("editor", "save", { kind: "button", value: true }));
    await waitFor(() => expect(archive.disk.get("launch.ks")).toMatch(/^BA/));
  });

  it("names who is editing a file the script runs, and opens that file", async () => {
    const { fixture } = renderEditor();
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => editorView());
    act(() =>
      fixture.transport.emit("kos.doc", {
        kind: "presence",
        path: "lib/staging.ks",
        peers: [{ clientId: "g1", name: "Guidance", head: 0, anchor: 0, version: 0 }],
      }),
    );

    const chip = await screen.findByRole("button", { name: /lib\/staging\.ks/ });
    expect(chip.textContent).toBe("Guidance editing lib/staging.ks");
    await userEvent.click(chip);
    await waitFor(() => expect(editorView().state.doc.toString()).toBe("PARAMETER min_fuel.\n"));
    expect(screen.getByRole("tab", { name: "staging.ks" })).toBeTruthy();
  });

  it("makes a new file and says so plainly when the name is taken", async () => {
    const { archive } = renderEditor();
    await userEvent.click(await screen.findByRole("button", { name: "New file" }));
    await userEvent.type(screen.getByRole("textbox", { name: "New file name" }), "lib/ascent");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(archive.disk.get("lib/ascent.ks")).toBe(""));

    await userEvent.click(screen.getByRole("button", { name: "New file" }));
    await userEvent.type(screen.getByRole("textbox", { name: "New file name" }), "launch.ks");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect((await screen.findAllByText("A file with that name already exists. Choose another name.")).length).toBeGreaterThan(0);
  });

  it("marks the lines an edit made outside Gonogo brought in", async () => {
    const { fixture } = renderEditor();
    await userEvent.click(await screen.findByRole("treeitem", { name: "lib/staging.ks".split("/")[1]! }));
    await waitFor(() => editorView());
    const before = "PARAMETER min_fuel.\n";
    act(() => {
      fixture.transport.emit("kos.doc", {
        kind: "updates",
        path: "lib/staging.ks",
        version: 0,
        clientId: "outside",
        by: null,
        changes: [JSON.stringify([before.length, [0, "WAIT 1."]])],
        editedBy: [],
      });
      fixture.transport.emit("kos.doc", {
        kind: "outside",
        path: "lib/staging.ks",
        rev: 2,
        baseRev: 1,
        version: 1,
        savedVersion: 1,
        regions: [{ from: before.length, to: before.length + 7, clash: false }],
      });
    });

    expect((await screen.findAllByText("This file was changed outside Gonogo. The lines it brought in are marked.")).length).toBeGreaterThan(0);
    const marked = document.querySelector(".cm-outsideLine");
    expect(marked?.textContent).toBe("WAIT 1.");
    expect(marked?.getAttribute("title")).toBe("Edited outside Gonogo");
  });

  it("has no accessibility violations with a file open", async () => {
    const { view } = renderEditor();
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => editorView());
    await expectNoA11yViolations(view.container);
  });

  it("folds the files behind a toggle on a narrow tile once a file is open, and shows them whole when none is", async () => {
    renderEditor(500);
    await userEvent.click(await screen.findByRole("treeitem", { name: "launch.ks" }));
    await waitFor(() => editorView());

    expect(screen.queryByRole("tree")).toBeNull();
    const toggle = screen.getByRole("button", { name: "Files" });
    await userEvent.click(toggle);
    expect(screen.getByRole("tree")).toBeTruthy();
    await userEvent.click(screen.getByRole("treeitem", { name: "staging.ks" }));
    await waitFor(() => expect(editorView().state.doc.toString()).toBe("PARAMETER min_fuel.\n"));
    expect(screen.queryByRole("tree")).toBeNull();
  });
});
