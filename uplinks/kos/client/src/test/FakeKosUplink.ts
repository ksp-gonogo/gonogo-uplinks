/**
 * FakeKosUplink: a fake `kos.run` Uplink responder, so `executeScript` and CPU
 * discovery coverage exercises the real dispatch → correlate → resolve
 * pipeline over a real `StubTransport` + `TelemetryClient`.
 *
 * Usage:
 *   const fake = FakeKosUplink.install();
 *   fake.setCpus([{ number: 1, tagname: "datastream" }]);
 *   fake.registerScript("0:/deltav.ks", (inv) => ({ fields: { dv: inv.args[0] } }));
 *   // ... run code under test that calls KosDataSource.executeScript ...
 *   FakeKosUplink.uninstall();
 *
 * What it handles:
 *   - `kos.processors`: publishes the coreId/tag list `setCpus()` is given.
 *     Subscribed eagerly on construction (a dummy listener) so it stays
 *     flowing: `KosUplinkExecutor`'s own lazy subscribe then replays the
 *     current list synchronously instead of racing an empty cache.
 *   - `kos.run`: looks up the handler registered for the run's path and
 *     answers with what it returns, as the mod would: `fields` for a script
 *     that called `ADDONS:GONOGO:RETURN`, `error` for one kOS stopped on an
 *     error, `ended` for one that finished without returning anything. A path
 *     with no handler is refused with `kos.scriptNotFound`, as the mod refuses
 *     a path with no script behind it.
 */

import type { CommandResult } from "@ksp-gonogo/sitrep-sdk";
import {
  createTestTelemetryClient,
  StubTransport,
  setActiveTelemetryClientForTests,
} from "@ksp-gonogo/sitrep-sdk/testing";
import type {
  KosLogEntry,
  KosProcessorInfo,
  KosRunResult,
  KosLoadoutCpu,
  KosTraceFrame,
} from "../__generated__/contract.js";
import type { KosData, KosScriptArg } from "../shared/kos-data.js";
import { FakeKosArchive, hashOf } from "./FakeKosArchive.js";
import { FakeKosDoc } from "./FakeKosDoc.js";

export interface FakeKosCpu {
  /** Used as the coreId on the kos.processors wire shape. */
  number: number;
  /** `null` for a CPU with no name tag. */
  tagname: string | null;
  part?: string;
  noRoomAtLaunch?: string[];
  missingAtLaunch?: string[];
  failedAtLaunch?: string[];
}

export interface FakeKosInvocation {
  script: string;
  args: KosScriptArg[];
  copyToLocal: boolean;
  cpu: { coreId: number; tagname: string | null };
}

/** What a fake script does: hand back fields, stop on an error, or finish with nothing. */
export type FakeKosOutcome =
  | { fields: KosData }
  | { error: string; trace?: KosTraceFrame[] }
  | { ended: true };

/** What a fake script can do while it runs: hand a value to `ADDONS:GONOGO:LOG`. */
export interface FakeKosRunContext {
  log(value: unknown): void;
  /** Counts a call the mod's rate cap would have dropped, so the result reports it. */
  drop(count?: number): void;
}

export type FakeKosScriptHandler = (
  invocation: FakeKosInvocation,
  run: FakeKosRunContext,
) => FakeKosOutcome | Promise<FakeKosOutcome>;

export class FakeKosUplink {
  private static active: FakeKosUplink | null = null;

  static install(): FakeKosUplink {
    if (FakeKosUplink.active) {
      throw new Error(
        "FakeKosUplink is already installed. Call uninstall() first.",
      );
    }
    const instance = new FakeKosUplink();
    FakeKosUplink.active = instance;
    return instance;
  }

  static uninstall(): void {
    setActiveTelemetryClientForTests(undefined);
    FakeKosUplink.active = null;
  }

  readonly transport = new StubTransport();
  readonly client = createTestTelemetryClient(this.transport);
  /** The Archive the `kos.archive.*` commands reach. */
  readonly archive = new FakeKosArchive(this.transport);
  /** Milliseconds a CPU's answer takes to come back: a command's crossing to the craft and its reply's back. */
  latencyMs = 0;
  /** Makes `kos.files.hashes` refused, as a CPU that cannot list its drive. */
  refuseHashes = false;
  /** Drive paths listed with no hash, as the mod lists a file larger than a file command carries. */
  readonly unhashed = new Set<string>();
  /** Each CPU's own drive (`1:`), by coreId: path to text. */
  readonly drives = new Map<number, Map<string, string>>();
  /** The shared-text authority the `kos.doc.*` commands reach. */
  readonly docs = new FakeKosDoc(this.transport, this.archive);

  private cpuTagByCoreId = new Map<number, string | null>();
  private readonly scripts = new Map<string, FakeKosScriptHandler>();
  private readonly invocationLog: FakeKosInvocation[] = [];

  private constructor() {
    // Dummy always-on subscriber: see the class doc comment above.
    this.client.subscribe("kos.processors", () => {});
    this.client.subscribe("kos.loadout", () => {});
    this.client.subscribe("spaceCenter.scene", () => {});
    this.transport.setCommandHandler((command, args) =>
      this.handleCommand(command, args),
    );
    setActiveTelemetryClientForTests(this.client);
    this.setCpus([{ number: 1, tagname: "datastream" }]);
  }

  setCpus(cpus: FakeKosCpu[]): void {
    this.cpuTagByCoreId = new Map(cpus.map((c) => [c.number, c.tagname]));
    this.transport.emit(
      "kos.processors",
      cpus.map(
        (c): KosProcessorInfo => ({
          coreId: c.number,
          tag: c.tagname,
          hasBooted: true,
          processorMode: "READY",
          partName: c.part,
          noRoomAtLaunch: c.noRoomAtLaunch ?? [],
          missingAtLaunch: c.missingAtLaunch ?? [],
          failedAtLaunch: c.failedAtLaunch ?? [],
        }),
      ),
    );
  }

  /** The kOS CPUs of a craft being built in the VAB or flying, as `kos.loadout` sends them; empty in every other scene. */
  loadout: KosLoadoutCpu[] = [];

  /**
   * Puts a craft in the VAB with these CPUs, or in flight where they are all
   * marked `inFlight`, publishing the scene to match. No CPUs leaves the scene
   * as it was.
   */
  setLoadout(cpus: (Omit<KosLoadoutCpu, "inFlight"> & { inFlight?: boolean })[]): void {
    this.loadout = cpus.map((c) => ({ ...c, files: [...c.files], inFlight: c.inFlight ?? false }));
    if (this.loadout.length > 0)
      this.transport.emit("spaceCenter.scene", { scene: this.loadout.every((c) => c.inFlight) ? "Flight" : "Editor" });
    this.transport.emit("kos.loadout", this.loadout);
  }

  /** Accepts `kos.loadout.*` commands without publishing their effect yet, as one whose result is still on its way. */
  holdLoadout = false;
  /** Refuses `kos.loadout.*` commands. */
  refuseLoadout = false;

  private handleLoadout(command: string, args: Record<string, unknown>): CommandResult {
    if (this.refuseLoadout) return { success: false, errorCode: "wrongState", reason: "kos.notInEditor" };
    if (this.holdLoadout) return { success: true };
    const building = this.loadout.filter((c) => !c.inFlight);
    const cpu = building.find((c) => c.partId === args.partId);
    if (building.length === 0) return { success: false, errorCode: "wrongState", reason: "kos.notInEditor" };
    if (!cpu) return { success: false, errorCode: "notFound", reason: "kos.partNotFound" };
    if (command === "kos.loadout.file" && typeof args.path === "string") {
      cpu.files = cpu.files.filter((f) => f !== args.path);
      if (args.on === true) cpu.files.push(args.path);
    } else if (command === "kos.loadout.tag") {
      cpu.tag = typeof args.tag === "string" && args.tag.trim() !== "" ? args.tag.trim() : null;
    } else if (command === "kos.loadout.boot") {
      const path = typeof args.path === "string" ? args.path : null;
      cpu.bootFile = path;
    }
    this.setLoadout(this.loadout);
    return { success: true };
  }

  registerScript(path: string, handler: FakeKosScriptHandler): void {
    this.scripts.set(path, handler);
  }

  /** Invocations seen across all dispatches, in order. */
  invocations(): FakeKosInvocation[] {
    return [...this.invocationLog];
  }

  private handleCommand(command: string, rawArgs: unknown): CommandResult {
    if (command.startsWith("kos.doc.")) {
      return this.docs.handle(command, (rawArgs ?? {}) as Record<string, unknown>);
    }
    if (command.startsWith("kos.archive.")) {
      return this.archive.handle(command, (rawArgs ?? {}) as Record<string, unknown>);
    }
    if (command.startsWith("kos.loadout.")) return this.handleLoadout(command, (rawArgs ?? {}) as Record<string, unknown>);
    if (command.startsWith("kos.files.")) return this.handleFile(command, (rawArgs ?? {}) as Record<string, unknown>);
    if (command !== "kos.run") return { success: true };
    const run = asRunArgs(rawArgs);
    if (!run) return { success: false, errorCode: "notFound" };
    const { coreId, requestId, path } = run;
    const invocation: FakeKosInvocation = {
      script: path,
      args: run.args,
      copyToLocal: run.copyToLocal === true,
      cpu: { coreId, tagname: this.cpuTagByCoreId.get(coreId) ?? null },
    };
    this.invocationLog.push(invocation);

    const text = (rawArgs as { text?: unknown }).text;
    if (typeof text === "string") {
      if (!path.startsWith("1:/")) return { success: false, errorCode: "range", reason: "kos.badPath" };
      // A run loses nothing where its file is gone or already holds its text, so there is nothing to compare.
      const there = this.driveOf(coreId).get(path.slice(3));
      if (there !== undefined && there !== text) {
        const refused = this.compareRefusal(coreId, path.slice(3), Reflect.get(rawArgs as object, "expectedHash"));
        if (refused) return refused;
      }
      this.driveOf(coreId).set(path.slice(3), text);
    }
    const handler = this.scripts.get(path);
    if (!handler) {
      return { success: false, errorCode: "notFound", reason: "kos.scriptNotFound" };
    }
    let logged = 0;
    let dropped = 0;
    const context: FakeKosRunContext = {
      log: (value) => {
        this.transport.emit(`kos.log.${coreId}`, {
          coreId,
          requestId,
          seq: logged++,
          value,
        } satisfies KosLogEntry);
      },
      drop: (count = 1) => {
        dropped += count;
      },
    };
    void Promise.resolve(handler(invocation, context)).then((outcome) => {
      setTimeout(() => this.respond(coreId, requestId, outcome, logged, dropped), this.latencyMs);
    });
    return { success: true };
  }

  driveOf(coreId: number): Map<string, string> {
    let drive = this.drives.get(coreId);
    if (!drive) {
      drive = new Map();
      this.drives.set(coreId, drive);
    }
    return drive;
  }

  /** The mod's compare-and-set for text saved on a CPU's drive: no hash means a new file, and a hash must be the file's own. */
  private compareRefusal(coreId: number, path: string, expectedHash: unknown): CommandResult | null {
    const current = this.driveOf(coreId).get(path);
    if (typeof expectedHash !== "string") {
      return current === undefined ? null : { success: false, errorCode: "wrongState", reason: "kos.fileExists" };
    }
    return current !== undefined && hashOf(current) === expectedHash
      ? null
      : { success: false, errorCode: "wrongState", reason: "kos.fileChanged" };
  }

  /** The `kos.files.*` commands against a CPU's own drive, answered on `kos.run.<coreId>` as the mod answers them. */
  private handleFile(command: string, args: Record<string, unknown>): CommandResult {
    const coreId = Number(args.coreId);
    const requestId = String(args.requestId ?? "");
    const path = String(args.path ?? "");
    const drive = this.driveOf(coreId);
    const answer = (fields: KosData) =>
      setTimeout(() => this.respondFields(coreId, requestId, fields), this.latencyMs);
    switch (command) {
      case "kos.files.hashes":
        if (this.refuseHashes) return { success: false, errorCode: "wrongState", reason: "kos.noLink" };
        answer({
          op: "hashes",
          volume: "1:",
          files: JSON.stringify([...drive].map(([p, t]) => ({ path: p, size: t.length, hash: this.unhashed.has(p) ? null : hashOf(t) }))),
        });
        return { success: true };
      case "kos.files.read": {
        const t = drive.get(path);
        if (t === undefined) return { success: false, errorCode: "notFound", reason: "kos.fileNotFound" };
        answer({ op: "read", volume: "1:", path, text: t, hash: hashOf(t), size: t.length });
        return { success: true };
      }
      case "kos.files.write": {
        const refused = this.compareRefusal(coreId, path, args.expectedHash);
        if (refused) return refused;
        const t = String(args.text ?? "");
        drive.set(path, t);
        answer({ op: "write", volume: "1:", path, hash: hashOf(t), size: t.length });
        return { success: true };
      }
      case "kos.files.delete": {
        const current = drive.get(path);
        if (current === undefined || hashOf(current) !== args.expectedHash) return { success: false, errorCode: "wrongState", reason: "kos.fileChanged" };
        drive.delete(path);
        answer({ op: "delete", volume: "1:", path });
        return { success: true };
      }
      default:
        return { success: true };
    }
  }

  private respondFields(coreId: number, requestId: string, fields: KosData): void {
    this.transport.emit(`kos.run.${coreId}`, {
      coreId,
      requestId,
      fields,
      error: null,
      ended: false,
      logged: 0,
      dropped: 0,
    } satisfies KosRunResult);
  }

  private respond(
    coreId: number,
    requestId: string,
    outcome: FakeKosOutcome,
    logged = 0,
    dropped = 0,
  ): void {
    this.transport.emit(`kos.run.${coreId}`, {
      coreId,
      requestId,
      fields: "fields" in outcome ? outcome.fields : null,
      error: "error" in outcome ? outcome.error : null,
      ...("error" in outcome && outcome.trace ? { trace: outcome.trace } : {}),
      ended: "ended" in outcome,
      logged,
      dropped,
    } satisfies KosRunResult);
  }
}

/**
 * The `kos.run` args a dispatch carried, and `null` when the fields this
 * fake answers on are not all there: a run it cannot correlate is refused
 * rather than answered against undefined.
 */
function asRunArgs(rawArgs: unknown): {
  coreId: number;
  requestId: string;
  path: string;
  args: KosScriptArg[];
  copyToLocal?: boolean;
} | null {
  if (
    typeof rawArgs !== "object" ||
    rawArgs === null ||
    typeof Reflect.get(rawArgs, "coreId") !== "number" ||
    typeof Reflect.get(rawArgs, "requestId") !== "string" ||
    typeof Reflect.get(rawArgs, "path") !== "string" ||
    !Array.isArray(Reflect.get(rawArgs, "args"))
  ) {
    return null;
  }
  return rawArgs as {
    coreId: number;
    requestId: string;
    path: string;
    args: KosScriptArg[];
    copyToLocal?: boolean;
  };
}
