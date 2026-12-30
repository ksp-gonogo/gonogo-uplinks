import type { GeneratedCommandArgsMap } from "../__generated__/command-map.js";
import { recordDispatch } from "../test/recordedCommands.js";
/**
 * `KosDataSource.executeScript`'s Uplink cutover, exercised at the
 * `KosDataSource` boundary (not just the underlying `KosUplinkExecutor`,
 * see `dataSources/kosUplinkExecutor.test.ts` for that unit-level coverage).
 * Proves the wiring: `getActiveTelemetryClient()` availability is the
 * only thing that gates dispatch, and there is no telnet fallback when a
 * client is present but the CPU can't be resolved or times out, those
 * still surface as Uplink errors, never a silent drop to telnet.
 */

import { getUplinkHandle } from "@ksp-gonogo/sitrep-sdk";
import {
  createTestTelemetryClient,
  StubTransport,
  setActiveTelemetryClientForTests,
} from "@ksp-gonogo/sitrep-sdk/testing";
import { afterEach, describe, expect, it } from "vitest";
import type { KosProcessorInfo, KosRunResult } from "../__generated__/contract.js";
import { KosDataSource, kosSource } from "./kos.js";

function makeSource() {
  return new KosDataSource({ callTimeoutMs: 500, postAttachDrainDelayMs: 0, cpuWaitMs: 0 });
}

async function waitFor(
  predicate: () => boolean,
  { timeoutMs = 1000 } = {},
): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("waitFor: predicate never became true");
    }
    await new Promise((r) => setTimeout(r, 1));
  }
}

describe("KosDataSource.executeScript: Uplink cutover", () => {
  afterEach(() => {
    setActiveTelemetryClientForTests(undefined);
  });

  it("rejects with a clear 'kOS Uplink not connected' error when no TelemetryClient is active, no telnet fallback", async () => {
    const source = makeSource();
    await expect(
      source.executeScript("datastream", "0:/foo.ks", []),
    ).rejects.toThrow(/kOS Uplink not connected/);
  });

  it("dispatches over kos.run end to end when a TelemetryClient is active", async () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);
    const dispatched: Array<{
      command: string;
      args: GeneratedCommandArgsMap["kos.run"];
    }> = [];
    transport.setCommandHandler((command, args) => {
      recordDispatch<"kos.run">(dispatched, command, args);
      return { success: true };
    });
    const runArgs = () => dispatched.map((c) => c.args);
    setActiveTelemetryClientForTests(client);

    const source = makeSource();
    // kos.processors delivers nothing until something subscribes, and
    // executeScript() is what lazily subscribes (via the shared
    // KosUplinkExecutor): so a cold first call always rejects with "no
    // known CPU". Prime it (swallowed), then publish the CPU list, then
    // issue the real call under test: the same two-step sequence a
    // widget hits right after a fresh reconnect.
    source.executeScript("datastream", "0:/priming.ks", []).catch(() => {});
    transport.emit("kos.processors", [
      {
        coreId: 4,
        tag: "datastream",
        hasBooted: true,
        processorMode: "READY", noRoomAtLaunch: [], missingAtLaunch: [], failedAtLaunch: [],
      },
    ] satisfies KosProcessorInfo[]);

    const pending = source.executeScript("datastream", "0:/foo.ks", [1, "hi"]);

    await waitFor(() => runArgs().length === 1);
    const [first] = runArgs();
    expect(first.coreId).toBe(4);
    expect(first.path).toBe("0:/foo.ks");
    expect(first.args).toEqual([1, "hi"]);

    transport.emit("kos.run.4", {
      coreId: 4,
      requestId: runArgs()[0].requestId,
      fields: { ok: true },
      ended: false,
      logged: 0,
      dropped: 0,
    } satisfies KosRunResult);

    await expect(pending).resolves.toEqual({ ok: true });
  });

  it("still rejects (never falls back to telnet) when the CPU tagname doesn't resolve, even with an active client", async () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);
    setActiveTelemetryClientForTests(client);

    const source = makeSource();
    await expect(
      source.executeScript("unknown-cpu", "0:/foo.ks", []),
    ).rejects.toThrow(/no known CPU with tagname "unknown-cpu"/);
  });
});

describe("kos.ts module: registerUplinkHandle('kos', ...) registration", () => {
  afterEach(() => {
    setActiveTelemetryClientForTests(undefined);
  });

  it("registers the full kosSource instance, not a narrower relay-only object", () => {
    const handle = getUplinkHandle<KosDataSource>("kos");
    expect(handle).toBe(kosSource);
    expect(typeof handle?.executeScript).toBe("function");
  });

  it("delegates the 'executeScript' relay method to the kosSource singleton", async () => {
    const transport = new StubTransport();
    const client = createTestTelemetryClient(transport);
    const dispatched: Array<{
      command: string;
      args: GeneratedCommandArgsMap["kos.run"];
    }> = [];
    transport.setCommandHandler((command, args) => {
      recordDispatch<"kos.run">(dispatched, command, args);
      return { success: true };
    });
    const runArgs = () => dispatched.map((c) => c.args);
    setActiveTelemetryClientForTests(client);
    kosSource.attachTelemetryClient(client);

    const handle = getUplinkHandle<{
      relay: (method: string, args: unknown) => Promise<unknown>;
    }>("kos");
    expect(handle).toBeDefined();

    // The client is attached above, so the snapshot reaches the executor.
    transport.emit("kos.processors", [
      {
        coreId: 7,
        tag: "datastream",
        hasBooted: true,
        processorMode: "READY", noRoomAtLaunch: [], missingAtLaunch: [], failedAtLaunch: [],
      },
    ] satisfies KosProcessorInfo[]);

    const pending = handle?.relay("executeScript", {
      cpu: "datastream",
      script: "0:/foo.ks",
      args: [],
    });

    await new Promise((r) => setTimeout(r, 1));
    const runs = runArgs();
    expect(runs.length).toBeGreaterThan(0);
    const last = runs[runs.length - 1];
    if (!last) throw new Error("expected a dispatched command");
    transport.emit(`kos.run.${last.coreId}`, {
      coreId: last.coreId,
      requestId: last.requestId,
      fields: { ok: true },
      ended: false,
      logged: 0,
      dropped: 0,
    } satisfies KosRunResult);

    await expect(pending).resolves.toEqual({ ok: true });
  });

  it("rejects an unknown relay method", async () => {
    const handle = getUplinkHandle<{
      relay: (method: string, args: unknown) => Promise<unknown>;
    }>("kos");
    await expect(handle?.relay("bogus", {})).rejects.toThrow(
      /unknown method "bogus"/,
    );
  });

  describe("an operator's run is never cut off by a timeout", () => {
    function setUp() {
      const transport = new StubTransport();
      const client = createTestTelemetryClient(transport);
      const sent: Array<{ command: string; args: GeneratedCommandArgsMap["kos.run"] }> = [];
      transport.setCommandHandler((command, args) => {
        recordDispatch<"kos.run">(sent, command, args);
        return { success: true };
      });
      setActiveTelemetryClientForTests(client);
      const source = makeSource();
      source.executeScript("ascent", "0:/priming.ks", []).catch(() => {});
      transport.emit("kos.processors", [
        { coreId: 9, tag: "ascent", hasBooted: true, processorMode: "READY", noRoomAtLaunch: [], missingAtLaunch: [], failedAtLaunch: [] },
      ] satisfies KosProcessorInfo[]);
      return { transport, source, sent };
    }

    it("runText waits past the call timeout and sends no kos.cancel", async () => {
      const { transport, source, sent } = setUp();
      let settled = false;
      const pending = source.runText("ascent", "1:/launch.ks", "PRINT 1.", null).finally(() => {
        settled = true;
      });
      await waitFor(() => sent.some((c) => c.command === "kos.run"));
      await new Promise((r) => setTimeout(r, 700));

      expect(settled).toBe(false);
      expect(sent.map((c) => c.command)).not.toContain("kos.cancel");

      const run = sent.find((c) => c.command === "kos.run");
      transport.emit("kos.run.9", {
        coreId: 9,
        requestId: run?.args.requestId ?? "",
        fields: null,
        error: null,
        ended: true,
        logged: 0,
        dropped: 0,
      } satisfies KosRunResult);
      await expect(pending).resolves.toEqual({});
    });

    it("executeScript with untimed waits past the call timeout and sends no kos.cancel", async () => {
      const { source, sent } = setUp();
      let settled = false;
      source
        .executeScript("ascent", "0:/launch.ks", [], undefined, { untimed: true })
        .catch(() => {})
        .finally(() => {
          settled = true;
        });
      await waitFor(() => sent.some((c) => c.command === "kos.run" && c.args.path === "0:/launch.ks"));
      await new Promise((r) => setTimeout(r, 700));

      expect(settled).toBe(false);
      expect(sent.map((c) => c.command)).not.toContain("kos.cancel");
    });
  });
});
