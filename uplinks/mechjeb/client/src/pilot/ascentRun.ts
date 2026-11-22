import type {
  PilotCommand,
  PilotEvent,
  PilotHandSlack,
  PilotPlanStep,
  PilotRun,
  PilotState,
} from "@ksp-gonogo/sitrep-sdk";
import {
  circularVelocityInPlane,
  deltaVToChangeInclination,
  deltaVToCircularize,
  headingForLaunchInclination,
  stateAtApoapsis,
} from "./launchHeading.js";
import type { AscentProfile } from "./profile.js";
import {
  add,
  angleBetween,
  cross,
  DEG,
  directionOf,
  dot,
  headingAndPitch,
  horizonAt,
  length,
  normalize,
  rotateTowards,
  scale,
  sub,
  type Vec3,
} from "./vector.js";

/** The step kind the pilot flies. */
export const ASCENT_STEP = "mechjeb.ascent";

/** Seconds the game makes a pilot wait between two stagings. */
const STAGING_COOLDOWN = 0.5625;
/** Degrees within which the craft counts as pointed along a burn. */
const ALIGNED = 1;
/** m/s of a burn left under which the throttle is eased on a longer time constant. */
const FINE_BURN = 10;

type Mode = "vertical" | "turn" | "coast" | "exit" | "circularise";

/** What the circularisation burn works from once its node is placed. */
interface Node {
  /** Run seconds of the apoapsis the node sits at. */
  at: number;
  /** The burn's velocity change, fixed when the node was placed. */
  dv: Vec3;
  /** The normal of the orbit plane the burn aims for. */
  plane: Vec3;
  burning: boolean;
  /** The direction the burn is held on once it is nearly done. */
  held?: Vec3;
}

/**
 * One predicted flight under MechJeb's Classic ascent guidance, as the
 * autopilot flies it with the settings the craft's MechJeb holds: a vertical
 * climb, a gravity turn along its pitch curve, a coast to the edge of the air
 * holding the apoapsis, and a circularisation burn at the apoapsis.
 */
export class AscentRun implements PilotRun {
  readonly reached = new Map<string, number>();
  readonly covers = new Set<string>();
  readonly events: PilotEvent[] = [];
  finished = false;
  error: string | undefined;

  private mode: Mode = "vertical";
  private launched = false;
  private padAltitude: number | undefined;
  private lastStaged = Number.NEGATIVE_INFINITY;
  private stagingSince: number | undefined;
  /* The altitude the vertical climb ended at, from which the pitch curve starts. */
  private actualTurnStart = 0;
  private desiredPitch = 0;
  private desiredHeading = 0;
  private node: Node | undefined;
  /* What ThrottleToRaiseApoapsis remembers between two calls. */
  private raise = {
    throttle: 0,
    apoapsis: 0,
    at: Number.NEGATIVE_INFINITY,
    rates: [0, 0, 0],
    next: 0,
  };

  constructor(
    private readonly stepId: string,
    private readonly targetAltitude: number,
    private readonly targetInclination: number,
    private readonly profile: AscentProfile,
    _hand: PilotHandSlack | undefined,
  ) {
    this.covers.add(stepId);
  }

  private note(t: number, kind: PilotEvent["kind"], text: string): void {
    this.events.push({ t, kind, text });
  }

  step(s: PilotState): PilotCommand {
    if (this.finished || this.error) return { throttle: 0 };
    this.padAltitude ??= s.altitude;

    let stage = 0;
    if (!this.launched) {
      this.launched = true;
      this.lastStaged = s.t;
      stage = 1;
      this.note(s.t, "stage", "Launch");
      this.note(s.t, "note", "MechJeb ascent engaged");
    } else {
      stage = this.autostage(s);
    }

    const command = this.drive(s);
    return stage > 0 ? { ...command, stage } : command;
  }

  private drive(s: PilotState): PilotCommand {
    switch (this.mode) {
      case "vertical":
        return this.driveVertical(s);
      case "turn":
        return this.driveTurn(s);
      case "coast":
        return this.driveCoast(s);
      case "exit":
        return this.driveExit(s);
      case "circularise":
        return this.driveCircularise(s);
    }
  }

  /* The settings the autopilot flies by, with the automatic path's figures worked out from the body. */
  private get autoPath(): boolean {
    return this.profile.autoPath;
  }

  private verticalEnd(s: PilotState): number {
    return this.autoPath
      ? this.autoTurnStartAltitude(s)
      : this.profile.turnStartAltitude;
  }

  private speedEnd(s: PilotState): number {
    return this.autoPath
      ? this.autoTurnStartVelocity(s)
      : this.profile.turnStartVelocity;
  }

  private autoTurnStartAltitude(s: PilotState): number {
    if (s.atmosphereDepth <= 0) return (this.padAltitude ?? 0) + 25;
    return s.atmosphereDepth * this.profile.autoTurnPercent;
  }

  private autoTurnStartVelocity(s: PilotState): number {
    if (s.atmosphereDepth <= 0) return Number.POSITIVE_INFINITY;
    const f = this.profile.autoTurnSpeedFactor;
    return (f * f * f) / 64;
  }

  private autoTurnEndAltitude(s: PilotState): number {
    if (s.atmosphereDepth <= 0)
      return Math.min(30_000, this.targetAltitude * 0.85);
    return Math.min(s.atmosphereDepth * 0.85, this.targetAltitude);
  }

  /** True while the craft climbs straight up: under the turn's start in height and in speed. */
  private isVertical(s: PilotState): boolean {
    this.actualTurnStart = Math.min(
      this.actualTurnStart,
      this.autoTurnStartAltitude(s),
    );
    const radar = s.altitude - (this.padAltitude ?? 0);
    if (radar < this.verticalEnd(s) && s.surfaceSpeed < this.speedEnd(s)) {
      this.actualTurnStart = Math.max(this.actualTurnStart, radar);
      return true;
    }
    return false;
  }

  /** The pitch above the horizon, in degrees, the gravity turn aims for at this height and speed. */
  private flightPathAngle(s: PilotState): number {
    const end = this.autoPath
      ? this.autoTurnEndAltitude(s)
      : this.profile.turnEndAltitude;
    if (this.isVertical(s)) return 90;
    if (s.altitude > end) return this.profile.turnEndAngle;
    const along = (s.altitude - this.actualTurnStart) / (end - this.actualTurnStart);
    const pitch =
      90 -
      along ** this.profile.turnShapeExponent * (90 - this.profile.turnEndAngle);
    return Math.max(0.01, Math.min(89.99, pitch));
  }

  private headingFor(s: PilotState): number {
    const rate =
      s.rotationPeriod === undefined ? 0 : (2 * Math.PI) / s.rotationPeriod;
    return headingForLaunchInclination(
      s.bodyMu,
      s.position,
      s.velocity,
      this.targetInclination,
      rate,
      s.bodyRadius + this.targetAltitude,
    );
  }

  /** MechJeb's own throttle for raising the apoapsis to `finalApR`, which learns how fast the apoapsis rises per unit of throttle. */
  private throttleToRaiseApoapsis(
    s: PilotState,
    currentApR: number,
    finalApR: number,
  ): number {
    const apR = s.apoapsis + s.bodyRadius;
    const memory = this.raise;
    let throttle: number;
    if (currentApR > finalApR + 5) {
      throttle = 0;
    } else if (memory.at > s.t - 1) {
      const rate = Math.max(
        1,
        (apR - memory.apoapsis) / ((s.t - memory.at) * memory.throttle),
      );
      memory.rates[memory.next] = rate;
      memory.next = (memory.next + 1) % memory.rates.length;
      const average = memory.rates.reduce((a, b) => a + b, 0) / memory.rates.length;
      throttle = Math.max(0.05, Math.min(1, (finalApR - currentApR) / average));
    } else {
      throttle = 1;
    }
    memory.throttle = throttle;
    memory.apoapsis = apR;
    memory.at = s.t;
    return throttle;
  }

  /** The thrust direction after the angle-of-attack limiter MechJeb applies to every steered attitude. */
  private limited(s: PilotState, wanted: Vec3): Vec3 {
    const surface = s.surfaceVelocity;
    const p = this.profile;
    const q = s.dynamicPressure * 1000;
    if (p.limitQaEnabled) {
      const cap = Math.max(0, Math.min(10_000, p.limitQa));
      const angle = angleBetween(surface, wanted);
      return q * angle > cap ? rotateTowards(surface, wanted, cap / q) : wanted;
    }
    if (p.limitAoA) {
      const fade =
        q < p.aoaLimitFadeoutPressure ? p.aoaLimitFadeoutPressure / q : 1;
      const cap = Math.min(fade * p.maxAoA, 180);
      if (
        s.altitude < s.atmosphereDepth &&
        angleBetween(surface, wanted) > cap * DEG
      )
        return rotateTowards(surface, wanted, cap * DEG);
    }
    return wanted;
  }

  private attitudeTo(s: PilotState, pitch: number, heading: number): PilotCommand["attitude"] {
    return this.attitudeAlong(s, directionOf(s.position, heading, pitch));
  }

  private attitudeAlong(s: PilotState, direction: Vec3): PilotCommand["attitude"] {
    const wanted = this.limited(s, normalize(direction));
    const { heading, pitch } = headingAndPitch(s.position, wanted);
    return { kind: "heading", heading, pitch };
  }

  private driveVertical(s: PilotState): PilotCommand {
    if (!this.isVertical(s)) this.enter("turn", s);
    if (s.apoapsis > this.targetAltitude) this.enter("coast", s);
    return {
      throttle: 1,
      attitude: {
        kind: "heading",
        heading: this.headingFor(s),
        pitch: 90,
      },
    };
  }

  private driveTurn(s: PilotState): PilotCommand {
    if (s.apoapsis > this.targetAltitude) {
      this.enter("coast", s);
      return { throttle: 0 };
    }
    if (this.isVertical(s)) {
      this.enter("vertical", s);
      return { throttle: 0 };
    }
    const throttle = this.throttleToRaiseApoapsis(
      s,
      s.apoapsis + s.bodyRadius,
      this.targetAltitude + s.bodyRadius,
    );
    if (throttle < 1)
      return { throttle, attitude: this.attitudeTo(s, this.desiredPitch / DEG, this.desiredHeading) };
    this.desiredPitch = this.flightPathAngle(s) * DEG;
    if (this.profile.correctiveSteering) {
      const { up } = horizonAt(s.position);
      const speed = length(s.surfaceVelocity);
      const vertical = dot(s.surfaceVelocity, up);
      const horizontal = Math.sqrt(Math.max(0, speed * speed - vertical * vertical));
      const error = this.desiredPitch - Math.atan2(vertical, horizontal);
      const accel = (s.availableThrust * throttle) / Math.max(s.mass, 1e-9);
      const x = Math.max(
        0.1,
        Math.min(1, (speed * 0.02) / Math.max(accel, 1e-9)),
      );
      const correction = Math.max(
        -Math.PI / 6,
        Math.min(
          Math.PI / 6,
          Math.asin(
            Math.max(
              -1,
              Math.min(1, this.profile.correctiveSteeringGain * x * error),
            ),
          ),
        ),
      );
      this.desiredPitch = Math.max(
        -Math.PI / 2,
        Math.min(Math.PI / 2, this.desiredPitch + correction),
      );
    }
    this.desiredHeading = this.headingFor(s);
    return {
      throttle,
      attitude: this.attitudeTo(s, this.desiredPitch / DEG, this.desiredHeading),
    };
  }

  private driveCoast(s: PilotState): PilotCommand {
    if (s.altitude > s.atmosphereDepth) {
      this.enter("exit", s);
      return { throttle: 0 };
    }
    const throttle =
      s.apoapsis < this.targetAltitude
        ? this.throttleToRaiseApoapsis(
            s,
            s.apoapsis + s.bodyRadius,
            this.targetAltitude + s.bodyRadius,
          )
        : 0;
    return { throttle, attitude: this.attitudeAlong(s, s.velocity) };
  }

  private driveExit(s: PilotState): PilotCommand {
    if (this.profile.skipCircularization) {
      this.done(s, "MechJeb ascent finished, circularisation skipped");
      return { throttle: 0 };
    }
    this.enter("circularise", s);
    return this.driveCircularise(s);
  }

  private enter(mode: Mode, s: PilotState): void {
    this.mode = mode;
    const text: Record<Mode, string | undefined> = {
      vertical: undefined,
      turn: "Gravity turn",
      coast: "Coast to the edge of the air",
      exit: undefined,
      circularise: "Circularising",
    };
    const say = text[mode];
    if (say) this.note(s.t, mode === "circularise" ? "throttle" : "steer", say);
  }

  private done(s: PilotState, text: string): void {
    this.finished = true;
    this.reached.set(this.stepId, s.t);
    this.note(s.t, "throttle", text);
  }

  /** The node MechJeb places at the apoapsis: the plane change to the target inclination and the circularisation of the orbit that leaves. */
  private place(s: PilotState): Node | undefined {
    if (s.timeToApoapsis === undefined) {
      this.error = "MechJeb ascent: the orbit has no apoapsis to circularise at";
      return undefined;
    }
    const apo = stateAtApoapsis(s.bodyMu, s.position, s.velocity);
    if (!apo) {
      this.error = "MechJeb ascent: the orbit has no apoapsis to circularise at";
      return undefined;
    }
    const plane = deltaVToChangeInclination(
      apo.position,
      apo.velocity,
      this.targetInclination,
    );
    const turned = add(apo.velocity, plane);
    const circular = deltaVToCircularize(s.bodyMu, apo.position, turned);
    return {
      at: s.t + s.timeToApoapsis,
      dv: add(plane, circular),
      plane: cross(apo.position, turned),
      burning: false,
    };
  }

  private driveCircularise(s: PilotState): PilotCommand {
    this.node ??= this.place(s);
    const node = this.node;
    if (!node) return { throttle: 0 };
    const accel = s.availableThrust / Math.max(s.mass, 1e-9);
    /* The burn still to make: from the velocity now to a circular one in the node's plane. */
    const left = sub(
      circularVelocityInPlane(s.bodyMu, s.position, node.plane),
      s.velocity,
    );
    if (!node.burning) {
      const direction = normalize(node.dv);
      const attitude: PilotCommand["attitude"] = { kind: "direction", direction };
      const half = accel > 0 ? length(node.dv) / accel / 2 : 0;
      const nose = directionOf(s.position, s.heading, s.pitch);
      const aligned = angleBetween(nose, direction) < ALIGNED * DEG;
      const ignition = node.at - half;
      if (s.t < ignition)
        /* The craft is carried to the ignition with its nose on the burn, as a coast the pilot hands over is. */
        return { throttle: 0, attitude, holdFor: ignition - s.t };
      if (!aligned) return { throttle: 0, attitude };
      node.burning = true;
      this.note(s.t, "throttle", "Circularisation burn");
    }
    const dvLeft = length(left);
    /* The burn follows what is left of it until that is small, then holds the direction it ended on. */
    if (dvLeft >= accel || !node.held) node.held = normalize(left);
    if (dot(node.held, left) <= 0) {
      this.done(s, "Orbit circularised");
      return { throttle: 0 };
    }
    const constant = dvLeft > FINE_BURN ? 0.5 : 2;
    const throttle =
      accel > 0 ? Math.max(0.01, Math.min(1, dvLeft / constant / accel)) : 1;
    return {
      throttle,
      attitude: { kind: "direction", direction: node.held },
    };
  }

  /** Stages on once the lit engines have run dry, as MechJeb's autostager does. */
  private autostage(s: PilotState): number {
    const p = this.profile;
    if (!p.autostage) return 0;
    const spent = s.availableThrust <= 0;
    if (
      !spent ||
      !s.enginesAhead ||
      s.stage <= Math.max(0, p.autostageLimit) ||
      s.t - this.lastStaged < Math.max(p.autostagePostDelay, STAGING_COOLDOWN)
    ) {
      this.stagingSince = undefined;
      return 0;
    }
    this.stagingSince ??= s.t;
    if (s.t - this.stagingSince < p.autostagePreDelay) return 0;
    this.stagingSince = undefined;
    this.lastStaged = s.t;
    this.note(s.t, "stage", "Stage");
    return 1;
  }
}

/** The ascent step of a plan, when it begins the plan. */
export function ascentStepOf(
  plan: readonly PilotPlanStep[],
): PilotPlanStep | undefined {
  const first = plan[0];
  return first?.kind === ASCENT_STEP ? first : undefined;
}

