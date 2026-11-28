import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { KosArchiveChange } from "../__generated__/contract.js";
import { FakeKosUplink } from "../test/FakeKosUplink.js";
import readResult from "../test/wire/archive-read-result.json" with { type: "json" };
import { KosArchiveClient, KosArchiveRefusal } from "./kosArchive.js";

describe("KosArchiveClient", () => {
  let fake: FakeKosUplink;
  let archive: KosArchiveClient;

  beforeEach(() => {
    fake = FakeKosUplink.install();
    archive = new KosArchiveClient(fake.client, { timeoutMs: 500 });
  });

  afterEach(() => {
    archive.dispose();
    FakeKosUplink.uninstall();
  });

  it("saves a file as revision 1 with the game time and the screen's name", async () => {
    const saved = await archive.write("lib/a.ks", "print 1.\n", null, "Guidance");

    expect(saved).toMatchObject({ path: "lib/a.ks", rev: 1, ut: 1000, by: "Guidance" });
    const read = await archive.read("lib/a.ks");
    expect(read).toMatchObject({ text: "print 1.\n", rev: 1, hash: saved.hash });
  });

  it("reads an older revision by number, and lists revisions newest first", async () => {
    const one = await archive.write("a.ks", "print 1.\n", null, "Guidance");
    fake.archive.ut = 1060;
    await archive.write("a.ks", "print 2.\n", one.hash, "Flight Director");

    expect((await archive.read("a.ks", 1)).text).toBe("print 1.\n");
    const revisions = await archive.revisions("a.ks");
    expect(revisions.map((r) => [r.rev, r.by, r.ut])).toEqual([
      [2, "Flight Director", 1060],
      [1, "Guidance", 1000],
    ]);
  });

  it("rejects a save over a changed file with the refusal, and changes nothing", async () => {
    const one = await archive.write("a.ks", "print 1.\n", null, "Guidance");
    await archive.write("a.ks", "print 2.\n", one.hash, "Flight Director");

    const stale = archive.write("a.ks", "print 3.\n", one.hash, "Guidance");

    await expect(stale).rejects.toBeInstanceOf(KosArchiveRefusal);
    await expect(stale).rejects.toMatchObject({ reason: "kos.fileChanged" });
    expect(fake.archive.disk.get("a.ks")).toBe("print 2.\n");
  });

  it("hears every change, an outside edit included, with no name on it", async () => {
    const heard: KosArchiveChange[] = [];
    archive.onChange((c) => heard.push(c));
    await archive.write("a.ks", "print 1.\n", null, "Guidance");
    fake.archive.disk.set("a.ks", "print \"from a text editor\".\n");

    const read = await archive.read("a.ks");

    expect(read).toMatchObject({ rev: 2, by: null });
    expect(heard.map((c) => [c.op, c.rev, c.by])).toEqual([
      ["write", 1, "Guidance"],
      ["write", 2, null],
    ]);
  });

  it("hears the file list with each file's newest revision", async () => {
    const heard: unknown[] = [];
    archive.onFiles((files) => heard.push(files));
    await archive.mkdir("lib", "Guidance");
    await archive.write("lib/a.ks", "x", null, "Guidance");

    expect(heard.at(-1)).toEqual([
      { path: "lib", isDir: true, size: null, rev: null, hash: null },
      { path: "lib/a.ks", isDir: false, size: 1, rev: 1, hash: expect.any(String) },
    ]);
  });

  it("renames a file, and its history goes with it", async () => {
    const one = await archive.write("a.ks", "x", null, "Guidance");

    await archive.rename("a.ks", "lib/b.ks", one.hash, "Guidance");

    expect((await archive.read("lib/b.ks")).rev).toBe(1);
    await expect(archive.read("a.ks")).rejects.toMatchObject({ reason: "kos.fileNotFound" });
  });

  it("takes the answer from the frame the game sends, as it came off the wire", async () => {
    fake.transport.setCommandHandler((_command, args) => {
      const requestId = (args as { requestId: string }).requestId;
      queueMicrotask(() =>
        fake.transport.emitRaw({ ...readResult, payload: { ...readResult.payload, requestId } } as never),
      );
      return { success: true };
    });

    const read = await archive.read("rig3/lib/staging.ks");

    expect(read).toMatchObject({ path: "rig3/lib/staging.ks", rev: 1, by: null });
    expect(read.text).toContain("not_set_anywhere");
  });

  it("times out when no answer comes", async () => {
    const silent = new KosArchiveClient(fake.client, { timeoutMs: 20 });
    fake.transport.setCommandHandler(() => ({ success: true }));

    await expect(silent.revisions("a.ks")).rejects.toThrow(/no answer from the Archive/);
    silent.dispose();
  });
});
