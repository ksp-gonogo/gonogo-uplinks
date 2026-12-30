import { value } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import type { KosCpuScripts, KosLoadoutCpu, KosProcessorInfo } from "../__generated__/contract.js";
import { bootStep } from "./pinned.js";

const CPU: KosLoadoutCpu = {
  partId: "1",
  part: "CX-4181",
  tag: "tester",
  bootFile: "boot/launch.ks",
  capacity: 10_000,
  files: [],
  inFlight: true,
};

const FLYING: KosProcessorInfo = {
  coreId: 7,
  tag: "tester",
  hasBooted: true,
  processorMode: "READY",
  noRoomAtLaunch: [],
  missingAtLaunch: [],
  failedAtLaunch: [],
};

const row = (activity: string | null, script: string | null = null): KosCpuScripts => ({
  coreId: 7,
  activity,
  script,
  recent: [],
});

const running = (scripts: KosCpuScripts[] | undefined, processors: KosProcessorInfo[] | null = [FLYING]) =>
  (bootStep([CPU], { processors: processors ?? undefined, scripts })[0] as { running?: boolean | null }).running;

describe("whether the boot file is still running", () => {
  it("is running while its CPU runs or waits in that file", () => {
    expect(running([row("running", "1:/boot/launch.ks")])).toBe(true);
    expect(running([row("waiting", "0:/launch.ks")])).toBe(true);
  });

  it("has ended once its CPU is idle, or runs another program", () => {
    expect(running([row("idle")])).toBe(false);
    expect(running([row("running", "0:/circularise.ks")])).toBe(false);
  });

  it("has ended once its CPU is no longer aboard", () => {
    expect(running([], [{ ...FLYING, coreId: 9, tag: "other" }])).toBe(false);
  });

  it("is not known while the CPU cannot be read", () => {
    expect(running(undefined)).toBeNull();
    expect(running([row("idle")], null)).toBeNull();
    expect(running([row(null)])).toBeNull();
    expect(running([])).toBeNull();
    expect(running([row("running")])).toBeNull();
    expect(running([row("idle")], [{ ...FLYING, hasBooted: false }])).toBeNull();
  });

  it("says nothing of a craft still being built", () => {
    expect(bootStep([{ ...CPU, inFlight: false }])[0]).not.toHaveProperty("running");
  });

  it("is running while any of several boot files is", () => {
    const second = { ...CPU, partId: "2", tag: "second", bootFile: "guide.ks" };
    const [step] = bootStep([CPU, second], {
      processors: [FLYING, { ...FLYING, coreId: 8, tag: "second" }],
      scripts: [row("idle"), { ...row("running", "1:/guide.ks"), coreId: 8 }],
    });
    expect((step as { running?: boolean | null }).running).toBe(true);
  });
});

describe("whether the boot file failed", () => {
  const end = (script: string | null, how: string, at: number, errorFile: string | null = null) => ({
    script,
    how,
    at: value("ut", at),
    errorFile,
    line: null,
    message: null,
  });
  const failed = (row: KosCpuScripts) =>
    (bootStep([CPU], { processors: [FLYING], scripts: [row] })[0] as { failed?: boolean }).failed;

  it("failed when the last run of the file ended on an error", () => {
    expect(failed({ ...row("idle"), recent: [end("1:/boot/launch.ks", "error", 20)] })).toBe(true);
    expect(
      failed({
        ...row("running", "0:/other.ks"),
        recent: [end("0:/other.ks", "ended", 30), end("1:/boot/launch.ks", "error", 20)],
      }),
    ).toBe(true);
  });

  it("failed when kOS stopped it before naming the program, on an error in the file", () => {
    expect(failed({ ...row("idle"), recent: [end(null, "error", 20, "1:/boot/launch.ks")] })).toBe(true);
  });

  it("did not fail when it ended, lost power, or another script made the error", () => {
    expect(failed({ ...row("idle"), recent: [end("1:/boot/launch.ks", "ended", 20)] })).toBe(false);
    expect(failed({ ...row("idle"), recent: [end("1:/boot/launch.ks", "poweredOff", 20)] })).toBe(false);
    expect(failed({ ...row("idle"), recent: [end("0:/other.ks", "error", 20)] })).toBe(false);
    expect(failed(row("idle"))).toBe(false);
  });

  it("did not fail once it runs again, or a later run ended without an error", () => {
    const crash = end("1:/boot/launch.ks", "error", 20);
    expect(failed({ ...row("running", "1:/boot/launch.ks"), recent: [crash] })).toBe(false);
    expect(failed({ ...row("idle"), recent: [end("1:/boot/launch.ks", "ended", 40), crash] })).toBe(false);
  });

  it("failed when one of several boot files did, though another still runs", () => {
    const second = { ...CPU, partId: "2", tag: "second", bootFile: "guide.ks" };
    const [step] = bootStep([CPU, second], {
      processors: [FLYING, { ...FLYING, coreId: 8, tag: "second" }],
      scripts: [
        { ...row("idle"), recent: [end("1:/boot/launch.ks", "error", 20)] },
        { ...row("running", "1:/guide.ks"), coreId: 8 },
      ],
    });
    expect(step).toMatchObject({ failed: true, running: true });
  });
});
