import { ChangeSet, Text } from "@codemirror/state";
import type { CommandResult } from "@ksp-gonogo/sitrep-sdk";
import type { StubTransport } from "@ksp-gonogo/sitrep-sdk/testing";
import type { KosDocPeer } from "../__generated__/contract.js";
import type { FakeKosArchive } from "./FakeKosArchive.js";

interface Doc {
  text: Text;
  version: number;
  savedVersion: number;
  savedText: string;
  hash: string | null;
  rev: number | null;
  peers: Map<string, KosDocPeer>;
  editedBy: string[];
}

/**
 * The shared-text authority the mod runs, in memory: a push made against the
 * current version is applied and sent to every screen, any other is refused as
 * behind. Installed by `FakeKosUplink`; saves go to its `FakeKosArchive`.
 *
 * Every event is sent on the next tick rather than inside the command, as a
 * real stream delivers it, so a screen's own push is acknowledged before its
 * changes come back.
 */
export class FakeKosDoc {
  private readonly docs = new Map<string, Doc>();
  /** Pushes refused as behind, for a test to see the rebase path ran. */
  behind = 0;
  /** Milliseconds each event waits before it reaches the screens, as a station's link to the main screen adds. */
  latencyMs = 0;
  /** Every cursor command received, newest last. */
  readonly cursors: { clientId: string; head: number; version: number }[] = [];

  constructor(
    private readonly transport: StubTransport,
    private readonly archive: FakeKosArchive,
  ) {}

  /** Takes a screen out of a shared text, as the mod does with one it has not heard from, and tells the others. */
  expire(path: string, clientId: string): void {
    const doc = this.docs.get(path);
    if (!doc) return;
    doc.peers.delete(clientId);
    setTimeout(() => this.transport.emit("kos.doc", { kind: "presence", path, peers: [...doc.peers.values()] }), 0);
  }

  /** The names of the screens in a shared text. */
  peersOf(path: string): string[] {
    return [...(this.docs.get(path)?.peers.values() ?? [])].map((p) => p.name);
  }

  /** Drops a shared text whole, as the mod does with one nobody is in and nothing is unsaved in. */
  drop(path: string): void {
    this.docs.delete(path);
  }

  /** Moves an open shared text to the file's new path and tells the screens, as the mod does when the file is renamed. */
  rename(path: string, newPath: string): void {
    const doc = this.docs.get(path);
    if (!doc || this.docs.has(newPath)) return;
    this.docs.delete(path);
    this.docs.set(newPath, doc);
    setTimeout(() => this.transport.emit("kos.doc", { kind: "renamed", path, newPath }), 0);
  }

  textOf(path: string): string | undefined {
    return this.docs.get(path)?.text.toString();
  }

  /**
   * An edit made outside Gonogo, already merged as the mod merges one: `text`
   * is the shared text after it, and `regions` the parts it brought in. Sent as
   * the mod sends it, an update from `outside` and then an `outside` event.
   */
  outside(path: string, text: string, regions: { from: number; to: number; clash: boolean }[], rev: number): void {
    const doc = this.docs.get(path);
    if (!doc) return;
    const before = doc.text.toString();
    let prefix = 0;
    while (prefix < before.length && prefix < text.length && before[prefix] === text[prefix]) prefix++;
    let suffix = 0;
    while (suffix < before.length - prefix && suffix < text.length - prefix && before[before.length - 1 - suffix] === text[text.length - 1 - suffix]) suffix++;
    const change = ChangeSet.of(
      { from: prefix, to: before.length - suffix, insert: text.slice(prefix, text.length - suffix) },
      before.length,
    );
    const start = doc.version;
    doc.text = change.apply(doc.text);
    doc.version += 1;
    const clash = regions.some((r) => r.clash);
    if (!clash) doc.savedVersion = doc.version;
    doc.rev = rev;
    doc.savedText = text;
    const emit = (event: Record<string, unknown>) => setTimeout(() => this.transport.emit("kos.doc", event), 0);
    emit({ kind: "updates", path, version: start, clientId: "outside", by: null, changes: [JSON.stringify(change.toJSON())], editedBy: [...doc.editedBy] });
    emit({ kind: "outside", path, rev, baseRev: rev - 1, version: doc.version, savedVersion: doc.savedVersion, regions });
  }

  handle(command: string, args: Record<string, unknown>): CommandResult {
    const path = String(args.path ?? "");
    const clientId = String(args.clientId ?? "");
    const emit = (event: Record<string, unknown>) => setTimeout(() => this.transport.emit("kos.doc", event), this.latencyMs);
    let doc = this.docs.get(path);
    switch (command) {
      case "kos.doc.open": {
        if (!doc) {
          const text = this.archive.disk.get(path);
          // As the mod does, the open reads through the Archive, which keeps a
          // text never saved through Gonogo as a revision first.
          if (text !== undefined) this.archive.handle("kos.archive.read", { requestId: "open", path });
          const newest = text === undefined ? undefined : this.archive.newestOf(path);
          doc = {
            text: Text.of((text ?? "").split("\n")),
            version: 0,
            savedVersion: 0,
            savedText: text ?? "",
            hash: newest?.hash ?? null,
            rev: newest?.rev ?? null,
            peers: new Map(),
            editedBy: [],
          };
          this.docs.set(path, doc);
        }
        doc.peers.set(clientId, { clientId, name: String(args.name), head: 0, anchor: 0, version: doc.version });
        emit({
          kind: "snapshot",
          path,
          requestId: String(args.requestId),
          text: doc.text.toString(),
          version: doc.version,
          savedVersion: doc.savedVersion,
          rev: doc.rev,
          editedBy: [...doc.editedBy],
          peers: [...doc.peers.values()],
        });
        emit({ kind: "presence", path, peers: [...doc.peers.values()] });
        return { success: true };
      }
      case "kos.doc.push": {
        if (!doc) return { success: false, errorCode: "notFound", reason: "kos.docNotOpen" };
        if (args.version !== doc.version) {
          this.behind++;
          return { success: false, errorCode: "wrongState", reason: "kos.docBehind" };
        }
        const changes = args.changes as string[];
        const start = doc.version;
        for (const c of changes) doc.text = ChangeSet.fromJSON(JSON.parse(c)).apply(doc.text);
        doc.version += changes.length;
        const by = String(args.name);
        if (doc.text.toString() === doc.savedText) {
          doc.savedVersion = doc.version;
          doc.editedBy = [];
        } else if (!doc.editedBy.includes(by)) doc.editedBy.push(by);
        emit({ kind: "updates", path, version: start, clientId, by, changes, editedBy: [...doc.editedBy], savedVersion: doc.savedVersion });
        return { success: true };
      }
      case "kos.doc.cursor": {
        this.cursors.push({ clientId, head: Number(args.head), version: Number(args.version) });
        if (!doc) return { success: false, errorCode: "notFound", reason: "kos.docNotOpen" };
        const peer = doc.peers.get(clientId) ?? { clientId, name: String(args.name), head: 0, anchor: 0, version: -1 };
        doc.peers.set(clientId, peer);
        const renamed = peer.name !== String(args.name);
        peer.name = String(args.name);
        const moved = renamed || peer.head !== args.head || peer.anchor !== args.anchor || peer.version !== args.version;
        Object.assign(peer, { head: args.head, anchor: args.anchor, version: args.version });
        if (moved) emit({ kind: "presence", path, peers: [...doc.peers.values()] });
        return { success: true };
      }
      case "kos.doc.save": {
        if (!doc) return { success: false, errorCode: "notFound", reason: "kos.docNotOpen" };
        const result = this.archive.handle("kos.archive.write", {
          requestId: "save",
          path,
          text: doc.text.toString(),
          expectedHash: doc.hash,
          by: args.by,
        });
        if (!result.success) return result;
        const newest = this.archive.newestOf(path)!;
        doc.hash = newest.hash;
        doc.rev = newest.rev;
        doc.savedVersion = doc.version;
        doc.savedText = doc.text.toString();
        doc.editedBy = [];
        emit({
          kind: "saved",
          path,
          requestId: String(args.requestId),
          rev: newest.rev,
          hash: newest.hash,
          version: doc.version,
          by: String(args.by),
          ut: newest.ut,
        });
        return { success: true };
      }
      case "kos.doc.close":
        doc?.peers.delete(clientId);
        if (doc) emit({ kind: "presence", path, peers: [...doc.peers.values()] });
        return { success: true };
      default:
        return { success: false, errorCode: "notFound" };
    }
  }
}
