import { createTestTelemetryClient, StubTransport } from "@ksp-gonogo/sitrep-sdk/testing";
import { describe, expect, it, vi } from "vitest";
import { archiveFileSource, carriesAtLaunch, cpuMissing, cpuTagSource, holdEditorLoadout, loadoutCpu } from "./optionSources.js";

const cpu = (tag: string | null, bootFile: string | null, files: string[], inFlight = false) => ({
  partId: `p-${tag ?? "none"}`,
  part: "KAL9000",
  tag,
  bootFile,
  capacity: 10000,
  files,
  inFlight,
});

function game() {
  const transport = new StubTransport();
  const client = createTestTelemetryClient(transport);
  return { transport, active: () => client };
}

describe("the names a kOS script step offers", () => {
  it("offers the name tags of the craft's CPUs, sorted and once each, and calls back on every change to the CPUs", () => {
    const { transport, active } = game();
    const source = cpuTagSource(active);
    const heard = vi.fn();
    const stop = source.subscribe(heard);

    transport.emit("kos.loadout", [cpu("lander", null, []), cpu("flight", null, []), cpu(null, null, [])]);
    expect(source.read()).toEqual(["flight", "lander"]);
    const first = source.read();

    transport.emit("kos.loadout", [cpu("lander", null, []), cpu("flight", null, [])]);
    expect(source.read()).toBe(first);

    transport.emit("kos.loadout", [cpu("flight", null, []), cpu("probe", null, [])]);
    expect(source.read()).toEqual(["flight", "probe"]);
    expect(heard).toHaveBeenCalledTimes(3);
    stop();
  });

  it("offers every file on the Archive a CPU can run by its path, leaving out folders, dot folders and other files", () => {
    const { transport, active } = game();
    const source = archiveFileSource(active);
    const stop = source.subscribe(() => {});

    transport.emit("kos.archive.files", [
      { path: "lib", isDir: true, size: null, rev: null, hash: null },
      { path: "lib/staging.ks", isDir: false, size: 10, rev: 1, hash: "a" },
      { path: "launch.ks", isDir: false, size: 10, rev: 1, hash: "b" },
      { path: ".git/config.txt", isDir: false, size: 10, rev: 1, hash: "c" },
      { path: "boot/start.ks", isDir: false, size: 10, rev: 1, hash: "d" },
      { path: "lib/ascent.KSM", isDir: false, size: 10, rev: null, hash: "e" },
      { path: "flight.log", isDir: false, size: 10, rev: null, hash: "f" },
      { path: "data/thrust.csv", isDir: false, size: 10, rev: null, hash: "g" },
      { path: "launch.ks.ver", isDir: false, size: 10, rev: null, hash: "h" },
      { path: "notes.txt", isDir: false, size: 10, rev: 1, hash: "i" },
    ]);

    expect(source.read()).toEqual(["boot/start.ks", "launch.ks", "lib/ascent.KSM", "lib/staging.ks"]);
    stop();
  });

  it("takes any file while the Archive has not been read or is empty, never none", () => {
    const { transport, active } = game();
    const source = archiveFileSource(active);
    const stop = source.subscribe(() => {});
    expect(source.read()).toBeUndefined();

    transport.emit("kos.archive.files", []);
    expect(source.read()).toBeUndefined();
    stop();

    expect(archiveFileSource(() => undefined).read()).toBeUndefined();
  });

  it("says whether a CPU carries a file at launch, boot file included, and does not know for a CPU it cannot find", () => {
    const { transport, active } = game();
    const release = holdEditorLoadout(active());
    transport.emit("spaceCenter.scene", { scene: "Editor" });
    transport.emit("kos.loadout", [cpu("flight", "boot/start.ks", ["lib/staging.ks"])]);

    expect(carriesAtLaunch("flight", "lib/staging.ks", active)).toBe(true);
    expect(carriesAtLaunch("flight", "boot/start.ks", active)).toBe(true);
    expect(carriesAtLaunch("flight", "launch.ks", active)).toBe(false);
    expect(carriesAtLaunch("lander", "launch.ks", active)).toBeUndefined();
    expect(carriesAtLaunch("flight", "launch.ks", () => undefined)).toBeUndefined();
    release();
  });

  it("has no names to offer outside the VAB and SPH, or with no game connected, so the input takes any name", () => {
    const { transport, active } = game();
    const source = cpuTagSource(active);
    const stop = source.subscribe(() => {});
    transport.emit("kos.loadout", [cpu("flight", null, [], true)]);
    expect(source.read()).toBeUndefined();
    stop();

    expect(cpuTagSource(() => undefined).read()).toBeUndefined();
  });

  it("leaves the stream once nothing listens", () => {
    const { transport, active } = game();
    const stop = cpuTagSource(active).subscribe(() => {});
    expect(transport.isSubscribed("kos.loadout")).toBe(true);

    stop();

    expect(transport.isSubscribed("kos.loadout")).toBe(false);
  });

  it("keeps the craft's CPUs in the VAB once the step editor's pickers stop listening, so the card still knows them", () => {
    const { transport, active } = game();
    const release = holdEditorLoadout(active());
    transport.emit("spaceCenter.scene", { scene: "Editor" });
    const stop = cpuTagSource(active).subscribe(() => {});
    transport.emit("kos.loadout", [cpu("flight", null, ["lib/staging.ks"])]);

    stop();

    expect(transport.isSubscribed("kos.loadout")).toBe(true);
    expect(carriesAtLaunch("flight", "launch.ks", active)).toBe(false);
    /* The read holds the CPUs itself too, so the screen's own hold going leaves the card knowing them. */
    release();
    expect(transport.isSubscribed("kos.loadout")).toBe(true);
    expect(carriesAtLaunch("flight", "launch.ks", active)).toBe(false);
  });

  it("holds the craft's CPUs only while the game is in the VAB or SPH", () => {
    const { transport, active } = game();
    const release = holdEditorLoadout(active());
    expect(transport.isSubscribed("kos.loadout")).toBe(false);

    transport.emit("spaceCenter.scene", { scene: "Editor" });
    expect(transport.isSubscribed("kos.loadout")).toBe(true);

    transport.emit("spaceCenter.scene", { scene: "Flight" });
    expect(transport.isSubscribed("kos.loadout")).toBe(false);
    release();
  });

  it("does not read the CPUs it still holds from the editor once the game is in flight", () => {
    const { transport, active } = game();
    const stop = active().subscribe("kos.loadout", () => {});
    const release = holdEditorLoadout(active());
    transport.emit("spaceCenter.scene", { scene: "Editor" });
    transport.emit("kos.loadout", [cpu("flight", null, ["lib/staging.ks"])]);
    expect(carriesAtLaunch("flight", "launch.ks", active)).toBe(false);

    transport.emit("spaceCenter.scene", { scene: "Flight" });

    expect(loadoutCpu("flight", active)).toBeUndefined();
    expect(carriesAtLaunch("flight", "launch.ks", active)).toBeUndefined();
    release();
    stop();
  });

  it("says a name tag is missing only for a craft in the VAB or SPH whose CPUs are known", () => {
    const { transport, active } = game();
    const release = holdEditorLoadout(active());
    expect(cpuMissing("flight", active)).toBe(false);

    transport.emit("spaceCenter.scene", { scene: "Editor" });
    expect(cpuMissing("flight", active)).toBe(false);

    transport.emit("kos.loadout", []);
    expect(cpuMissing("flight", active)).toBe(true);
    expect(cpuMissing("", active)).toBe(false);

    transport.emit("kos.loadout", [cpu("flight", null, [])]);
    expect(cpuMissing("flight", active)).toBe(false);
    expect(cpuMissing("lander", active)).toBe(true);

    transport.emit("spaceCenter.scene", { scene: "Flight" });
    expect(cpuMissing("lander", active)).toBe(false);
    release();
  });
});
