import { describe, expect, it } from "vitest";
import { liveControlsStandDown } from "./CameraFeed.js";

describe("liveControlsStandDown", () => {
  it("withholds the live pan and zoom while there is no delay to aim across, listed camera or not", () => {
    expect(liveControlsStandDown("no-path", undefined)).toBe(true);
    expect(liveControlsStandDown("staged", undefined)).toBe(true);
  });

  it("offers them while the controls are live", () => {
    expect(liveControlsStandDown("live", undefined)).toBe(false);
  });
});
