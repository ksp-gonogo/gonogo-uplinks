import type { CommandResult } from "@ksp-gonogo/sitrep-sdk";
import type { StubTransport } from "@ksp-gonogo/sitrep-sdk/testing";

interface Revision {
  rev: number;
  text: string;
  hash: string;
  ut: number | null;
  by: string | null;
  at: number;
}

/** A `kos.archive.changed` payload as the wire carries it: `ut` a plain number of seconds. */
type WireChange = Record<string, unknown>;

/**
 * An in-memory Archive answering the `kos.archive.*` commands the way the mod
 * does: every save kept as a revision, compare-and-set on the hash, and every
 * change announced on `kos.archive.changed`. Installed by `FakeKosUplink`.
 */
export class FakeKosArchive {
  /** The files on disk now. Writing here directly is an edit made outside Gonogo. */
  readonly disk = new Map<string, string>();
  readonly folders = new Set<string>();
  private readonly revs = new Map<string, Revision[]>();
  ut: number | null = 1000;
  now = 1_700_000_000_000;

  constructor(private readonly transport: StubTransport) {}

  handle(command: string, args: Record<string, unknown>): CommandResult {
    const requestId = String(args.requestId ?? "");
    const path = String(args.path ?? "");
    const changes: WireChange[] = [];
    const answer = (fields: Record<string, unknown>): CommandResult => {
      for (const change of changes) this.transport.emit("kos.archive.changed", change);
      if (changes.length > 0) this.publishFiles();
      this.transport.emit("kos.archive.result", { requestId, fields, error: null });
      return { success: true };
    };
    const refuse = (reason: string): CommandResult => {
      for (const change of changes) this.transport.emit("kos.archive.changed", change);
      return { success: false, errorCode: reason.startsWith("kos.fileNotFound") || reason.startsWith("kos.revisionNotFound") ? "notFound" : "wrongState", reason };
    };
    if (command !== "kos.archive.mkdir") changes.push(...this.adopt(path));

    switch (command) {
      case "kos.archive.read": {
        const rev = typeof args.rev === "number" ? args.rev : null;
        const r = rev === null ? this.newest(path) : this.revs.get(path)?.find((x) => x.rev === rev);
        if (!r) return refuse(rev === null ? "kos.fileNotFound" : "kos.revisionNotFound");
        return answer({ op: "read", path, ...this.fieldsOf(r), text: r.text });
      }
      case "kos.archive.write": {
        const current = this.disk.get(path);
        const expected = (args.expectedHash as string | null) ?? null;
        if (expected === null ? current !== undefined : current === undefined || hashOf(current) !== expected) {
          return refuse(expected === null ? "kos.fileExists" : "kos.fileChanged");
        }
        const text = String(args.text ?? "").replace(/\r\n/g, "\n");
        this.disk.set(path, text);
        const r = this.add(path, text, String(args.by ?? "") || "Unnamed screen");
        changes.push({ op: "write", path, rev: r.rev, hash: r.hash, by: r.by, ut: r.ut });
        return answer({ op: "write", path, ...this.fieldsOf(r) });
      }
      case "kos.archive.delete": {
        const current = this.disk.get(path);
        if (current === undefined || hashOf(current) !== args.expectedHash) return refuse("kos.fileChanged");
        this.disk.delete(path);
        changes.push({ op: "delete", path, by: String(args.by), ut: this.ut });
        return answer({ op: "delete", path });
      }
      case "kos.archive.rename": {
        const current = this.disk.get(path);
        const newPath = String(args.newPath);
        if (current === undefined || hashOf(current) !== args.expectedHash) return refuse("kos.fileChanged");
        if (this.disk.has(newPath)) return refuse("kos.fileExists");
        this.disk.delete(path);
        this.disk.set(newPath, current);
        this.revs.set(newPath, [...(this.revs.get(newPath) ?? []), ...(this.revs.get(path) ?? [])]);
        this.revs.delete(path);
        changes.push({ op: "rename", path, newPath, hash: hashOf(current), by: String(args.by), ut: this.ut });
        return answer({ op: "rename", path, newPath, hash: hashOf(current) });
      }
      case "kos.archive.mkdir":
        if (!this.folders.has(path)) {
          this.folders.add(path);
          changes.push({ op: "mkdir", path, by: String(args.by), ut: this.ut });
        }
        return answer({ op: "mkdir", path });
      case "kos.archive.revisions":
        return answer({
          op: "revisions",
          path,
          revisions: JSON.stringify([...(this.revs.get(path) ?? [])].reverse().map((r) => this.fieldsOf(r))),
        });
      default:
        return { success: false, errorCode: "notFound" };
    }
  }

  /** Sends the file list on `kos.archive.files`, as the mod does after a change. */
  publishFiles(): void {
    const files = [
      ...[...this.folders].map((p) => ({ path: p, size: null, isDir: true, rev: null, hash: null })),
      ...[...this.disk.keys()].map((p) => {
        this.adopt(p);
        return { path: p, size: this.disk.get(p)!.length, isDir: false, rev: this.newest(p)?.rev ?? null, hash: this.newest(p)?.hash ?? null };
      }),
    ].sort((a, b) => a.path.localeCompare(b.path));
    this.transport.emit("kos.archive.files", files);
  }

  /** The newest saved revision of a file, for the shared-text fake. */
  newestOf(path: string): { rev: number; hash: string; ut: number | null } | undefined {
    return this.newest(path);
  }

  private newest(path: string): Revision | undefined {
    const list = this.revs.get(path);
    return list?.[list.length - 1];
  }

  private add(path: string, text: string, by: string | null): Revision {
    const list = this.revs.get(path) ?? [];
    const r: Revision = { rev: (list[list.length - 1]?.rev ?? 0) + 1, text, hash: hashOf(text), ut: this.ut, by, at: this.now };
    this.revs.set(path, [...list, r]);
    return r;
  }

  private adopt(path: string): WireChange[] {
    const text = this.disk.get(path);
    if (text === undefined || this.newest(path)?.hash === hashOf(text)) return [];
    const r = this.add(path, text, null);
    return [{ op: "write", path, rev: r.rev, hash: r.hash, by: null, ut: r.ut }];
  }

  private fieldsOf(r: Revision) {
    return { rev: r.rev, hash: r.hash, size: r.text.length, ut: r.ut, by: r.by, at: r.at };
  }
}

/** A stand-in content hash: the mod's is SHA-256, and only equality matters here. */
export function hashOf(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `h${(h >>> 0).toString(16)}:${text.length}`;
}
