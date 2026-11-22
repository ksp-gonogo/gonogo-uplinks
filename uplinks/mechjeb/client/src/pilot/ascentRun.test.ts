import { type PilotPlanStep, type PilotState, value } from "@ksp-gonogo/sitrep-sdk";
import { describe, expect, it } from "vitest";
import { AscentRun, ASCENT_STEP } from "./ascentRun.js";
import { headingForLaunchInclination } from "./launchHeading.js";
import { DEFAULT_PROFILE, settingsFrom } from "./profile.js";
import { mechjebAscentPilot } from "./entry.js";
import type { Vec3 } from "./vector.js";

const MU = 3.5316e12;
const RADIUS = 600_000;
const SPIN = (2 * Math.PI) / 21_600;
const PROFILE = { ...DEFAULT_PROFILE, version: "2.15.4.0" };

/** The craft on the pad at the equator, east of the origin, held by the turn of the body. */
const padPosition: Vec3 = [RADIUS, 0, 0];
const padVelocity: Vec3 = [0, SPIN * RADIUS, 0];

function state(over: Partial<PilotState> = {}): PilotState {
  return {
    t: 0,
    body: "Kerbin",
    bodyMu: MU,
    bodyRadius: RADIUS,
    atmosphereDepth: 70_000,
    rotationPeriod: 21_600,
    position: padPosition,
    velocity: padVelocity,
    surfaceVelocity: [0, 0, 0],
    timeToPeriapsis: undefined,
    effects: [],
    altitude: 0,
    apoapsis: 0,
    periapsis: -RADIUS,
    timeToApoapsis: undefined,
    verticalSpeed: 0,
    surfaceSpeed: 0,
    orbitalSpeed: SPIN * RADIUS,
    latitude: 0,
    longitude: 0,
    mass: 50,
    availableThrust: 1000,
    stage: 3,
    stageResources: {},
    enginesAhead: true,
    parachutesAhead: false,
    pressure: 101,
    dynamicPressure: 0,
    heading: 0,
    pitch: 90,
    status: "prelaunch",
    ...over,
  };
}

/** A craft `altitude` metres up over the pad, climbing at `speed` m/s straight up. */
const climbing = (t: number, altitude: number, speed: number, over: Partial<PilotState> = {}) =>
  state({
    t,
    altitude,
    position: [RADIUS + altitude, 0, 0],
    velocity: [speed, SPIN * (RADIUS + altitude), 0],
    surfaceVelocity: [speed, 0, 0],
    surfaceSpeed: speed,
    verticalSpeed: speed,
    status: "flying",
    ...over,
  });

const run = (profile = PROFILE, altitude = 100_000, inclination = 0) =>
  new AscentRun("s1", altitude, inclination, profile, undefined);

/** Steps `pilot` over the state and then over the same state a moment later, as MechJeb changes mode on one tick and acts on it the next. */
const settled = (pilot: AscentRun, s: PilotState) => {
  pilot.step(s);
  return pilot.step({ ...s, t: s.t + 0.02 });
};

const heading = (c: ReturnType<AscentRun["step"]>) =>
  c.attitude?.kind === "heading" ? c.attitude : undefined;

describe("the launch heading", () => {
  const at = (inclination: number, latitude = 0) => {
    const lat = (latitude * Math.PI) / 180;
    const r: Vec3 = [RADIUS * Math.cos(lat), 0, RADIUS * Math.sin(lat)];
    const v: Vec3 = [0, SPIN * RADIUS * Math.cos(lat), 0];
    return headingForLaunchInclination(MU, r, v, inclination, SPIN, RADIUS + 100_000);
  };

  it("is due east for an equatorial orbit", () => {
    expect(at(0)).toBeCloseTo(90, 1);
  });

  it("turns toward north as the inclination rises, as the azimuth formula says", () => {
    expect(at(45)).toBeGreaterThan(40);
    expect(at(45)).toBeLessThan(50);
    /* A little west of north: the burn also has to cancel the eastward turn of the pad. */
    const polar = at(90);
    expect(polar).toBeGreaterThan(354);
    expect(polar).toBeLessThan(358);
  });

  it("flies the other way for a negative inclination", () => {
    expect(at(-45)).toBeGreaterThan(130);
    expect(at(-45)).toBeLessThan(140);
  });
});

describe("the vertical climb and the gravity turn", () => {
  it("climbs straight up on the heading for the target orbit until the turn's height or speed", () => {
    const pilot = run();
    const first = pilot.step(state());
    expect(first.stage).toBe(1);
    expect(first.throttle).toBe(1);
    const a = heading(first);
    expect(a?.pitch).toBe(90);
    expect(a?.heading).toBeCloseTo(90, 1);
    expect(heading(pilot.step(climbing(1, 200, 30)))?.pitch).toBe(90);
  });

  it("starts the turn at a twentieth of the air's depth and follows MechJeb's pitch curve", () => {
    const pilot = run();
    pilot.step(state());
    pilot.step(climbing(1, 3_000, 40));
    const turning = settled(pilot, climbing(2, 3_600, 40));
    const expected = 90 - ((3_600 - 3_000) / (59_500 - 3_000)) ** 0.4 * 90;
    expect(heading(turning)?.pitch).toBeCloseTo(expected, 3);
    const later = pilot.step(climbing(3, 30_000, 900));
    const curve = 90 - ((30_000 - 3_000) / (59_500 - 3_000)) ** 0.4 * 90;
    expect(heading(later)?.pitch).toBeCloseTo(curve, 3);
  });

  it("starts the turn at the speed MechJeb works out when that comes first", () => {
    const pilot = run();
    pilot.step(state());
    const fast = settled(pilot, climbing(1, 500, 99.5));
    expect(heading(fast)?.pitch).toBeLessThan(90);
  });

  it("flies a fixed turn from the settings when the automatic path is off", () => {
    const pilot = run({
      ...PROFILE,
      autoPath: false,
      turnStartAltitude: 1_000,
      turnStartVelocity: 1_000,
      turnEndAltitude: 40_000,
      turnEndAngle: 5,
      turnShapeExponent: 0.6,
    });
    pilot.step(state());
    pilot.step(climbing(1, 900, 100));
    const turning = settled(pilot, climbing(2, 10_000, 300));
    const expected = 90 - ((10_000 - 900) / (40_000 - 900)) ** 0.6 * 85;
    expect(heading(turning)?.pitch).toBeCloseTo(expected, 3);
    expect(heading(pilot.step(climbing(3, 45_000, 1_500)))?.pitch).toBe(5);
  });

  it("holds the nose within the Q-alpha limit of the way the air meets the craft", () => {
    const pilot = run();
    pilot.step(state());
    pilot.step(climbing(1, 3_000, 40));
    /* 30 kPa of dynamic pressure leaves 2000 / 30000 rad of angle of attack. */
    const limited = settled(
      pilot,
      climbing(2, 4_500, 300, { dynamicPressure: 30 }),
    );
    expect(90 - (heading(limited)?.pitch ?? 0)).toBeLessThan(
      ((2_000 / 30_000) * 180) / Math.PI + 0.01,
    );
  });

  it("eases the throttle toward the target apoapsis", () => {
    const pilot = run();
    pilot.step(state());
    pilot.step(climbing(1, 3_000, 40));
    const first = settled(pilot, climbing(2, 6_000, 300, { apoapsis: 50_000 }));
    expect(first.throttle).toBe(1);
    const near = pilot.step(
      climbing(2.5, 8_000, 400, { apoapsis: 99_000, verticalSpeed: 300 }),
    );
    expect(near.throttle).toBeLessThan(1);
    expect(near.throttle).toBeGreaterThanOrEqual(0.05);
  });
});

describe("staging", () => {
  it("stages once the lit engines are dry, then waits out the game's cooldown", () => {
    const pilot = run();
    pilot.step(state());
    const dry = (t: number) =>
      pilot.step(climbing(t, 2_000, 100, { availableThrust: 0, stage: 2 }));
    expect(dry(10).stage).toBe(1);
    expect(dry(10.2).stage).toBeUndefined();
    expect(dry(11).stage).toBe(1);
  });

  it("does not stage past the limit or with the autostager off", () => {
    const limited = run({ ...PROFILE, autostageLimit: 2 });
    limited.step(state());
    expect(
      limited.step(climbing(10, 2_000, 100, { availableThrust: 0, stage: 2 })).stage,
    ).toBeUndefined();
    const off = run({ ...PROFILE, autostage: false });
    off.step(state());
    expect(
      off.step(climbing(10, 2_000, 100, { availableThrust: 0, stage: 2 })).stage,
    ).toBeUndefined();
  });
});

describe("the coast and the circularisation", () => {
  /** A craft at the apoapsis of an orbit between `pe` and `ap` metres, going round at the speed that gives. */
  function atApoapsis(t: number, pe: number, ap: number, over: Partial<PilotState> = {}) {
    const ra = RADIUS + ap;
    const rp = RADIUS + pe;
    const a = (ra + rp) / 2;
    const speed = Math.sqrt(MU * (2 / ra - 1 / a));
    return state({
      t,
      altitude: ap,
      apoapsis: ap,
      periapsis: pe,
      position: [ra, 0, 0],
      velocity: [0, speed, 0],
      surfaceVelocity: [0, speed - SPIN * ra, 0],
      orbitalSpeed: speed,
      timeToApoapsis: 0,
      heading: 90,
      pitch: 0,
      status: "sub-orbital",
      dynamicPressure: 0,
      ...over,
    });
  }

  it("cuts the engines at the target apoapsis and coasts along the orbit", () => {
    const pilot = run();
    pilot.step(state());
    pilot.step(climbing(1, 3_000, 40));
    const coast = settled(
      pilot,
      climbing(2, 40_000, 1_500, { apoapsis: 101_000 }),
    );
    expect(coast.throttle).toBe(0);
    const held = pilot.step(
      climbing(3, 45_000, 1_500, { apoapsis: 101_000 }),
    );
    expect(held.throttle).toBe(0);
  });

  it("burns at the apoapsis, held on the circularisation, and finishes in a circular orbit", () => {
    const pilot = run();
    pilot.step(state());
    pilot.step(climbing(1, 3_000, 40));
    settled(pilot, climbing(2, 40_000, 1_500, { apoapsis: 101_000 }));
    /* Out of the air: the node goes in, one apoapsis ahead. */
    const exit = pilot.step(
      atApoapsis(100, 20_000, 100_000, { altitude: 80_000, timeToApoapsis: 300 }),
    );
    expect(exit.throttle).toBe(0);
    const waiting = pilot.step(
      atApoapsis(110, 20_000, 100_000, { altitude: 90_000, timeToApoapsis: 290 }),
    );
    expect(waiting.throttle).toBe(0);
    expect(waiting.attitude?.kind).toBe("direction");
    /* At the apoapsis, nose on the burn: the engines light. */
    const lit = pilot.step(atApoapsis(399, 20_000, 100_000, { timeToApoapsis: 0 }));
    expect(lit.throttle).toBeGreaterThan(0);
    const direction =
      lit.attitude?.kind === "direction" ? lit.attitude.direction : undefined;
    expect(direction?.[1]).toBeGreaterThan(0.99);
    /* The same craft once the orbit is round: done, and the step reached. */
    const done = pilot.step(atApoapsis(450, 100_000, 100_000, { timeToApoapsis: 0 }));
    expect(done.throttle).toBe(0);
    expect(pilot.finished).toBe(true);
    expect(pilot.reached.get("s1")).toBe(450);
  });

  it("ends at the edge of the air when the settings skip circularisation", () => {
    const pilot = run({ ...PROFILE, skipCircularization: true });
    pilot.step(state());
    pilot.step(climbing(1, 3_000, 40));
    settled(pilot, climbing(2, 40_000, 1_500, { apoapsis: 101_000 }));
    pilot.step(atApoapsis(100, 20_000, 100_000, { altitude: 80_000, timeToApoapsis: 300 }));
    pilot.step(atApoapsis(101, 20_000, 100_000, { altitude: 81_000, timeToApoapsis: 299 }));
    expect(pilot.finished).toBe(true);
  });

  it("stops with a reason when the orbit has no apoapsis ahead", () => {
    const pilot = run();
    pilot.step(state());
    pilot.step(climbing(1, 3_000, 40));
    settled(pilot, climbing(2, 40_000, 1_500, { apoapsis: 101_000 }));
    pilot.step(atApoapsis(100, 20_000, 100_000, { altitude: 80_000 }));
    pilot.step(
      atApoapsis(101, 20_000, 100_000, { altitude: 80_000, timeToApoapsis: undefined }),
    );
    expect(pilot.error).toBe("MechJeb ascent: the orbit has no apoapsis to circularise at");
  });
});

describe("the pilot", () => {
  const plan: PilotPlanStep[] = [
    { id: "s1", kind: ASCENT_STEP, inputs: { altitude: value("km", 100), inclination: value("°", 0) } },
    { id: "s2", kind: "transfer", inputs: { to: "Mun" } },
  ];

  it("flies a plan that begins with the ascent step, by the settings it is given", () => {
    const flown = mechjebAscentPilot.begin(plan, undefined, false, settingsFrom(PROFILE));
    expect([...flown.covers]).toEqual(["s1"]);
    expect(flown.finished).toBe(false);
  });

  it("flies nothing when the plan does not begin with it or the craft is already in flight", () => {
    const settings = settingsFrom(PROFILE);
    expect(mechjebAscentPilot.begin(plan.slice(1), undefined, false, settings).covers.size).toBe(0);
    expect(mechjebAscentPilot.begin(plan, undefined, true, settings).covers.size).toBe(0);
  });

  it("names the reason when MechJeb's settings are of a version or a guidance it does not model", () => {
    const old = mechjebAscentPilot.begin(
      plan,
      undefined,
      false,
      settingsFrom({ ...PROFILE, version: "2.12.0.0" }),
    );
    expect(old.error).toBe("MechJeb 2.12.0.0 settings are not modelled");
    const other = mechjebAscentPilot.begin(
      plan,
      undefined,
      false,
      settingsFrom({ ...PROFILE, guidance: "pvg" }),
    );
    expect(other.error).toBe("MechJeb's pvg ascent guidance is not modelled");
    expect(mechjebAscentPilot.begin(plan, undefined, false, undefined).error).toMatch(/not read/);
  });

});

