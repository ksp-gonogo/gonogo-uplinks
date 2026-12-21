import { describe, expect, it } from "vitest";
import {
  drawsStatic,
  type FeedFacts,
  feedFault,
  NO_DECODER_LABEL,
  unreachableLabel,
} from "./feedFault.js";

/** A feed that is playing with nothing wrong; each test changes what it is about. */
const playing: FeedFacts = {
  cannotDelay: false,
  linkLost: false,
  powerLost: false,
  reacquiring: false,
  picture: null,
  status: "connected",
  telemetryHeard: true,
  cameraListed: true,
  cameraLost: false,
  endHeld: false,
  videoArriving: true,
  videoAbsentSeconds: null,
  delaySeconds: 0,
  delayWindowOpen: false,
  clockHeard: true,
  telemetryLateSeconds: 0,
};

const label = (facts: Partial<FeedFacts>) =>
  feedFault({ ...playing, ...facts })?.label ?? null;

describe("feedFault", () => {
  it("reports nothing for a picture that is playing", () => {
    expect(feedFault(playing)).toBeNull();
  });

  it("names the in-game signal for a lost link", () => {
    expect(feedFault({ ...playing, linkLost: true })).toEqual({
      side: "signal",
      label: "SIGNAL: NO LINK",
      tone: "nogo",
    });
  });

  it("names the craft for a camera with no power", () => {
    expect(label({ powerLost: true })).toBe("CRAFT: NO POWER");
  });

  it("names the browser when it cannot delay video, ahead of every other fault", () => {
    expect(label({ cannotDelay: true, linkLost: true, picture: "stalled" })).toBe(
      "BROWSER: CANNOT DELAY VIDEO",
    );
  });

  it("puts a lost link ahead of a network fault", () => {
    expect(label({ linkLost: true, status: "reconnecting", picture: "none" })).toBe(
      "SIGNAL: NO LINK",
    );
  });

  it("names the real network for each state of the camera connection", () => {
    expect(label({ picture: "none", status: "disconnected" })).toBe("NETWORK: CONNECTING");
    expect(label({ picture: "none", status: "reconnecting" })).toBe("NETWORK: RECONNECTING");
    expect(label({ picture: "stalled", status: "error" })).toBe("NETWORK: CONNECTION FAILED");
  });

  it("reports late telemetry over a playing picture from two seconds behind", () => {
    expect(label({ telemetryLateSeconds: 1 })).toBeNull();
    expect(label({ telemetryLateSeconds: 2 })).toBe("NETWORK: TELEMETRY 2s LATE");
    expect(label({ telemetryLateSeconds: 600 })).toBe("NETWORK: TELEMETRY 10min LATE");
  });

  it("reports no late telemetry when the lateness cannot be measured", () => {
    expect(label({ telemetryLateSeconds: null })).toBeNull();
  });

  it("names the network for a listed camera whose craft telemetry has not been heard", () => {
    expect(label({ telemetryHeard: false })).toBe("NETWORK: NO TELEMETRY");
    expect(label({ telemetryHeard: false, picture: "none" })).toBe("NETWORK: NO TELEMETRY");
  });

  it("names Kerbcast for a listed camera with no video bound", () => {
    expect(label({ picture: "none" })).toBe("KERBCAST: NO VIDEO");
  });

  it("names no side for a camera Kerbcast does not list", () => {
    expect(feedFault({ ...playing, picture: "none", cameraListed: false })).toEqual({
      side: "camera",
      label: "NO CAMERA",
      tone: "info",
    });
  });

  it("names Kerbcast when video stops and its clock is still heard", () => {
    expect(label({ picture: "stalled", videoArriving: false, videoAbsentSeconds: 0 })).toBe(
      "KERBCAST: NOT SENDING VIDEO",
    );
  });

  it("names the network when video and Kerbcast's clock both stop", () => {
    expect(
      label({
        picture: "stalled",
        videoArriving: false,
        videoAbsentSeconds: 0,
        clockHeard: false,
      }),
    ).toBe("NETWORK: NOTHING FROM KERBCAST");
  });

  it("does not report stopped video until it has been absent for the signal delay", () => {
    const stopped = { picture: "stalled", videoArriving: false, delaySeconds: 30 } as const;
    expect(label({ ...stopped, videoAbsentSeconds: 29 })).toBe("VIDEO STALLED");
    expect(label({ ...stopped, videoAbsentSeconds: null })).toBe("VIDEO STALLED");
    expect(label({ ...stopped, videoAbsentSeconds: 30 })).toBe("KERBCAST: NOT SENDING VIDEO");
  });

  it("reports late telemetry for a stopped picture whose video still arrives", () => {
    expect(label({ picture: "stalled", telemetryLateSeconds: 6 })).toBe(
      "NETWORK: TELEMETRY 6s LATE",
    );
  });

  it("names the signal for a picture that has not arrived yet within the first signal delay of the link", () => {
    expect(
      feedFault({ ...playing, picture: "stalled", delaySeconds: 500, delayWindowOpen: true }),
    ).toEqual({ side: "signal", label: "NO SIGNAL", tone: "nogo" });
    expect(
      drawsStatic(
        feedFault({ ...playing, picture: "stalled", delaySeconds: 500, delayWindowOpen: true }),
      ),
    ).toBe(true);
  });

  it("names the network for a picture that stops after the first signal delay of the link has passed", () => {
    expect(label({ picture: "stalled", delaySeconds: 500, delayWindowOpen: false })).toBe(
      "VIDEO STALLED",
    );
  });

  it("names no side for a stopped picture whose video cannot be measured", () => {
    expect(label({ picture: "stalled", videoArriving: null })).toBe("FEED STALLED");
  });

  it("names the network for a stalled picture that Kerbcast's connection and video counters still report as live", () => {
    const hostOffline = {
      picture: "stalled",
      status: "connected",
      videoArriving: true,
      videoAbsentSeconds: null,
      clockHeard: true,
      telemetryLateSeconds: null,
      delaySeconds: 0,
    } as const;
    expect(feedFault({ ...playing, ...hostOffline })).toEqual({
      side: "network",
      label: "VIDEO STALLED",
      tone: "warn",
    });
    expect(drawsStatic(feedFault({ ...playing, ...hostOffline }))).toBe(false);
  });

  it("reports a camera being bound again", () => {
    expect(label({ reacquiring: true, picture: "none" })).toBe("RE-ACQUIRING CAMERA");
  });
});

describe("the labels of a feed with no camera to show", () => {
  it("names the network and the address Kerbcast was tried at", () => {
    expect(unreachableLabel("deck.local:8088")).toBe(
      "NETWORK: KERBCAST UNREACHABLE AT deck.local:8088",
    );
  });

  it("names the browser for a missing decoder", () => {
    expect(NO_DECODER_LABEL).toBe("BROWSER: NO H.264 DECODER");
  });
});

describe("drawsStatic", () => {
  const draws = (facts: Partial<FeedFacts>) => drawsStatic(feedFault({ ...playing, ...facts }));

  it("draws static for each cause inside the game", () => {
    expect(draws({ linkLost: true })).toBe(true);
    expect(draws({ powerLost: true })).toBe(true);
    expect(draws({ linkLost: true, picture: "stalled", videoArriving: true })).toBe(true);
    expect(draws({ linkLost: true, picture: "none" })).toBe(true);
  });

  it("leaves the last picture still for each cause outside the game", () => {
    const stopped = { picture: "stalled", videoArriving: false, videoAbsentSeconds: 0 } as const;
    expect(draws({ picture: "stalled", telemetryLateSeconds: 6 })).toBe(false);
    expect(draws({ telemetryHeard: false })).toBe(false);
    expect(draws({ picture: "none", status: "disconnected" })).toBe(false);
    expect(draws({ picture: "none", status: "reconnecting" })).toBe(false);
    expect(draws({ picture: "stalled", status: "error" })).toBe(false);
    expect(draws({ picture: "none" })).toBe(false);
    expect(draws(stopped)).toBe(false);
    expect(draws({ ...stopped, clockHeard: false })).toBe(false);
    expect(draws({ picture: "stalled", videoArriving: null })).toBe(false);
    expect(draws({ picture: "stalled" })).toBe(false);
    expect(draws({ picture: "stalled", delaySeconds: 500 })).toBe(false);
    expect(draws({ cannotDelay: true })).toBe(false);
  });

  it("draws nothing for a picture that is playing", () => {
    expect(draws({})).toBe(false);
  });

  describe("a camera that has ended", () => {
    it("reads no signal once the delay has shown the camera lost", () => {
      const fault = feedFault({ ...playing, cameraLost: true, picture: "none" });
      expect(fault).toEqual({ side: "signal", label: "NO SIGNAL", tone: "nogo" });
      expect(drawsStatic(fault)).toBe(true);
    });

    it("says nothing of an end that is still held while the picture plays", () => {
      expect(label({ endHeld: true })).toBeNull();
    });

    it("keeps the label of a stopped picture unchanged until the delay has passed the moment video stopped", () => {
      const stopped = {
        picture: "stalled" as const,
        videoArriving: false,
        delaySeconds: 1200,
      };
      const before = label({ ...stopped, videoAbsentSeconds: 1199 });
      expect(label({ ...stopped, videoAbsentSeconds: 1199, endHeld: true })).toBe(
        before,
      );
      expect(label({ ...stopped, videoAbsentSeconds: 1200, endHeld: true })).toBe(
        "NO SIGNAL",
      );
    });
  });
});
