import { describe, expect, it } from "vitest";
import { kosPilotSettings } from "./register.js";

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
