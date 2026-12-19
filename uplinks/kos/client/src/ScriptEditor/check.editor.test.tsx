import { EditorView } from "@codemirror/view";
import { render, waitFor } from "@ksp-gonogo/sitrep-sdk/testing";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KosSharedDoc } from "../dataSource/kosSharedDoc.js";
import { FakeKosUplink } from "../test/FakeKosUplink.js";
import { isScript, type KosDiagnostic } from "./check.js";
import { CodeEditor, editorExtensions } from "./CodeEditor.js";

describe("the Script Editor checking a script as it is typed", () => {
  let fake: FakeKosUplink;

  beforeEach(() => {
    fake = FakeKosUplink.install();
    fake.archive.disk.set("launch.ks", "print 1.\n");
    fake.archive.disk.set("notes.txt", "set x to .\n");
  });

  afterEach(() => FakeKosUplink.uninstall());

  async function open(path: string, check: (text: string) => Promise<readonly KosDiagnostic[]>) {
    const doc = new KosSharedDoc(fake.client, path, "Mission Control", editorExtensions({ current: () => {} }, path, isScript(path)));
    await doc.open();
    const { container, unmount } = render(<CodeEditor doc={doc} check={check} />);
    await act(async () => {});
    const view = EditorView.findFromDOM(container.querySelector(".cm-editor") as HTMLElement)!;
    return { doc, view, container, unmount };
  }

  it("draws kOS's problem on its line once typing stops, and clears it once the text compiles", async () => {
    const check = vi.fn(async (text: string): Promise<readonly KosDiagnostic[]> =>
      text.includes("set x to .") ? [{ line: 2, column: 10, message: "Unexpected token '.' found." }] : [],
    );
    const { doc, view, container, unmount } = await open("launch.ks", check);
    await waitFor(() => expect(check).toHaveBeenCalledWith("print 1.\n", "launch.ks"));

    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: "set x to ." }, userEvent: "input.type" }));
    await waitFor(() => expect(container.querySelector(".cm-kosDiagnostic__note")?.textContent).toBe("Unexpected token '.' found."));
    expect(container.querySelector(".cm-kosDiagnosticLine")?.textContent).toContain("set x to .");

    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: "\nset y to 1." }, userEvent: "input.type" }));
    act(() => view.dispatch({ changes: { from: 9, to: 19, insert: "set x to 2." }, userEvent: "input.type" }));
    await waitFor(() => expect(container.querySelector(".cm-kosDiagnostic__note")).toBeNull());
    unmount();
    doc.close();
  });

  it("tells its widget why a script was not checked, and that the next one was", async () => {
    let refuse = true;
    const check = vi.fn(async (): Promise<readonly KosDiagnostic[]> => {
      if (refuse) throw new Error("check is asked over kos.sim");
      return [];
    });
    const onChecked = vi.fn();
    const doc = new KosSharedDoc(fake.client, "launch.ks", "Mission Control", editorExtensions({ current: () => {} }, "launch.ks"));
    await doc.open();
    const { container, unmount } = render(<CodeEditor doc={doc} check={check} onChecked={onChecked} />);
    await act(async () => {});
    const view = EditorView.findFromDOM(container.querySelector(".cm-editor") as HTMLElement)!;
    await waitFor(() => expect(onChecked).toHaveBeenLastCalledWith("check is asked over kos.sim"));

    refuse = false;
    act(() => view.dispatch({ changes: { from: view.state.doc.length, insert: "print 2." }, userEvent: "input.type" }));
    await waitFor(() => expect(onChecked).toHaveBeenLastCalledWith(undefined));
    unmount();
    doc.close();
  });

  it("marks each read a Planning run cannot predict with a muted underline, and none in a file that is not kerboscript", async () => {
    fake.archive.disk.set("sensors.ks", "print ship:altitude.\nprint ship:sensors:pres.\n");
    fake.archive.disk.set("sensors.txt", "print ship:sensors:pres.\n");
    const script = await open("sensors.ks", async () => []);
    expect([...script.container.querySelectorAll(".cm-notPredicted")].map((m) => m.textContent)).toEqual(["ship:sensors"]);
    script.unmount();
    script.doc.close();

    const notes = await open("sensors.txt", async () => []);
    expect(notes.container.querySelector(".cm-notPredicted")).toBeNull();
    notes.unmount();
    notes.doc.close();
  });

  it("does not check a file that is not kerboscript", async () => {
    const check = vi.fn(async () => []);
    const { doc, unmount } = await open("notes.txt", check);
    await act(() => new Promise((r) => setTimeout(r, 700)));

    expect(check).not.toHaveBeenCalled();
    unmount();
    doc.close();
  });
});
