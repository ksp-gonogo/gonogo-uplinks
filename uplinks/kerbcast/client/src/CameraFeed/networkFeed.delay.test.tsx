import { CameraKind } from "@ksp-gonogo/kerbcast";
import {
  type ClockFormulaSnapshot,
  computeConfirmedEdgeUt,
  value,
} from "@ksp-gonogo/sitrep-sdk";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { type CameraLink, resolveCameraLink } from "./cameraLink.js";
import { type SiteRun, SiteRuns } from "../siteRuns.js";
import { useGroundCameraClock } from "./groundFeedClock.js";
import { delayToHome, releaseBySite, releaseViaHome } from "./networkRelease.js";

const HOME = "ground:KSC";
const FAR = "ground:Duna Base";
const MEMBER = "vessel:22222222-2222-2222-2222-222222222222";

const CRAFT: CameraLink = {
  connected: true,
  signalStrength: value("ratio", 1),
  oneWay: value("s", 1),
};

const roster = [
  { id: HOME, isHome: true },
  { id: FAR, isHome: false },
  { id: MEMBER, isHome: false },
] as never;

const separation = {
  pairs: [
    { from: HOME, to: MEMBER, oneWaySeconds: value("s", 60) },
    { from: MEMBER, to: HOME, oneWaySeconds: value("s", 60) },
    { from: FAR, to: MEMBER, oneWaySeconds: value("s", 300) },
    { from: HOME, to: FAR, oneWaySeconds: value("s", 240) },
    { from: FAR, to: HOME, oneWaySeconds: value("s", 240) },
  ],
} as never;

const FAR_DELAY = 240;
const NEAR_CRAFT = 5;
const FAR_CRAFT = 60;

const SITES = [
  { siteKey: "vessel:202", centre: MEMBER, delaySeconds: value("s", FAR_CRAFT) },
  { siteKey: "vessel:303", centre: "vessel:33333333-3333-3333-3333-333333333333", delaySeconds: value("s", NEAR_CRAFT) },
] as never;

/* Kerbcast names a craft's site by its persistentId, never by the roster's guid. */
const network = (stationId: string) =>
  ({
    kind: CameraKind.Command,
    flightId: 0xffff0003,
    commandCentre: { stationId, network: { state: "ok", vantages: [] } },
  }) as never;
const onAirFromMember = network("ground:vessel:202");

const oneWayFrom = (centre: string, camera = onAirFromMember) =>
  resolveCameraLink(camera, CRAFT, roster, separation, centre, SITES).oneWay?.magnitude;

describe("a camera network's picture given by a craft", () => {
  it("is held at home for the craft's own delay", () => {
    expect(oneWayFrom(HOME)).toBe(FAR_CRAFT);
  });

  it("is held at another centre for the way from home to it as well", () => {
    expect(oneWayFrom(FAR)).toBe(FAR_CRAFT + FAR_DELAY);
    expect(oneWayFrom(MEMBER)).toBe(FAR_CRAFT + 60);
  });

  it("is held for a ground member's own way home first, wherever it is watched from", () => {
    expect(oneWayFrom(FAR, network("ground:KSC"))).toBe(FAR_DELAY);
    expect(oneWayFrom(FAR, network("ground:Duna Base"))).toBe(FAR_DELAY * 2);
  });

  it("reaches a pilot over the route the game has their craft on, not the quickest one planned", () => {
    const centre = "vessel:33333333-3333-3333-3333-333333333333";
    const near = {
      pairs: [
        { from: HOME, to: centre, oneWaySeconds: value("s", 2) },
        { from: centre, to: HOME, oneWaySeconds: value("s", 2) },
      ],
    } as never;
    const from = (pairs: never) => resolveCameraLink(onAirFromMember, CRAFT, roster, pairs, centre, SITES);

    expect(from(near).oneWay?.magnitude).toBe(FAR_CRAFT + NEAR_CRAFT);
    expect(from({ pairs: [] } as never).connected).toBe(false);

    const unknown = resolveCameraLink(onAirFromMember, CRAFT, roster, near, centre, [
      (SITES as unknown as object[])[0],
      { siteKey: "vessel:303", centre, delaySeconds: null },
    ] as never);
    expect(unknown.connected).toBeUndefined();
    expect(unknown.oneWay).toBeUndefined();
  });

  it("claims nothing while nothing says which centre is home", () => {
    const link = resolveCameraLink(onAirFromMember, CRAFT, [{ id: FAR, isHome: false }] as never, separation, FAR, SITES);

    expect(link.oneWay).toBeUndefined();
  });

  it("is out of reach of a centre no path joins to home", () => {
    const link = resolveCameraLink(onAirFromMember, CRAFT, roster, { pairs: [] } as never, FAR, SITES);

    expect(link.connected).toBe(false);
    expect(link.oneWay).toBeNull();
  });
});

describe("a pilot's own camera, on a craft that is a member of a network", () => {
  it("keeps the link of the craft they are aboard and no clock of its own", () => {
    const aboard: CameraLink = { ...CRAFT, oneWay: value("s", 0) };
    const own = { kind: CameraKind.Part, flightId: 42 } as never;

    expect(resolveCameraLink(own, aboard, roster, separation, MEMBER, SITES)).toBe(aboard);
    const { result } = renderHook(() => useGroundCameraClock(viewAt(() => 1000), 0, false));
    expect(result.current).toBeUndefined();
  });
});

const viewAt = (now: () => number) => ({
  confirmedEdgeUt: now,
  utNowEstimate: now,
  onFrame: () => () => {},
  snapshot: (): ClockFormulaSnapshot => ({
    epoch: 1,
    anchorWall: now(),
    anchorUt: now(),
    maxSampleUt: now(),
    delaySeconds: 0,
    warpRate: 1,
    slackSeconds: 0,
  }),
});

describe("a camera network cutting between members", () => {
  const CUT = 1000;
  const mount = (runs: SiteRun[]) => {
    const clock = { now: CUT };
    const { result } = renderHook(() =>
      useGroundCameraClock(viewAt(() => clock.now), 0, true, (nowUt) =>
        releaseBySite(runs, nowUt, (key) => delayToHome(key, roster, separation, SITES)),
      ),
    );
    return (now: number) => {
      clock.now = now;
      const edge = result.current?.confirmedEdgeUt() ?? Number.NaN;
      /* The delay worker follows the copied clock, so it must let out the same frames. */
      expect(
        computeConfirmedEdgeUt(result.current?.snapshot() as ClockFormulaSnapshot, now),
      ).toBeCloseTo(edge, 6);
      return edge;
    };
  };

  it("lets the far station's frames arrive at their own delay before the near one's are shown", () => {
    const edgeAt = mount([
      { fromUt: 0, siteKey: "Duna Base" },
      { fromUt: CUT, siteKey: "KSC" },
    ]);

    expect(edgeAt(CUT + 10)).toBe(CUT + 10 - FAR_DELAY);
    expect(edgeAt(CUT + FAR_DELAY - 1)).toBe(CUT - 1);
    expect(edgeAt(CUT + FAR_DELAY)).toBe(CUT + FAR_DELAY);
  });

  it("never shows the far station's first frame before its own delay", () => {
    const edgeAt = mount([
      { fromUt: 0, siteKey: "KSC" },
      { fromUt: CUT, siteKey: "Duna Base" },
    ]);

    expect(edgeAt(CUT - 1)).toBe(CUT - 1);
    expect(edgeAt(CUT + 10)).toBeLessThan(CUT);
    expect(edgeAt(CUT + FAR_DELAY - 1)).toBeLessThan(CUT);
    expect(edgeAt(CUT + FAR_DELAY + 1)).toBe(CUT + 1);
  });

  it("holds the last picture of a near craft until the far one's first arrives", () => {
    const edgeAt = mount([
      { fromUt: 0, siteKey: "vessel:303" },
      { fromUt: CUT, siteKey: "vessel:202" },
    ]);

    expect(edgeAt(CUT)).toBe(CUT - NEAR_CRAFT);
    expect(edgeAt(CUT + FAR_CRAFT - 1)).toBeLessThan(CUT);
    expect(edgeAt(CUT + FAR_CRAFT + 1)).toBe(CUT + 1);
  });

  it("plays out what a far craft sent before a near one takes over", () => {
    const edgeAt = mount([
      { fromUt: 0, siteKey: "vessel:202" },
      { fromUt: CUT, siteKey: "vessel:303" },
    ]);

    expect(edgeAt(CUT + 10)).toBe(CUT + 10 - FAR_CRAFT);
    expect(edgeAt(CUT + FAR_CRAFT)).toBe(CUT + FAR_CRAFT - NEAR_CRAFT);
  });

  it("passes over a station no path reaches once another member is on air", () => {
    expect(
      releaseBySite(
        [
          { fromUt: 0, siteKey: "Island" },
          { fromUt: CUT, siteKey: "KSC" },
        ],
        CUT + 1,
        (key) => (key === "Island" ? null : 0),
      ),
    ).toEqual({ delaySeconds: 0, notAfterUt: undefined });
  });
});

describe("a craft's route home changing under its picture", () => {
  const CHANGE = 1000;
  const mount = (before: number, after: number, runs: SiteRun[] = [{ fromUt: 0, toUt: CHANGE, siteKey: "vessel:202" }], fromHome = 0) => {
    const clock = { now: CHANGE };
    const sites = [
      {
        siteKey: "vessel:202",
        centre: MEMBER,
        delaySeconds: value("s", after),
        delays: [
          { fromUt: value("ut", 0), seconds: value("s", before) },
          { fromUt: value("ut", CHANGE), seconds: value("s", after) },
        ],
      },
      { siteKey: "vessel:303", centre: "vessel:3", delaySeconds: value("s", NEAR_CRAFT), delays: [] },
    ] as never;
    const { result } = renderHook(() =>
      useGroundCameraClock(viewAt(() => clock.now), after, true, (nowUt) =>
        releaseViaHome(runs, nowUt, fromHome, roster, separation, sites),
      ),
    );
    return (now: number) => {
      clock.now = now;
      const edge = result.current?.confirmedEdgeUt() ?? Number.NaN;
      expect(computeConfirmedEdgeUt(result.current?.snapshot() as ClockFormulaSnapshot, now)).toBeCloseTo(edge, 6);
      return edge;
    };
  };

  it("goes on showing what left before the route got longer, then stops for the added delay", () => {
    const edgeAt = mount(40, 60);

    for (let now = CHANGE; now < CHANGE + 40; now += 1) expect(edgeAt(now)).toBe(now - 40);
    for (let now = CHANGE + 40; now < CHANGE + 60; now += 1) expect(edgeAt(now)).toBeCloseTo(CHANGE, 2);
    for (let now = CHANGE + 60; now < CHANGE + 100; now += 1) expect(edgeAt(now)).toBe(now - 60);
  });

  it("shows nothing that left on a far longer route before it has arrived", () => {
    const edgeAt = mount(5, 60);

    for (let now = CHANGE + 5; now < CHANGE + 60; now += 1) expect(edgeAt(now)).toBeLessThan(CHANGE);
    expect(edgeAt(CHANGE + 61)).toBe(CHANGE + 1);
  });

  it("plays out what left before the route got shorter and never goes back", () => {
    const edgeAt = mount(60, 20);
    let last = Number.NEGATIVE_INFINITY;
    for (let now = CHANGE; now < CHANGE + 120; now += 1) {
      const edge = edgeAt(now);
      expect(edge).toBe(now < CHANGE + 60 ? now - 60 : now - 20);
      expect(edge).toBeGreaterThan(last);
      last = edge;
    }
  });

  it("adds the way on from home to a centre farther out", () => {
    const edgeAt = mount(40, 60, undefined, 100);

    expect(edgeAt(CHANGE + 139)).toBe(CHANGE - 1);
    expect(edgeAt(CHANGE + 150)).toBeCloseTo(CHANGE, 2);
    expect(edgeAt(CHANGE + 161)).toBe(CHANGE + 1);
  });

  it("shows each picture of a craft receding at most of the speed of light once, in order and within a step of its own delay", () => {
    const wayAt = (ut: number) => 1 + (Math.max(0, ut - CHANGE) * 2) / 3;
    const delays = [{ fromUt: 0, seconds: 1 }];
    for (let ut = CHANGE; ut <= CHANGE + 60; ut += 0.05) {
      if (wayAt(ut) > delays[delays.length - 1].seconds) delays.push({ fromUt: ut, seconds: wayAt(ut) * 1.03 + 0.1 });
    }
    const sites = [
      {
        siteKey: "vessel:202",
        centre: MEMBER,
        delaySeconds: value("s", wayAt(CHANGE + 60)),
        delays: delays.map((delay) => ({ fromUt: value("ut", delay.fromUt), seconds: value("s", delay.seconds) })),
      },
    ] as never;
    const clock = { now: CHANGE };
    const { result } = renderHook(() =>
      useGroundCameraClock(viewAt(() => clock.now), 1, true, (nowUt) =>
        releaseViaHome([{ fromUt: 0, siteKey: "vessel:202" }], nowUt, 0, roster, separation, sites),
      ),
    );
    let last = CHANGE - 1;
    for (let now = CHANGE + 0.05; now <= CHANGE + 100; now += 0.05) {
      clock.now = now;
      const edge = result.current?.confirmedEdgeUt() ?? Number.NaN;
      expect(edge).toBeGreaterThanOrEqual(last - 1e-6);
      expect(edge - last).toBeLessThan(0.07);
      expect(edge + wayAt(edge)).toBeLessThanOrEqual(now + 0.1);
      const due = CHANGE + (now - CHANGE - 1) / (5 / 3);
      if (due > CHANGE && due < CHANGE + 60) expect(edge).toBeGreaterThanOrEqual(due - wayAt(due) * 0.03 - 0.3);
      last = edge;
    }
  });

  it("does not keep back the next member for a change after the last frame of this one", () => {
    const edgeAt = mount(40, 300, [
      { fromUt: 0, toUt: CHANGE - 10, siteKey: "vessel:202" },
      { fromUt: CHANGE - 9, siteKey: "vessel:303" },
    ]);

    expect(edgeAt(CHANGE + 29)).toBe(CHANGE + 29 - 40);
    expect(edgeAt(CHANGE + 30)).toBe(CHANGE + 30 - NEAR_CRAFT);
  });
});

describe("where a camera's frames were seen from", () => {
  it("is kept as one run per site, and forgotten when the capture starts again", () => {
    const sites = new SiteRuns();
    sites.note(7, 10, 1, "KSC");
    sites.note(7, 11, 1, "KSC");
    sites.note(7, 12, 1, null);
    sites.note(7, 13, 1, "vessel:202");
    expect(sites.of(7)).toEqual([
      { fromUt: 10, toUt: 11, siteKey: "KSC" },
      { fromUt: 13, siteKey: "vessel:202" },
    ]);

    sites.note(7, 5, 2, "KSC");
    expect(sites.of(7)).toEqual([{ fromUt: 5, siteKey: "KSC" }]);
    expect(sites.of(8)).toEqual([]);
  });
});

describe("a member the roster never lists", () => {
  const RELAY = network("ground:vessel:1162650813");
  const RELAY_SITES = [
    { siteKey: "vessel:1162650813", centre: "vessel:9f98b812-24eb-47a3-a4f1-c0cf04d03d8a", delaySeconds: value("s", 1.8) },
  ] as never;
  const link = (sites: never | undefined, camera = RELAY, centre = HOME) =>
    resolveCameraLink(camera, CRAFT, roster, separation, centre, sites);

  it("is held at home for the relay's own delay, crewed or not", () => {
    expect(link(RELAY_SITES).oneWay?.magnitude).toBe(1.8);
    expect(delayToHome("vessel:1162650813", roster, separation, RELAY_SITES)).toBe(1.8);
  });

  it("is held at a farther centre for the way from home as well", () => {
    expect(link(RELAY_SITES, RELAY, FAR).oneWay?.magnitude).toBe(FAR_DELAY + 1.8);
  });

  it("is the same for a plain command camera standing on the craft", () => {
    const plain = { kind: CameraKind.Command, flightId: 9, commandCentre: { stationId: "ground:vessel:1162650813" } } as never;
    expect(link(RELAY_SITES, plain).oneWay?.magnitude).toBe(1.8);
  });

  it("claims neither a lost link nor full signal when nothing gives its delay", () => {
    for (const sites of [[], [{ siteKey: "vessel:1162650813", centre: "vessel:1", delaySeconds: null }]]) {
      const unresolved = link(sites as never);
      expect(unresolved.connected).toBeUndefined();
      expect(unresolved.oneWay).toBeUndefined();
    }
    expect(delayToHome("vessel:1162650813", roster, separation, [] as never)).toBeNull();
  });

  it("reads no link when its path is lost and no delay was ever known", () => {
    const lost = link([{ siteKey: "vessel:1162650813", centre: "vessel:1", delaySeconds: null, lostUt: value("ut", 1000) }] as never);
    expect(lost.connected).toBe(false);
  });

  it("loses its link at a farther centre once the loss has come by way of home", () => {
    const lost = [{ ...(RELAY_SITES as unknown as object[])[0], lostUt: value("ut", 1000), returnedUt: value("ut", 2000) }] as never;
    const connectedAt = (nowUt: number) =>
      resolveCameraLink(RELAY, CRAFT, roster, separation, FAR, lost, nowUt).connected;

    expect(connectedAt(1000 + FAR_DELAY)).toBe(true);
    expect(connectedAt(1000 + FAR_DELAY + 1.9)).toBe(false);
    expect(connectedAt(2000 + FAR_DELAY)).toBe(false);
    expect(connectedAt(2000 + FAR_DELAY + 1.9)).toBe(true);
  });

  it("loses its link once the last picture sent before the loss has come by the route it left on", () => {
    const lost = [
      {
        ...(RELAY_SITES as unknown as object[])[0],
        delaySeconds: value("s", 60),
        lostUt: value("ut", 1000),
        returnedUt: value("ut", 1100),
        delays: [
          { fromUt: value("ut", 0), seconds: value("s", 20) },
          { fromUt: value("ut", 1100), seconds: value("s", 60) },
        ],
      },
    ] as never;
    const connectedAt = (nowUt: number) =>
      resolveCameraLink(RELAY, CRAFT, roster, separation, HOME, lost, nowUt).connected;

    expect(connectedAt(1019)).toBe(true);
    expect(connectedAt(1020)).toBe(false);
    expect(connectedAt(1159)).toBe(false);
    expect(connectedAt(1160)).toBe(true);
  });

  it("keeps its link while another member can still be heard from", () => {
    const lost = (siteKey: string) => ({ siteKey, centre: siteKey, delaySeconds: value("s", 2), lostUt: value("ut", 1000) });
    const other = { siteKey: "vessel:2", centre: "vessel:2", delaySeconds: value("s", 2) };
    const withOther = (state: string) =>
      ({
        ...(RELAY as object),
        commandCentre: {
          stationId: "ground:vessel:1162650813",
          network: { state: "noView", vantages: [{ siteKey: "vessel:1162650813" }, { siteKey: "vessel:2", state }] },
        },
      }) as never;
    const connected = (sites: unknown[], state = "occluded") =>
      resolveCameraLink(withOther(state), CRAFT, roster, separation, HOME, sites as never, 1010).connected;

    expect(connected([lost("vessel:1162650813"), other])).toBe(true);
    expect(connected([lost("vessel:1162650813"), lost("vessel:2")])).toBe(false);
    expect(connected([lost("vessel:1162650813"), other], "gone")).toBe(false);
  });

  it("is shown as it comes, by a craft or a ground member, once the delay is switched off", () => {
    const off = [
      { siteKey: "vessel:1162650813", centre: "vessel:9f98b812-24eb-47a3-a4f1-c0cf04d03d8a", delaySeconds: value("s", 0) },
      { siteKey: "LaunchPad", centre: "ground:LaunchPad", delaySeconds: value("s", 0) },
    ] as never;

    for (const camera of [RELAY, network("ground:LaunchPad")]) {
      expect(link(off, camera).connected).toBe(true);
      expect(link(off, camera).oneWay?.magnitude).toBe(0);
    }
  });

  it("claims nothing before the delays have arrived", () => {
    expect(link(undefined).connected).toBeUndefined();
    expect(link(undefined).oneWay).toBeUndefined();
  });

  it("holds a launch site for its own centre's delay, not as if beside home", () => {
    const sites = [{ siteKey: "Duna Pad", centre: FAR, delaySeconds: null }] as never;
    expect(delayToHome("Duna Pad", roster, separation, sites)).toBe(FAR_DELAY);
    expect(delayToHome("Duna Pad", roster, separation, [] as never)).toBeNull();
  });
});
