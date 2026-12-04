import { describe, expect, it } from "vitest";
import { kosPilotSettings, kosRelayKey } from "./register.js";

const cpu = (tag: string | null, inFlight = false) => ({ partId: `p-${tag}`, part: "KAL9000", tag, bootFile: null, capacity: 10000, files: [], inFlight });

describe("what the kOS pilot's runs begin with", () => {
  it("names the tags of the craft's CPUs in the VAB or SPH, none for a craft with no CPU", () => {
    expect(kosPilotSettings({ scene: "Editor" }, [cpu("flight"), cpu(null), cpu("lander")])).toEqual({ tags: ["flight", "lander"], files: {} });
    expect(kosPilotSettings({ scene: "Editor" }, [])).toEqual({ tags: [], files: {} });
  });

  it("knows no tags before kOS has said, or outside the VAB and SPH", () => {
    expect(kosPilotSettings({ scene: "Editor" }, undefined)).toEqual({ tags: null, files: {} });
    expect(kosPilotSettings(undefined, [cpu("flight")])).toEqual({ tags: null, files: {} });
    expect(kosPilotSettings({ scene: "Flight" }, [cpu("flight", true)])).toEqual({ tags: null, files: {} });
  });
});

const entry = (path: string, hash: string | null) => ({ path, isDir: false, size: 10, rev: 1, hash });
const carrying = (tag: string, bootFile: string | null, files: string[]) => ({ ...cpu(tag), bootFile, files });

describe("what the kOS pilot's runs know of the scripts the craft carries", () => {
  const editor = { scene: "Editor" };
  const loadout = [carrying("flight", "boot/launch.ks", ["pad/sea-east.ks", "lib/nav.ks"])];

  it("holds the content hash of each file a CPU carries, its boot file included", () => {
    const archive = [entry("boot/launch.ks", "b1"), entry("pad/sea-east.ks", "h1"), entry("lib/nav.ks", "n1")];
    expect(kosPilotSettings(editor, loadout, archive)).toEqual({
      tags: ["flight"],
      files: { "boot/launch.ks": "b1", "pad/sea-east.ks": "h1", "lib/nav.ks": "n1" },
    });
  });

  it("changes when a carried file is saved with other bytes", () => {
    const before = kosPilotSettings(editor, loadout, [entry("pad/sea-east.ks", "h1")]);
    const after = kosPilotSettings(editor, loadout, [entry("pad/sea-east.ks", "h2")]);
    expect(JSON.stringify(after)).not.toBe(JSON.stringify(before));
  });

  it("does not change for a save that kept the bytes, which moves the revision and not the hash", () => {
    const first = kosPilotSettings(editor, loadout, [{ ...entry("pad/sea-east.ks", "h1"), rev: 4 }]);
    const again = kosPilotSettings(editor, loadout, [{ ...entry("pad/sea-east.ks", "h1"), rev: 5 }]);
    expect(JSON.stringify(again)).toBe(JSON.stringify(first));
  });

  it("does not change for a file no CPU carries", () => {
    const first = kosPilotSettings(editor, loadout, [entry("pad/sea-east.ks", "h1"), entry("other.ks", "o1")]);
    const again = kosPilotSettings(editor, loadout, [entry("pad/sea-east.ks", "h1"), entry("other.ks", "o2")]);
    expect(JSON.stringify(again)).toBe(JSON.stringify(first));
  });

  it("marks a carried file the Archive does not list, or has not been heard, as no content", () => {
    expect(kosPilotSettings(editor, loadout, [])).toEqual({ tags: ["flight"], files: { "boot/launch.ks": null, "pad/sea-east.ks": null, "lib/nav.ks": null } });
    expect(kosPilotSettings(editor, loadout, undefined).files).toEqual({ "boot/launch.ks": null, "pad/sea-east.ks": null, "lib/nav.ks": null });
  });
});

describe("the key for what the kOS pilot's relay answers", () => {
  const editor = { scene: "Editor" };
  const loadout = [carrying("flight", "boot/launch.ks", ["pad/sea-east.ks"])];
  const archive = [
    entry("boot/launch.ks", "b1"),
    entry("pad/sea-east.ks", "h1"),
    entry("lib/nav.ks", "n1"),
  ];
  const key = (l: unknown = loadout, a: ReturnType<typeof entry>[] | undefined = archive) => kosRelayKey(editor, l, a);

  it("is the same for the same scripts, whatever order the Archive lists them in or revision they are at", () => {
    const first = key();
    expect(first).not.toBeNull();
    expect(key(loadout, [...archive].reverse())).toBe(first);
    expect(key(loadout, archive.map((e) => ({ ...e, rev: 9 })))).toBe(first);
  });

  it("changes when a script a CPU carries is saved with other bytes", () => {
    expect(key(loadout, [entry("boot/launch.ks", "b1"), entry("pad/sea-east.ks", "h2"), entry("lib/nav.ks", "n1")])).not.toBe(key());
  });

  it("changes when the boot file is saved with other bytes", () => {
    expect(key(loadout, [entry("boot/launch.ks", "b2"), entry("pad/sea-east.ks", "h1"), entry("lib/nav.ks", "n1")])).not.toBe(key());
  });

  it("changes when a file the boot file runs, which no CPU carries, is saved with other bytes", () => {
    expect(key(loadout, [entry("boot/launch.ks", "b1"), entry("pad/sea-east.ks", "h1"), entry("lib/nav.ks", "n2")])).not.toBe(key());
  });

  it("changes when a file is added to the Archive or removed from it", () => {
    expect(key(loadout, [...archive, entry("lib/extra.ks", "e1")])).not.toBe(key());
    expect(key(loadout, archive.slice(0, 2))).not.toBe(key());
  });

  it("changes when the loadout does", () => {
    expect(key([carrying("flight", "boot/launch.ks", [])])).not.toBe(key());
    expect(key([carrying("lander", "boot/launch.ks", ["pad/sea-east.ks"])])).not.toBe(key());
    expect(key([carrying("flight", null, ["pad/sea-east.ks"])])).not.toBe(key());
    expect(key([{ ...carrying("flight", "boot/launch.ks", ["pad/sea-east.ks"]), capacity: 5000 }])).not.toBe(key());
    expect(key([...loadout, carrying("lander", null, [])])).not.toBe(key());
  });

  it("is null for a script whose content cannot be read, so nothing is ever served stale", () => {
    expect(key(loadout, [entry("boot/launch.ks", "b1"), entry("lib/nav.ks", "n1")])).toBeNull();
    expect(key(loadout, [entry("boot/launch.ks", "b1"), entry("pad/sea-east.ks", null)])).toBeNull();
    expect(kosRelayKey(editor, loadout, undefined)).toBeNull();
  });

  it("is null before kOS has said what the craft carries, or outside the VAB and SPH", () => {
    expect(kosRelayKey(editor, undefined, archive)).toBeNull();
    expect(kosRelayKey(undefined, loadout, archive)).toBeNull();
    expect(kosRelayKey({ scene: "Flight" }, loadout, archive)).toBeNull();
  });
});
