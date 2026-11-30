import type { CommandResult, TelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import { safeRandomUuid } from "@ksp-gonogo/sitrep-sdk";
import type { KosArchiveChange, KosArchiveResult } from "../__generated__/contract.js";
import type { KosData } from "../shared/kos-data.js";

export const KOS_ARCHIVE_FILES_TOPIC = "kos.archive.files";
export const KOS_ARCHIVE_RESULT_TOPIC = "kos.archive.result";
export const KOS_ARCHIVE_CHANGED_TOPIC = "kos.archive.changed";

/** Milliseconds an Archive command waits for its answer. The Archive is at mission control, so this only covers a slow disk or a dropped stream. */
const DEFAULT_TIMEOUT_MS = 10_000;

/** One file or folder in the Archive. */
export interface KosArchiveEntry {
  /** The path inside the Archive, such as `lib/launch.ks`. */
  path: string;
  isDir: boolean;
  /** In bytes; null for a folder. */
  size: number | null;
  /** The file's newest saved revision; null for a folder, or a file whose name a file command refuses. */
  rev: number | null;
  /** The content hash of that revision, which a CPU's copy is compared with; null where `rev` is. */
  hash: string | null;
}

/** Who saved a revision of an Archive file, and when. */
export interface KosArchiveRevision {
  rev: number;
  hash: string;
  /** In bytes. */
  size: number;
  /** The game's universal time it was saved at, in seconds; null when no game was loaded. */
  ut: number | null;
  /** The screen that saved it; null when the file was changed outside Gonogo. */
  by: string | null;
  /** Real time, milliseconds since 1970. */
  at: number;
}

/** One Archive file's text, as it is now or as a saved revision. */
export interface KosArchiveText extends KosArchiveRevision {
  path: string;
  text: string;
}

/** A save, with the revision it made. */
export interface KosArchiveWritten extends KosArchiveRevision {
  path: string;
}

/* Folders whose names start with a dot, such as .git, hold tools' files and nothing a CPU is meant to carry. */
export function isPickablePath(path: string): boolean {
  return !path.split("/").some((segment) => segment.startsWith("."));
}

/** Whether a CPU can run the file at this Archive path: a .ks or .ksm one outside every dot folder, as kOS's RUNPATH takes them. */
export function isRunnablePath(path: string): boolean {
  return isPickablePath(path) && /\.(ks|ksm)$/i.test(path);
}

/** A refusal the mod answered an Archive command with: nothing was changed. */
export class KosArchiveRefusal extends Error {
  constructor(
    readonly command: string,
    readonly errorCode: string,
    readonly reason: string | undefined,
  ) {
    super(`${command}: refused (${reason ?? errorCode})`);
    this.name = "KosArchiveRefusal";
  }
}

interface Pending {
  command: string;
  resolve: (fields: KosData) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * The Archive (`0:`, the game's `Ships/Script` folder) read and saved over the
 * `kos.archive.*` commands, with no CPU and no signal delay. Each command
 * resolves with its answer from `kos.archive.result`, or rejects with a
 * {@link KosArchiveRefusal}. {@link onChange} hears every change to the
 * Archive, whichever screen made it or none.
 */
export class KosArchiveClient {
  private readonly pending = new Map<string, Pending>();
  private readonly changeListeners = new Set<(change: KosArchiveChange) => void>();
  private readonly unsubscribes: (() => void)[];
  private readonly timeoutMs: number;

  constructor(
    private readonly client: TelemetryClient,
    opts: { timeoutMs?: number } = {},
  ) {
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.unsubscribes = [
      client.subscribe(KOS_ARCHIVE_RESULT_TOPIC, (payload) => this.onResult(payload)),
      client.subscribe(KOS_ARCHIVE_CHANGED_TOPIC, (payload) => this.onChanged(payload)),
    ];
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribes) unsubscribe();
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(`${p.command}: the Archive client was closed`));
      this.pending.delete(id);
    }
    this.changeListeners.clear();
  }

  /** Hears each change to the Archive; returns the unsubscribe. */
  onChange(listener: (change: KosArchiveChange) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  /**
   * Hears every file and folder in the Archive each time the mod sends the
   * list: on any change, every few seconds while a screen listens, and at once
   * with the last list sent. Returns the unsubscribe.
   */
  onFiles(listener: (files: KosArchiveEntry[]) => void): () => void {
    return this.client.subscribe(KOS_ARCHIVE_FILES_TOPIC, (payload) => {
      if (!Array.isArray(payload)) return;
      const files: unknown[] = payload;
      listener(
        files
          .filter((e): e is Row => typeof e === "object" && e !== null && typeof Reflect.get(e, "path") === "string")
          .map((e) => ({
            path: e.path as string,
            isDir: e.isDir === true,
            size: typeof e.size === "number" ? e.size : null,
            rev: typeof e.rev === "number" ? e.rev : null,
            hash: typeof e.hash === "string" ? e.hash : null,
          })),
      );
    });
  }

  /** The file as it is now, or as saved revision `rev`. */
  async read(path: string, rev?: number): Promise<KosArchiveText> {
    const c = "kos.archive.read";
    const fields = await this.send(c, { path, rev: rev ?? null });
    return { ...revisionOf(c, fields), path: str(c, fields, "path"), text: str(c, fields, "text") };
  }

  /**
   * Saves `text` as the file and keeps it as a new revision. `expectedHash` is
   * the hash the last read answered with, or null to make a new file.
   */
  async write(path: string, text: string, expectedHash: string | null, by: string): Promise<KosArchiveWritten> {
    const c = "kos.archive.write";
    const fields = await this.send(c, { path, text, expectedHash, by });
    return { ...revisionOf(c, fields), path: str(c, fields, "path") };
  }

  async delete(path: string, expectedHash: string, by: string): Promise<void> {
    await this.send("kos.archive.delete", { path, expectedHash, by });
  }

  /** Resolves with the file's hash under its new name. */
  async rename(path: string, newPath: string, expectedHash: string, by: string): Promise<string> {
    const c = "kos.archive.rename";
    const fields = await this.send(c, { path, newPath, expectedHash, by });
    return str(c, fields, "hash");
  }

  async mkdir(path: string, by: string): Promise<void> {
    await this.send("kos.archive.mkdir", { path, by });
  }

  /** The file's saved revisions, newest first. */
  async revisions(path: string): Promise<KosArchiveRevision[]> {
    const c = "kos.archive.revisions";
    const fields = await this.send(c, { path });
    return parseJsonArray(c, fields, "revisions").map((r) => revisionOf(c, r));
  }

  private send(command: string, args: Record<string, unknown>): Promise<KosData> {
    const requestId = safeRandomUuid();
    return new Promise<KosData>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`${command}: no answer from the Archive within ${this.timeoutMs} ms`));
      }, this.timeoutMs);
      this.pending.set(requestId, { command, resolve, reject, timer });
      this.client
        .dispatch(command, { requestId, ...args })
        .result.then((ack) => {
          const r = asCommandResult(ack);
          if (r && r.success === false) {
            this.settle(requestId, (p) =>
              p.reject(new KosArchiveRefusal(command, r.errorCode ?? "unknown", r.reason)),
            );
          }
        })
        .catch((error: unknown) => {
          this.settle(requestId, (p) => p.reject(asRefusal(command, error)));
        });
    });
  }

  private settle(requestId: string, fn: (p: Pending) => void): void {
    const p = this.pending.get(requestId);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(requestId);
    fn(p);
  }

  private onResult(payload: unknown): void {
    if (typeof payload !== "object" || payload === null) return;
    const result = payload as Partial<KosArchiveResult>;
    if (typeof result.requestId !== "string") return;
    this.settle(result.requestId, (p) => {
      if (typeof result.error === "string") p.reject(new Error(`${p.command}: ${result.error}`));
      else if (result.fields && typeof result.fields === "object") p.resolve(result.fields as KosData);
      else p.reject(new Error(`${p.command}: the Archive answered with neither fields nor an error`));
    });
  }

  private onChanged(payload: unknown): void {
    if (typeof payload !== "object" || payload === null) return;
    const change = payload as KosArchiveChange;
    if (typeof change.op !== "string" || typeof change.path !== "string") return;
    for (const listener of this.changeListeners) listener(change);
  }
}

type Row = Record<string, unknown>;

function str(command: string, row: Row, name: string): string {
  const value = row[name];
  if (typeof value !== "string") {
    throw new Error(`${command}: the Archive's answer has no string "${name}", so it could not be read`);
  }
  return value;
}

function revisionOf(command: string, row: Row): KosArchiveRevision {
  const num = (name: string): number => {
    const value = row[name];
    if (typeof value !== "number") {
      throw new Error(`${command}: the Archive's answer has no number "${name}", so it could not be read`);
    }
    return value;
  };
  return {
    rev: num("rev"),
    hash: str(command, row, "hash"),
    size: num("size"),
    ut: typeof row.ut === "number" ? row.ut : null,
    by: typeof row.by === "string" ? row.by : null,
    at: num("at"),
  };
}

function parseJsonArray(command: string, fields: KosData, name: string): Row[] {
  const parsed: unknown = JSON.parse(str(command, fields, name));
  if (!Array.isArray(parsed)) {
    throw new Error(`${command}: "${name}" is not a list, so it could not be read`);
  }
  return parsed.filter((e): e is Row => typeof e === "object" && e !== null);
}

/** The SDK rejects a refused command with an error carrying its codes; that becomes a {@link KosArchiveRefusal}. */
function asRefusal(command: string, error: unknown): Error {
  if (typeof error === "object" && error !== null) {
    const errorCode = Reflect.get(error, "errorCode");
    if (typeof errorCode === "string") {
      const reason = Reflect.get(error, "reason");
      return new KosArchiveRefusal(command, errorCode, typeof reason === "string" ? reason : undefined);
    }
  }
  return error instanceof Error ? error : new Error(`${command}: ${String(error)}`);
}

function asCommandResult(ack: unknown): CommandResult | undefined {
  if (typeof ack !== "object" || ack === null || typeof Reflect.get(ack, "success") !== "boolean") {
    return undefined;
  }
  return ack as CommandResult;
}
