import { describe, expect, it } from "vitest";
import { kosPilotSettings } from "./register.js";

const cpu = (tag: string | null, inFlight = false) => ({ partId: `p-${tag}`, part: "KAL9000", tag, bootFile: null, capacity: 10000, files: [], inFlight });

describe("what the kOS pilot's runs begin with", () => {
  it("names the tags of the craft's CPUs in the VAB or SPH, none for a craft with no CPU", () => {
    expect(kosPilotSettings({ scene: "Editor" }, [cpu("flight"), cpu(null), cpu("lander")])).toEqual({ tags: ["flight", "lander"] });
    expect(kosPilotSettings({ scene: "Editor" }, [])).toEqual({ tags: [] });
  });

  it("knows no tags before kOS has said, or outside the VAB and SPH", () => {
    expect(kosPilotSettings({ scene: "Editor" }, undefined)).toEqual({ tags: null });
    expect(kosPilotSettings(undefined, [cpu("flight")])).toEqual({ tags: null });
    expect(kosPilotSettings({ scene: "Flight" }, [cpu("flight", true)])).toEqual({ tags: null });
  });
});
