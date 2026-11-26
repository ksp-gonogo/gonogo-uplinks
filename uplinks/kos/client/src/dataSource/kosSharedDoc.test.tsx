import { render } from "@ksp-gonogo/sitrep-sdk/testing";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodeEditor, editorExtensions } from "../ScriptEditor/CodeEditor.js";
import { FakeKosUplink } from "../test/FakeKosUplink.js";
import { KosSharedDoc } from "./kosSharedDoc.js";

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
});

