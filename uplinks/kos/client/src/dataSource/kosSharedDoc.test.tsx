import { render } from "@ksp-gonogo/sitrep-sdk/testing";
import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodeEditor, editorExtensions } from "../ScriptEditor/CodeEditor.js";
import { FakeKosUplink } from "../test/FakeKosUplink.js";
import type { TelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { KosSharedDoc, TYPING_NOT_MERGED } from "./kosSharedDoc.js";

const settle = () => new Promise((r) => setTimeout(r, 5));

async function settled(...docs: KosSharedDoc[]) {
  for (let i = 0; i < 200; i++) {
    await settle();
    if (docs.every((d) => !d.unsavedLocal())) return;
  }
  throw new Error("the screens did not settle");
}

/** A small seeded generator, so a failing interleaving can be replayed. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

/** A link to the game for one screen that loses the next `updates` frame of the shared text when told to, as a dropped link does. */
function lossyLink(client: TelemetryClient) {
  const state = { dropNext: false, dropped: 0 };
  const link: TelemetryClient = {
    subscribe: (topic, cb) =>
      client.subscribe(topic, (value) => {
        if (state.dropNext && topic === "kos.doc" && Reflect.get(value as object, "kind") === "updates") {
          state.dropNext = false;
          state.dropped++;
          return;
        }
        cb(value);
      }),
    getValue: (topic) => client.getValue(topic),
    dispatch: (...args) => client.dispatch(...args),
    dispose: () => client.dispose(),
  };
  return { link, state };
}

describe("KosSharedDoc", () => {
  let fake: FakeKosUplink;

  beforeEach(() => {
    fake = FakeKosUplink.install();
    fake.archive.disk.set("lib/staging.ks", "PARAMETER min_fuel.\nSTAGE.\n");
  });

  afterEach(() => {
    FakeKosUplink.uninstall();
  });

  it("opens the Archive's text, and a second screen sees the first one's typing", async () => {
    const guidance = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    await guidance.open();
    guidance.dispatch({ changes: { from: 0, insert: "// staging\n" } });

    const flight = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
    await settled(guidance);
    await flight.open();

    expect(flight.state.doc.toString()).toBe("// staging\nPARAMETER min_fuel.\nSTAGE.\n");
    expect(flight.editedBy).toEqual(["Guidance"]);
    guidance.close();
    flight.close();
  });

  it("is not unsaved once typing is undone back to the saved text", async () => {
    const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    await a.open();
    a.dispatch({ changes: { from: 0, insert: "X" } });
    await settled(a);
    expect(a.unsaved).toBe(true);
    expect(a.editedBy).toEqual(["Guidance"]);

    a.dispatch({ changes: { from: 0, to: 1 } });
    await settled(a);

    expect(a.state.doc.toString()).toBe("PARAMETER min_fuel.\nSTAGE.\n");
    expect(a.unsaved).toBe(false);
    expect(a.editedBy).toEqual([]);
    a.close();
  });

  for (const seed of [1, 7, 42, 99, 2035]) {
    it(`two screens typing over each other end with the same text (seed ${seed})`, async () => {
      const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
      const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
      await a.open();
      await b.open();
      const rnd = random(seed);

      for (let step = 0; step < 60; step++) {
        const doc = rnd() < 0.5 ? a : b;
        const len = doc.state.doc.length;
        const from = Math.floor(rnd() * (len + 1));
        const to = Math.min(len, from + Math.floor(rnd() * 3));
        const insert = rnd() < 0.8 ? "xyz\n".charAt(Math.floor(rnd() * 4)) : "";
        doc.dispatch({ changes: { from, to, insert } });
        if (rnd() < 0.3) await settle();
      }
      await settled(a, b);

      expect(a.state.doc.toString()).toBe(b.state.doc.toString());
      expect(fake.docs.textOf("lib/staging.ks")).toBe(a.state.doc.toString());
      a.close();
      b.close();
    });
  }

  it("rebases after a refused push, so neither screen's typing is lost", async () => {
    const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
    await a.open();
    await b.open();

    a.dispatch({ changes: { from: 0, insert: "A" } });
    b.dispatch({ changes: { from: b.state.doc.length, insert: "B" } });
    await settled(a, b);

    expect(fake.docs.behind).toBeGreaterThan(0);
    expect(a.state.doc.toString()).toBe("APARAMETER min_fuel.\nSTAGE.\nB");
    expect(b.state.doc.toString()).toBe(a.state.doc.toString());
    a.close();
    b.close();
  });

  it("shows the other screen's cursor by name, placed in this screen's text", async () => {
    const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
    await a.open();
    await b.open();

    b.dispatch({ selection: { anchor: 10 } });
    await new Promise((r) => setTimeout(r, 150));
    a.dispatch({ changes: { from: 0, insert: "12345" } });

    const [peer] = a.presence();
    expect(peer).toMatchObject({ name: "Flight Director", head: 15, anchor: 15 });
    a.close();
    b.close();
  });

  it("shows a screen's new name on its cursor once it renames", async () => {
    const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Station ABCD");
    await a.open();
    await b.open();

    b.rename("Flight Director");
    await new Promise((r) => setTimeout(r, 150));

    expect(a.presence().map((p) => p.name)).toEqual(["Flight Director"]);
    a.close();
    b.close();
  });

  it("saves everyone's typing as one revision and tells every screen", async () => {
    const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
    await a.open();
    await b.open();
    a.dispatch({ changes: { from: 0, insert: "A" } });
    await settled(a, b);
    b.dispatch({ changes: { from: b.state.doc.length, insert: "B" } });

    const saved = await b.save();
    await settled(a, b);

    expect(saved.rev).toBe(2);
    expect(fake.archive.disk.get("lib/staging.ks")).toBe("APARAMETER min_fuel.\nSTAGE.\nB");
    expect(a.rev).toBe(2);
    expect(a.unsaved).toBe(false);
    expect(a.editedBy).toEqual([]);
    a.close();
    b.close();
  });

  it("takes in an edit made outside Gonogo, keeps this screen's typing, and marks what came in", async () => {
    const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    await a.open();
    // Typing the mod has not confirmed yet when the outside edit lands.
    fake.transport.setCommandHandler(() => ({ success: true }));
    a.dispatch({ changes: { from: 0, insert: "// mine\n" } });

    // The mod merged a line added at the end in a text editor, as one change from "outside".
    const before = "PARAMETER min_fuel.\nSTAGE.\n";
    const after = `${before}WAIT 1.`;
    fake.transport.emit("kos.doc", {
      kind: "updates",
      path: "lib/staging.ks",
      version: 0,
      clientId: "outside",
      by: null,
      changes: [JSON.stringify([before.length, [0, "WAIT 1."]])],
      editedBy: [],
    });
    fake.transport.emit("kos.doc", {
      kind: "outside",
      path: "lib/staging.ks",
      rev: 2,
      baseRev: 1,
      version: 1,
      savedVersion: 1,
      regions: [{ from: before.length, to: after.length, clash: false }],
    });

    expect(a.state.doc.toString()).toBe(`// mine\n${after}`);
    const [mark] = a.outsideMarks();
    expect(a.state.doc.sliceString(mark!.from, mark!.to)).toBe("WAIT 1.");
    expect(a.rev).toBe(2);

    a.dispatch({ changes: { from: 0, insert: "X" } });
    const [moved] = a.outsideMarks();
    expect(a.state.doc.sliceString(moved!.from, moved!.to)).toBe("WAIT 1.");
    a.close();
  });

  it("places another screen's cursor after what it typed, on the screen that did not type", async () => {
    const save = { current: () => {} };
    const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director", editorExtensions(save, "a"));
    const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    await a.open();
    await b.open();
    const end = b.state.doc.line(1).to;
    b.dispatch({ selection: { anchor: end } });
    await settled(a, b);
    await new Promise((r) => setTimeout(r, 150));
    // A station's link to the main screen: the cursor goes out before the typing is confirmed.
    fake.docs.latencyMs = 250;
    // Every place the label is drawn once the typing has arrived, not only the last one.
    const drawnAt: (number | undefined)[] = [];
    a.onPresence(() => {
      if (a.state.doc.line(1).text.endsWith("xyz")) drawnAt.push(a.presence()[0]?.head);
    });

    for (const ch of "xyz") {
      const head = b.state.selection.main.head;
      b.dispatch({ changes: { from: head, insert: ch }, selection: { anchor: head + 1 }, userEvent: "input.type" });
      await new Promise((r) => setTimeout(r, 40));
    }
    await new Promise((r) => setTimeout(r, 400));
    await settled(a, b);
    await new Promise((r) => setTimeout(r, 400));

    const afterTyped = a.state.doc.line(1).to;
    expect(a.state.doc.line(1).text).toBe("PARAMETER min_fuel.xyz");
    expect(drawnAt.length).toBeGreaterThan(0);
    expect(drawnAt.every((head) => head === afterTyped)).toBe(true);
    expect(a.presence()).toEqual([expect.objectContaining({ name: "Guidance", head: afterTyped, anchor: afterTyped })]);

    // And drawn there: the label sits at the end of the line Guidance typed on.
    const { container } = render(<CodeEditor doc={a} />);
    await act(async () => {});
    const caret = container.querySelector(".cm-remoteCaret");
    expect(caret?.closest(".cm-line")?.textContent).toBe("PARAMETER min_fuel.xyzGuidance");
    a.close();
    b.close();
  });

  it("leaves the shared text at once when its browser tab closes", async () => {
    const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    await b.open();
    expect(fake.docs.peersOf("lib/staging.ks")).toEqual(["Guidance"]);

    window.dispatchEvent(new Event("pagehide"));
    await new Promise((r) => setTimeout(r, 30));

    expect(fake.docs.peersOf("lib/staging.ks")).toEqual([]);
  });

  it("says it is leaving before a station's link to the main screen is torn down on the same tab close", async () => {
    // A station sets up its own pagehide teardown when it connects, before any editor opens, so it runs first among plain listeners.
    const send = fake.transport.send.bind(fake.transport);
    const tearDownLink = () => {
      fake.transport.send = () => {};
    };
    window.addEventListener("pagehide", tearDownLink);
    try {
      const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
      await b.open();

      window.dispatchEvent(new Event("pagehide"));
      fake.transport.send = send;
      await new Promise((r) => setTimeout(r, 30));

      expect(fake.docs.peersOf("lib/staging.ks")).toEqual([]);
    } finally {
      window.removeEventListener("pagehide", tearDownLink);
      fake.transport.send = send;
    }
  });

  it("holds its own topic while it is open, so the mod sees it go when a closed tab or a lost link lets go of it", async () => {
    const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    await b.open();
    const here = `kos.doc.here.${b.clientId}`;
    expect(fake.transport.isSubscribed(here)).toBe(true);

    b.close();

    expect(fake.transport.isSubscribed(here)).toBe(false);
  });

  it("forgets who else is in the text when its heartbeat finds the link to the game gone", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
      const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
      await a.open();
      await b.open();
      await settle();
      expect(a.presence().map((p) => p.name)).toEqual(["Flight Director"]);
      let lost = 0;
      a.onLinkLost(() => lost++);

      fake.transport.setCommandHandler(() => {
        throw { code: "peerDisconnected", message: "the link to the main screen dropped" };
      });
      vi.advanceTimersByTime(5000);
      await settle();

      expect(a.presence()).toEqual([]);
      expect(lost).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps telling the mod it is there while it sits still", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
      await a.open();
      const before = fake.docs.cursors.length;

      vi.advanceTimersByTime(15_000);
      await new Promise((r) => setTimeout(r, 20));

      expect(fake.docs.cursors.length - before).toBe(3);
      a.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejoins a shared text the mod dropped, keeping typing it had not sent", async () => {
    const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
    await a.open();
    let resets = 0;
    a.onReset(() => resets++);
    fake.docs.drop("lib/staging.ks");

    a.dispatch({ changes: { from: 0, insert: "// back\n" } });
    await settled(a);
    await new Promise((r) => setTimeout(r, 100));

    expect(resets).toBe(1);
    expect(fake.docs.textOf("lib/staging.ks")).toBe("// back\nPARAMETER min_fuel.\nSTAGE.\n");
    expect(a.state.doc.toString()).toBe("// back\nPARAMETER min_fuel.\nSTAGE.\n");
    a.close();
  });

  it("stops pushing typing the mod refuses outright, says so, and a save fails at once with the refusal", async () => {
    const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
    await a.open();
    let pushes = 0;
    fake.transport.setCommandHandler((command, args) => {
      if (command === "kos.doc.push") {
        pushes++;
        return { success: false, errorCode: "limitReached", reason: "kos.fileTooLarge" };
      }
      return fake.docs.handle(command, (args ?? {}) as Record<string, unknown>);
    });
    const refused: unknown[] = [];
    a.onPushRefused((e) => refused.push(e));

    a.dispatch({ changes: { from: 0, insert: "x".repeat(10) } });
    await new Promise((r) => setTimeout(r, 300));

    expect(pushes).toBe(1);
    expect(refused).toHaveLength(1);
    expect(Reflect.get(refused[0] as object, "reason")).toBe("kos.fileTooLarge");
    const started = Date.now();
    await expect(a.save()).rejects.toMatchObject({ reason: "kos.fileTooLarge" });
    expect(Date.now() - started).toBeLessThan(1000);

    a.dispatch({ changes: { from: 0, insert: "y" } });
    await new Promise((r) => setTimeout(r, 100));
    expect(pushes).toBe(2);
    a.close();
  });

  it("follows its file to a new name when another screen renames it, and keeps sharing typing there", async () => {
    const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
    const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    await a.open();
    await b.open();
    const moves: [string, string][] = [];
    a.onRenamed((from, to) => moves.push([from, to]));

    fake.docs.rename("lib/staging.ks", "lib/stage.ks");
    await settle();
    a.dispatch({ changes: { from: 0, insert: "// moved\n" } });
    await settled(a);
    await settle();

    expect(moves).toEqual([["lib/staging.ks", "lib/stage.ks"]]);
    expect(a.path).toBe("lib/stage.ks");
    expect(fake.docs.textOf("lib/stage.ks")).toBe("// moved\nPARAMETER min_fuel.\nSTAGE.\n");
    expect(b.state.doc.toString()).toBe("// moved\nPARAMETER min_fuel.\nSTAGE.\n");
    a.close();
    b.close();
  });

  it("takes the mod's text again when the mod started the text over at version 0, and its typing then gets through", async () => {
    const a = new KosSharedDoc(fake.client, "lib/staging.ks", "Guidance");
    await a.open();
    a.dispatch({ changes: { from: 0, insert: "// one\n" } });
    await settled(a);
    await a.save();
    // The mod drops a saved text nobody is typing in, and another screen opening it starts it again at version 0.
    fake.docs.drop("lib/staging.ks");
    const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
    await b.open();
    const sent: string[] = [];
    const answered: boolean[] = [];
    fake.transport.setCommandHandler((command, args) => {
      const fields = (args ?? {}) as Record<string, unknown>;
      const result = fake.docs.handle(command, fields);
      if (fields.clientId === a.clientId && (command === "kos.doc.push" || command === "kos.doc.open")) {
        sent.push(command);
        if (command === "kos.doc.push") answered.push(result.success);
      }
      return result;
    });

    a.dispatch({ changes: { from: 0, insert: "X" } });
    await settled(a);
    await settle();

    const firstOpen = sent.indexOf("kos.doc.open");
    expect(firstOpen).toBeGreaterThan(0);
    expect(sent.slice(0, firstOpen).every((c) => c === "kos.doc.push")).toBe(true);
    expect(firstOpen).toBeLessThanOrEqual(3);
    expect(answered[answered.length - 1]).toBe(true);
    expect(fake.docs.textOf("lib/staging.ks")).toBe("X// one\nPARAMETER min_fuel.\nSTAGE.\n");
    expect(a.state.doc.toString()).toBe(fake.docs.textOf("lib/staging.ks"));
    expect(b.state.doc.toString()).toBe(a.state.doc.toString());
    a.close();
    b.close();
  });

  it("takes the mod's text again when a change from it was missed, so later changes are not skipped", async () => {
    const { link, state } = lossyLink(fake.client);
    const a = new KosSharedDoc(link, "lib/staging.ks", "Guidance");
    const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
    await a.open();
    await b.open();
    let resets = 0;
    a.onReset(() => resets++);

    state.dropNext = true;
    b.dispatch({ changes: { from: 0, insert: "1" } });
    await settled(b);
    await settle();
    expect(state.dropped).toBe(1);
    b.dispatch({ changes: { from: 0, insert: "2" } });
    await settled(b);
    await new Promise((r) => setTimeout(r, 50));

    expect(resets).toBe(1);
    expect(b.state.doc.toString()).toBe("21PARAMETER min_fuel.\nSTAGE.\n");
    expect(a.state.doc.toString()).toBe(b.state.doc.toString());
    a.close();
    b.close();
  });

  it("says so when typing held while out of step cannot be merged into the mod's text", async () => {
    const { link, state } = lossyLink(fake.client);
    const a = new KosSharedDoc(link, "lib/staging.ks", "Guidance");
    const b = new KosSharedDoc(fake.client, "lib/staging.ks", "Flight Director");
    await a.open();
    await b.open();
    const refused: unknown[] = [];
    a.onPushRefused((e) => refused.push(e));

    state.dropNext = true;
    b.dispatch({ changes: { from: 0, insert: "1" } });
    await settled(b);
    await settle();
    a.dispatch({ changes: { from: a.state.doc.length, insert: "A" } });
    await new Promise((r) => setTimeout(r, 900));

    expect(refused.map((e) => Reflect.get(e as object, "reason"))).toEqual([TYPING_NOT_MERGED]);
    expect(a.state.doc.toString()).toBe("1PARAMETER min_fuel.\nSTAGE.\n");
    expect(a.unsavedLocal()).toBe(false);
    a.close();
    b.close();
  });

  /*
   * The order of a forced 3 s drop on the real game: the screen typed and saved, the link went, the mod took the
   * screen out when its topic went and dropped the saved text nobody was in, typing went on during and after the
   * drop, and the first push over the new link was refused as not open. The rejoin's snapshot came back at version
   * 0 with the saved file, and its presence event straight after it. The editor drew the old state through that,
   * so every keystroke after it put the old text back under the shared copy and every push was refused as behind.
   */
  it("keeps the editor on the rejoined text after a dropped link, so typing from before, during and after reaches the mod", async () => {
    const path = "deckcheck-1128.ks";
    const before =
      '// deck check scratch file, safe to delete\nprint "hello".\nprint 1. // before drop\nprint 2. // during drop\n' +
      "print 3. // right after reconnect\nprint 4. // after settle\n";
    fake.archive.disk.set(path, before);
    const doc = new KosSharedDoc(fake.client, path, "Mission Control", editorExtensions({ current: () => {} }, path));
    await doc.open();
    const { container } = render(<CodeEditor doc={doc} />);
    await act(async () => {});
    const view = EditorView.findFromDOM(container.querySelector(".cm-editor") as HTMLElement)!;
    const type = async (line: string) => {
      for (const ch of line) {
        act(() => {
          const at = view.state.doc.length;
          view.dispatch({ changes: { from: at, insert: ch }, selection: { anchor: at + 1 }, userEvent: "input.type" });
        });
      }
      await act(() => new Promise((r) => setTimeout(r, 60)));
    };
    let linkDown = false;
    const pushes: { version: unknown; answer: string }[] = [];
    fake.transport.setCommandHandler((command, args) => {
      const fields = (args ?? {}) as Record<string, unknown>;
      if (linkDown) {
        if (command === "kos.doc.push") pushes.push({ version: fields.version, answer: "noClient" });
        throw { code: "noClient", message: "there is no connection to the game" };
      }
      const result = fake.docs.handle(command, fields);
      if (command === "kos.doc.push") pushes.push({ version: fields.version, answer: result.reason ?? result.errorCode ?? "ok" });
      return result;
    });

    await type("print 5. // before drop B\n");
    await act(() => doc.save());
    expect(fake.archive.disk.get(path)).toBe(`${before}print 5. // before drop B\n`);
    expect(pushes.at(-1)).toEqual({ version: 0, answer: "ok" });

    linkDown = true;
    fake.docs.expire(path, doc.clientId);
    fake.docs.drop(path);
    await type("print 6. // during drop B\n");
    linkDown = false;
    await type("print 7. // right after reconnect B\n");
    await act(() => new Promise((r) => setTimeout(r, 200)));
    await type("print 8. // after settle B\n");
    await act(() => new Promise((r) => setTimeout(r, 300)));

    const want =
      `${before}print 5. // before drop B\nprint 6. // during drop B\n` +
      "print 7. // right after reconnect B\nprint 8. // after settle B\n";
    expect(pushes.filter((p) => p.answer === "kos.docBehind")).toEqual([]);
    expect(fake.docs.textOf(path)).toBe(want);
    expect(view.state.doc.toString()).toBe(want);
    expect(doc.unsavedLocal()).toBe(false);
    doc.close();
  });

  describe("after KSP restarts with typing nobody saved", () => {
    const PATH = "lib/staging.ks";
    const DISK = "PARAMETER min_fuel.\nSTAGE.\n";
    const editing = (name: string) => new KosSharedDoc(fake.client, PATH, name, editorExtensions({ current: () => {} }, PATH));
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

    /** Two screens in the text, both holding the same typing, none of it saved. */
    async function twoScreensTyping() {
      const a = editing("Guidance");
      const b = editing("Flight Director");
      await a.open();
      await b.open();
      a.dispatch({ changes: { from: 0, insert: "// one\n" } });
      await settled(a);
      a.dispatch({ changes: { from: 0, insert: "// two\n" } });
      await settled(a, b);
      await wait(50);
      expect(b.state.doc.toString()).toBe(`// two\n// one\n${DISK}`);
      return { a, b };
    }

    /** The screen's copy over the new link, which hears what it is told. */
    function next(name: string) {
      const doc = editing(name);
      const notices: unknown[] = [];
      doc.onPushRefused((e) => notices.push(Reflect.get(e as object, "reason")));
      return { doc, notices };
    }

    it("puts the whole text back as an unsaved change over a new link", async () => {
      const { a, b } = await twoScreensTyping();
      b.close();
      a.close();
      fake.docs.drop(PATH);
      const { doc, notices } = next("Guidance");
      await doc.open(a);
      expect(doc.state.doc.toString()).toBe(`// two\n// one\n${DISK}`);
      await settled(doc);
      await wait(50);

      expect(fake.docs.textOf(PATH)).toBe(`// two\n// one\n${DISK}`);
      expect(doc.unsaved).toBe(true);
      expect(fake.archive.disk.get(PATH)).toBe(DISK);
      expect(notices).toEqual([]);
      await doc.save();
      expect(fake.archive.disk.get(PATH)).toBe(`// two\n// one\n${DISK}`);
      doc.close();
    });

    it("puts the whole text back when it rejoins over the same link", async () => {
      const { a, b } = await twoScreensTyping();
      b.close();
      fake.docs.drop(PATH);
      a.dispatch({ changes: { from: 0, insert: "// three\n" } });
      await wait(200);

      expect(a.state.doc.toString()).toBe(`// three\n// two\n// one\n${DISK}`);
      expect(fake.docs.textOf(PATH)).toBe(a.state.doc.toString());
      expect(a.unsaved).toBe(true);
      a.close();
    });

    it.each([0, 40])("two screens holding the same text end with it once, at %i ms to the mod", async (latency) => {
      const { a, b } = await twoScreensTyping();
      // Typed on one screen while the game was down.
      fake.transport.setCommandHandler(() => {
        throw { code: "noClient", message: "there is no connection to the game" };
      });
      a.dispatch({ changes: { from: 0, insert: "// down\n" } });
      b.dispatch({ changes: { from: b.state.doc.length, insert: "// too\n" } });
      await wait(60);
      a.close();
      b.close();
      fake.docs.drop(PATH);
      fake.transport.setCommandHandler((command, args) => fake.docs.handle(command, (args ?? {}) as Record<string, unknown>));
      fake.docs.latencyMs = latency;
      const a2 = next("Guidance");
      const b2 = next("Flight Director");
      await Promise.all([a2.doc.open(a), b2.doc.open(b)]);
      await settled(a2.doc, b2.doc);
      await wait(200);

      const want = `// down\n// two\n// one\n${DISK}// too\n`;
      expect(fake.docs.textOf(PATH)).toBe(want);
      expect(a2.doc.state.doc.toString()).toBe(want);
      expect(b2.doc.state.doc.toString()).toBe(want);
      expect([...a2.notices, ...b2.notices]).toEqual([]);
      a2.doc.close();
      b2.doc.close();
    });

    it("a second screen joining after the first put the text back and typed on ends with it once", async () => {
      const { a, b } = await twoScreensTyping();
      a.close();
      b.close();
      fake.docs.drop(PATH);
      const a2 = next("Guidance");
      await a2.doc.open(a);
      await settled(a2.doc);
      const b2 = next("Flight Director");
      await b2.doc.open(b);
      await wait(100);

      expect(b2.doc.state.doc.toString()).toBe(`// two\n// one\n${DISK}`);
      expect(fake.docs.textOf(PATH)).toBe(`// two\n// one\n${DISK}`);
      expect(b2.notices).toEqual([]);
      a2.doc.close();
      b2.doc.close();
    });

    it("keeps a file changed on disk meanwhile, says so, and undo brings the typing back", async () => {
      const { a, b } = await twoScreensTyping();
      a.close();
      b.close();
      fake.docs.drop(PATH);
      const newer = "PARAMETER min_fuel, throttle.\nSTAGE.\n";
      fake.archive.disk.set(PATH, newer);
      const a2 = next("Guidance");
      const b2 = next("Flight Director");
      await Promise.all([a2.doc.open(a), b2.doc.open(b)]);
      await wait(150);

      expect(a2.doc.state.doc.toString()).toBe(newer);
      expect(b2.doc.state.doc.toString()).toBe(newer);
      expect(fake.docs.textOf(PATH)).toBe(newer);
      expect(a2.doc.unsaved).toBe(false);
      expect(a2.notices).toEqual([TYPING_NOT_MERGED]);
      expect(b2.notices).toEqual([TYPING_NOT_MERGED]);

      expect(undo({ state: a2.doc.state, dispatch: (tr) => a2.doc.dispatch(tr) })).toBe(true);
      await settled(a2.doc);
      await wait(50);
      expect(fake.docs.textOf(PATH)).toBe(`// two\n// one\n${DISK}`);
      expect(b2.doc.state.doc.toString()).toBe(fake.docs.textOf(PATH));
      expect(fake.archive.disk.get(PATH)).toBe(newer);
      a2.doc.close();
      b2.doc.close();
    });

    it("keeps another screen's new typing when it got in first, and undo brings this screen's back", async () => {
      const { a, b } = await twoScreensTyping();
      a.close();
      b.close();
      fake.docs.drop(PATH);
      const c = editing("Booster");
      await c.open();
      const a2 = next("Guidance");
      const opened = a2.doc.open(a);
      c.dispatch({ changes: { from: c.state.doc.length, insert: "// new\n" } });
      await opened;
      await settled(c, a2.doc);
      await wait(100);

      expect(fake.docs.textOf(PATH)).toBe(`${DISK}// new\n`);
      expect(a2.doc.state.doc.toString()).toBe(`${DISK}// new\n`);
      expect(c.state.doc.toString()).toBe(`${DISK}// new\n`);
      expect(a2.notices).toEqual([TYPING_NOT_MERGED]);
      undo({ state: a2.doc.state, dispatch: (tr) => a2.doc.dispatch(tr) });
      expect(a2.doc.state.doc.toString()).toBe(`// two\n// one\n${DISK}`);
      a2.doc.close();
      c.close();
    });

    it("takes the disk copy when nothing was unsaved", async () => {
      const { a, b } = await twoScreensTyping();
      b.close();
      await a.save();
      a.close();
      fake.docs.drop(PATH);
      const newer = "PRINT 1.\n";
      fake.archive.disk.set(PATH, newer);
      const a2 = next("Guidance");
      await a2.doc.open(a);
      await wait(50);

      expect(a2.doc.state.doc.toString()).toBe(newer);
      expect(a2.doc.unsaved).toBe(false);
      expect(a2.notices).toEqual([]);
      a2.doc.close();
    });

    it("keeps the text through a second new link that comes before the first one answered", async () => {
      const { a, b } = await twoScreensTyping();
      a.close();
      b.close();
      fake.docs.drop(PATH);
      const cut = next("Guidance");
      const opening = cut.doc.open(a);
      cut.doc.close();
      await expect(opening).rejects.toThrow();
      const a2 = next("Guidance");
      await a2.doc.open(cut.doc);
      await settled(a2.doc);

      expect(a2.doc.state.doc.toString()).toBe(`// two\n// one\n${DISK}`);
      a2.doc.close();
    });
  });
});
