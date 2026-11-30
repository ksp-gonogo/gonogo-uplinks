import { getContributionsForSlot, type PlanStepKind } from "@ksp-gonogo/sitrep-sdk";
import { afterEach, describe, expect, it } from "vitest";
import { FakeKosUplink } from "../test/FakeKosUplink.js";
import { holdEditorLoadout } from "./optionSources.js";
import { noCpuText, SCRIPT_STEP, WAIT_SCRIPT_STEP } from "./pilot/kosRun.js";
import { NO_CPU, NOT_CARRIED } from "./steps.js";

/** The step kinds the Flight Plan offers from this Uplink, as its registry hands them over. */
function offered(): PlanStepKind[] {
  return getContributionsForSlot("flight-plan.steps").flatMap(
    (c) => (c as unknown as { compute: () => PlanStepKind[] }).compute(),
  );
}

afterEach(() => FakeKosUplink.uninstall());

describe("the Wait for script step", () => {
  it("names a CPU and a file, picked from the same lists as the kOS script step", () => {
    const wait = offered().find((k) => k.id === WAIT_SCRIPT_STEP);
    const script = offered().find((k) => k.id === SCRIPT_STEP);

    expect(wait?.name).toBe("Wait for script");
    expect(wait?.group).toBe("kOS");
    expect(Object.values(wait?.inputs ?? {}).map((i) => i.label)).toEqual(["CPU", "File"]);
    expect(wait?.inputs.cpu?.optionsSource).toBeDefined();
    expect(wait?.inputs.file?.optionsSource).toBeDefined();
    expect(wait?.inputs.cpu?.faultFor).toBe(script?.inputs.cpu?.faultFor);
    expect(wait?.target?.({ cpu: "flight", file: "node.ks" })).toBe("flight · node.ks");
  });
});

describe("the kOS script step", () => {
  it("takes Parameters only when the file wants them, so a step without them can be saved", () => {
    const script = offered().find((k) => k.id === SCRIPT_STEP);

    expect(script?.inputs.args?.optional).toBe(true);
    expect(script?.inputs.cpu?.optional).toBeUndefined();
    expect(script?.inputs.file?.optional).toBeUndefined();
    expect(script?.target?.({ cpu: "flight", file: "launch.ks" })).toBe("flight · launch.ks");
  });

  it("picks its CPU from the craft's name tags and its file from the whole Archive", () => {
    const fake = FakeKosUplink.install();
    fake.setLoadout([{ partId: "1", part: "KAL9000", tag: "flight", bootFile: null, capacity: 10000, files: ["lib/staging.ks"] }]);
    fake.archive.disk.set("launch.ks", "PRINT 1.\n");
    fake.archive.disk.set("lib/staging.ks", "PRINT 2.\n");
    const script = offered().find((k) => k.id === SCRIPT_STEP);
    const stopCpu = script?.inputs.cpu?.optionsSource?.subscribe(() => {});
    const stopFile = script?.inputs.file?.optionsSource?.subscribe(() => {});
    fake.archive.publishFiles();

    expect(script?.inputs.cpu?.optionsSource?.read()).toEqual(["flight"]);
    expect(script?.inputs.file?.optionsSource?.read()).toEqual(["launch.ks", "lib/staging.ks"]);
    stopCpu?.();
    stopFile?.();
  });

  it("says on its card when the CPU does not carry the file at launch, and says nothing while that is not known", () => {
    const script = offered().find((k) => k.id === SCRIPT_STEP);
    expect(script?.target?.({ cpu: "flight", file: "launch.ks" })).toBe("flight · launch.ks");

    const fake = FakeKosUplink.install();
    fake.setLoadout([{ partId: "1", part: "KAL9000", tag: "flight", bootFile: "boot/start.ks", capacity: 10000, files: ["lib/staging.ks"] }]);

    expect(script?.target?.({ cpu: "flight", file: "launch.ks", args: "80" })).toBe(`flight · launch.ks (80) · ${NOT_CARRIED}`);
    expect(script?.target?.({ cpu: "flight", file: "lib/staging.ks" })).toBe("flight · lib/staging.ks");
    expect(script?.target?.({ cpu: "flight", file: "boot/start.ks" })).toBe("flight · boot/start.ks");
  });

  it("reads the craft's CPUs for its card and fault through a subscription of its own, with nothing else on the screen subscribed", () => {
    const script = offered().find((k) => k.id === SCRIPT_STEP);
    const fake = FakeKosUplink.install();
    const inputs = { cpu: "flight", file: "launch.ks" };
    /* The first read, before the craft is known, says nothing and starts the module's own hold of the Topics it reads. */
    expect(script?.target?.(inputs)).toBe("flight · launch.ks");
    fake.transport.emit("spaceCenter.scene", { scene: "Editor" });
    fake.setLoadout([]);
    expect(script?.target?.(inputs)).toBe(`flight · launch.ks · ${NO_CPU}`);
    expect(script?.inputs.cpu?.faultFor?.(inputs)).toBe(noCpuText("flight"));
    fake.setLoadout([{ partId: "1", part: "KAL9000", tag: "flight", bootFile: null, capacity: 10000, files: [] }]);
    expect(script?.target?.(inputs)).toBe(`flight · launch.ks · ${NOT_CARRIED}`);
  });

  it("says on its card and beside its CPU when the craft in the editor has no CPU of that name, and nothing while the craft is not known", () => {
    const script = offered().find((k) => k.id === SCRIPT_STEP);
    const fake = FakeKosUplink.install();
    const release = holdEditorLoadout(fake.client);
    const inputs = { cpu: "flight", file: "launch.ks" };
    expect(script?.target?.(inputs)).toBe("flight · launch.ks");
    expect(script?.inputs.cpu?.faultFor?.(inputs)).toBeUndefined();

    fake.transport.emit("spaceCenter.scene", { scene: "Editor" });
    fake.setLoadout([]);
    expect(script?.target?.(inputs)).toBe(`flight · launch.ks · ${NO_CPU}`);
    expect(script?.inputs.cpu?.faultFor?.(inputs)).toBe(noCpuText("flight"));

    fake.setLoadout([{ partId: "1", part: "KAL9000", tag: "lander", bootFile: null, capacity: 10000, files: [] }]);
    expect(script?.target?.(inputs)).toBe(`flight · launch.ks · ${NO_CPU}`);
    expect(script?.inputs.cpu?.faultFor?.({ cpu: "lander", file: "launch.ks" })).toBeUndefined();
    release();
  });
});
