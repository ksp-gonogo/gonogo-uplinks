import type {
  Pilot,
  PilotCommand,
  PilotEvent,
  PilotLink,
  PilotPlanStep,
  PilotReview,
  PilotRun,
  PilotState,
} from "@ksp-gonogo/sitrep-sdk";

/** The Flight Plan step for one CPU's boot file, pinned at the head of the plan. */
export const BOOT_FILE_STEP = "kos.boot-file";
/** The Flight Plan step for the boot files of several CPUs, pinned at the head of the plan. */
export const BOOT_FILES_STEP = "kos.boot-files";
/** The Flight Plan step that runs a file on a CPU when the predicted flight reaches it. */
export const SCRIPT_STEP = "kos.script";

/** Seconds the first look-ahead covers, and the most any covers. */
export const AHEAD_FIRST = 1;
export const AHEAD_MOST = 60;
/** How far a script's throttle and steering may drift before the prediction asks kOS again. */
export const THROTTLE_TOLERANCE = 0.01;
export const STEERING_DEGREES = 0.5;

interface WireSteering {
  kind: "heading" | "prograde" | "retrograde" | "direction";
  frame: "orbit" | "surface";
  heading: number;
  pitch: number;
  vector?: [number, number, number];
}

/** What the craft's scripts do with it, as the kOS simulation answers it. */
export interface WireCommand {
  throttle: number;
  holdsThrottle: boolean;
  holdsSteering: boolean;
  steering: WireSteering | null;
  stage?: number;
  parachutes?: boolean;
  actionGroups?: number[];
}

/** Something a script did, as the kOS simulation answers it. */
export interface WireEvent {
  t: number;
  kind: string;
  text: string;
  cpu: string;
  file: string;
  line: number;
  /** For an error: true when it is a value the prediction does not carry, rather than a fault in the script. */
  gap?: boolean;
}

/** The kOS simulation's answer to a review. */
export interface ReviewAnswer {
  held: number;
  command: WireCommand | null;
  events: WireEvent[];
  running: string[];
  error?: string;
}

const NONE: WireCommand = {
  throttle: 0,
  holdsThrottle: false,
  holdsSteering: false,
  steering: null,
};

const carried = (c: WireCommand): WireCommand => ({
  throttle: c.throttle,
  holdsThrottle: c.holdsThrottle,
  holdsSteering: c.holdsSteering,
  steering: c.steering,
});

const STATUS = {
  prelaunch: "PRELAUNCH",
  flying: "FLYING",
  "sub-orbital": "SUB_ORBITAL",
  orbiting: "ORBITING",
} as const;

/** The predicted craft at one step, as the kOS simulation reads it. */
function wireState(s: PilotState) {
  return {
    t: s.t,
    body: s.body,
    bodyMu: s.bodyMu,
    bodyRadius: s.bodyRadius,
    rotationPeriod: s.rotationPeriod ?? null,
    altitude: s.altitude,
    apoapsis: s.apoapsis,
    periapsis: s.periapsis,
    timeToApoapsis: s.timeToApoapsis ?? null,
    timeToPeriapsis: s.timeToPeriapsis ?? null,
    verticalSpeed: s.verticalSpeed,
    surfaceSpeed: s.surfaceSpeed,
    orbitalSpeed: s.orbitalSpeed,
    latitude: s.latitude,
    longitude: s.longitude,
    mass: s.mass,
    availableThrust: s.availableThrust,
    pressure: s.pressure,
    dynamicPressure: s.dynamicPressure,
    heading: s.heading,
    pitch: s.pitch,
    stage: s.stage,
    stageResources: s.stageResources,
    status: STATUS[s.status],
    position: s.position,
    velocity: s.velocity,
    surfaceVelocity: s.surfaceVelocity,
    ...(s.target
      ? {
          target: {
            name: s.target.name,
            kind: s.target.kind,
            position: s.target.position,
            velocity: s.target.velocity,
            ...(s.target.orbit ? { orbit: s.target.orbit } : {}),
          },
        }
      : {}),
    ...(s.nodes
      ? {
          nodes: s.nodes.map((n) => ({
            id: n.id,
            at: n.at,
            burnVector: n.burnVector,
            prograde: n.prograde,
            normal: n.normal,
            radial: n.radial,
          })),
        }
      : {}),
  };
}

type WireState = ReturnType<typeof wireState> & {
  start?: { cpu: string; file: string; args: (string | number)[] };
};

/** A script's command as the prediction's pilot command: what it holds, and the controls it leaves to the plan. */
function toPilot(c: WireCommand, ahead?: number): PilotCommand {
  const leaves: ("throttle" | "attitude")[] = [];
  if (!c.holdsThrottle) leaves.push("throttle");
  if (!c.holdsSteering) leaves.push("attitude");
  const s = c.steering;
  return {
    throttle: c.holdsThrottle ? c.throttle : 0,
    ...(c.holdsSteering && s
      ? {
          attitude:
            s.kind === "heading"
              ? { kind: "heading", heading: s.heading, pitch: s.pitch }
              : s.kind === "direction"
                ? { kind: "direction", direction: s.vector ?? [0, 0, 1] }
                : { kind: s.kind, frame: s.frame },
        }
      : {}),
    ...(leaves.length > 0 ? { leaves } : {}),
    ...(c.stage ? { stage: c.stage } : {}),
    ...(c.parachutes ? { parachutes: true } : {}),
    ...(c.actionGroups?.length ? { actionGroups: c.actionGroups } : {}),
    ...(ahead !== undefined ? { ahead } : {}),
  };
}

/** The file a kOS event names, as the player wrote it: without the drive kOS puts before it. */
const fileOf = (path: string) => path.replace(/^(\d+:)?\//, "");

/** One event of a script as a mark on the Timeline, or `undefined` for one that is not a mark. */
export function markOf(e: WireEvent): PilotEvent | undefined {
  const file = fileOf(e.file);
  switch (e.kind) {
    case "stage":
      return { t: e.t, kind: "stage", text: `${file}: stage` };
    case "lock":
    case "unlock": {
      const kind = e.text === "throttle" ? "throttle" : "steer";
      const verb = e.kind === "lock" ? "holds" : "lets go of";
      return { t: e.t, kind, text: `${file} ${verb} the ${e.text}` };
    }
    case "start":
      return { t: e.t, kind: "note", text: `${file} runs on ${e.cpu}` };
    case "idle":
      return { t: e.t, kind: "note", text: `${file} runs, holding nothing` };
    case "end":
      return { t: e.t, kind: "note", text: `${file} ends on ${e.cpu}` };
    case "conflict":
      return {
        t: e.t,
        kind: "note",
        text: `${e.cpu.split(",").join(" and ")} both hold the ${e.text}`,
      };
    case "error":
      return { t: e.t, kind: "error", text: stopText(e) };
    case "waits":
      return {
        t: e.t,
        kind: "action",
        text: `${file} waits for ${e.text === "node" ? "a maneuver node" : "a target"}`,
      };
    default:
      return undefined;
  }
}

/** Why a script stopped, with the file and line it stopped at. */
export const stopText = (e: WireEvent) =>
  e.line > 0
    ? `${fileOf(e.file)}, line ${e.line}: ${e.text}`
    : `${fileOf(e.file) || e.cpu}: ${e.text}`;

interface ScriptStep {
  id: string;
  cpu: string;
  file: string;
  args: (string | number)[];
}

/**
 * One predicted run flown by the craft's own kOS scripts, decided by the
 * player's kOS in the game and reached through `link`. The run answers each
 * step at once from the command it holds, and has the scripts look over the
 * steps flown since at each review: where a script changed what it does, the
 * prediction goes back to that step and flies it again with the new command.
 */
export class KosRun implements PilotRun {
  readonly covers = new Set<string>();
  readonly reached = new Map<string, number>();
  readonly events: PilotEvent[] = [];
  private gap: string | undefined;
  private ended = false;

  private session: number | undefined;
  private held: WireCommand = NONE;
  private window: WireState[] = [];
  /* The step of the window where a program start was sent, so a review that goes back before it sends it again. */
  private startAt: { index: number; id: string } | undefined;
  private replay = 0;
  private next: WireCommand | undefined;
  /* What a review found at the step the run goes back to, applied once the steps before it are flown again. */
  private pending: WireEvent[] = [];
  private ahead = AHEAD_FIRST;
  private running: string[] = [];
  private readonly boots: string[] = [];
  private readonly bootFiles = new Set<string>();
  private readonly released = new Set<string>();
  private readonly targets: string[] = [];
  private readonly burns: string[] = [];
  private readonly scripts: ScriptStep[] = [];
  private readonly started = new Set<string>();
  /* The controls each script holds now, by file, so each of its events can say what it holds from there. */
  private readonly holding = new Map<string, Set<"throttle" | "attitude">>();

  constructor(
    plan: readonly PilotPlanStep[],
    private readonly link: PilotLink,
  ) {
    for (const s of plan) {
      if (s.kind === BOOT_FILE_STEP || s.kind === BOOT_FILES_STEP) {
        this.covers.add(s.id);
        this.boots.push(s.id);
        for (const entry of String(s.inputs.files ?? "").split(", "))
          this.bootFiles.add(fileOf(entry.split(" · ").at(-1) ?? ""));
      }
      if (s.kind === "target") this.targets.push(s.id);
      if (s.kind === "burn") this.burns.push(s.id);
      if (s.kind === SCRIPT_STEP) {
        this.covers.add(s.id);
        this.scripts.push({
          id: s.id,
          cpu: String(s.inputs.cpu ?? ""),
          file: String(s.inputs.file ?? ""),
          args: String(s.inputs.args ?? "")
            .split(",")
            .map((a) => a.trim())
            .filter((a) => a !== "")
            .map((a) => (Number.isFinite(Number(a)) ? Number(a) : a)),
        });
      }
    }
  }

  /* Until the steps before a change are flown again, the run is as it was then. */
  private get settled(): boolean {
    return this.replay === 0 && !this.next;
  }

  /* A fault in a script stops that script as in the game, and the run flies on. */
  get error(): string | undefined {
    return undefined;
  }

  get cannotFollow(): string | undefined {
    return this.settled ? this.gap : undefined;
  }

  get finished(): boolean {
    return this.settled && this.ended;
  }

  step(state: PilotState): PilotCommand | Promise<PilotCommand> {
    if (this.replay > 0) {
      this.replay--;
      return toPilot(carried(this.held));
    }
    if (this.next) {
      const c = this.next;
      this.next = undefined;
      this.held = c;
      this.take(this.pending);
      this.pending = [];
      return toPilot(c, this.ahead);
    }
    const script = this.scripts.find(
      (s) => s.id === state.step && !this.started.has(s.id),
    );
    if (script) this.started.add(script.id);
    const wire: WireState = {
      ...wireState(state),
      ...(script
        ? { start: { cpu: script.cpu, file: script.file, args: script.args } }
        : {}),
    };
    if (this.session === undefined) return this.open(wire);
    if (script) this.startAt = { index: this.window.length, id: script.id };
    this.window.push(wire);
    return toPilot(carried(this.held), this.ahead);
  }

  private async open(first: WireState): Promise<PilotCommand> {
    const opened = (await this.link.send({ op: "open" })) as {
      session?: number;
      error?: string;
    };
    if (opened.error || opened.session === undefined) {
      this.gap = opened.error ?? "kOS did not open a simulation";
      return toPilot(NONE);
    }
    this.session = opened.session;
    const answer = await this.ask([first]);
    this.take(answer.events);
    if (answer.command) this.held = answer.command;
    return toPilot(answer.command ?? carried(this.held), this.ahead);
  }

  private async ask(states: WireState[]): Promise<ReviewAnswer> {
    const answer = (await this.link.send({
      op: "review",
      session: this.session,
      states,
      held: carried(this.held),
      throttleTolerance: THROTTLE_TOLERANCE,
      steeringDegrees: STEERING_DEGREES,
    })) as ReviewAnswer;
    if (answer.error) throw new Error(answer.error);
    this.running = answer.running;
    return answer;
  }

  async review(): Promise<PilotReview> {
    const states = this.window;
    const startAt = this.startAt;
    this.window = [];
    this.startAt = undefined;
    if (states.length === 0) return { held: 0 };
    const answer = await this.ask(states);
    if (answer.held < states.length && answer.command) {
      /* A program start the scripts never reached is sent again when the plan comes back to it. */
      if (startAt !== undefined && answer.held < startAt.index)
        this.started.delete(startAt.id);
      this.replay = answer.held;
      this.next = answer.command;
      this.pending = answer.events;
      this.ahead = AHEAD_FIRST;
      return { held: answer.held };
    }
    this.take(answer.events);
    this.ahead = Math.min(AHEAD_MOST, this.ahead * 2);
    return { held: states.length };
  }

  /*
   * A kOS step holds the plan until its script ends or lets go of every
   * control, or runs holding nothing, or waits on a target a later step picks.
   * The plan's next step then flies while the script runs on.
   */
  private take(events: readonly WireEvent[]): void {
    for (const e of events) {
      const mark = markOf(e);
      if (mark) this.events.push(this.withHolds(e, mark));
      const file = fileOf(e.file);
      if (e.kind === "error" && e.gap) {
        this.gap ??= stopText(e);
        continue;
      }
      const lets =
        e.kind === "end" ||
        e.kind === "error" ||
        e.kind === "idle" ||
        (e.kind === "unlock" && (this.holding.get(file)?.size ?? 0) === 0) ||
        (e.kind === "waits" &&
          e.text === "target" &&
          this.targets.some((id) => !this.reached.has(id))) ||
        (e.kind === "waits" &&
          e.text === "node" &&
          this.burns.some((id) => !this.reached.has(id)));
      if (lets) this.release(file, e.t);
    }
    this.ended =
      this.running.length === 0 &&
      this.scripts.every((s) => this.reached.has(s.id));
  }

  private release(file: string, t: number): void {
    const script = this.scripts.find(
      (s) =>
        this.started.has(s.id) &&
        !this.reached.has(s.id) &&
        fileOf(s.file) === file,
    );
    if (script) this.reached.set(script.id, t);
    if (!this.bootFiles.has(file)) return;
    this.released.add(file);
    if ([...this.bootFiles].every((f) => this.released.has(f)))
      for (const id of this.boots) if (!this.reached.has(id)) this.reached.set(id, t);
  }

  /* An event with what its script holds from then on, for the events that change it. */
  private withHolds(e: WireEvent, mark: PilotEvent): PilotEvent {
    const source = fileOf(e.file);
    if (!source) return mark;
    const control = e.text === "throttle" ? "throttle" : "attitude";
    const holds = this.holding.get(source) ?? new Set();
    if (e.kind === "lock") holds.add(control);
    else if (e.kind === "unlock") holds.delete(control);
    else if (e.kind === "end" || e.kind === "error") holds.clear();
    else if (e.kind !== "idle") return mark;
    this.holding.set(source, holds);
    const ends = e.kind === "end" || e.kind === "error";
    return { ...mark, holds: [...holds], source, ...(ends ? { ends: true } : {}) };
  }

  snapshot(): PilotRun {
    return this;
  }

  /** Ends the simulation of this run in the game. */
  close(): void {
    if (this.session !== undefined)
      void this.link.send({ op: "close", session: this.session });
  }
}

/** The run of a plan with no kOS step: covers nothing, so core's own pilot flies all of it. */
const IDLE: PilotRun = {
  reached: new Map(),
  covers: new Set(),
  events: [],
  finished: true,
  error: undefined,
  step: () => ({ throttle: 0 }),
};

/**
 * The craft's own kOS scripts as a pilot for predicted runs: its boot files
 * from the pad, and each "kOS script" step's file when the flight reaches it,
 * all on the player's own kOS in the game. It flies beside the plan's own
 * pilot, taking only the controls a script holds.
 */
export const kosPilot: Pilot = {
  id: "kos",
  alongside: true,
  begin(plan, _hand, flying, _settings, link?: PilotLink): PilotRun {
    if (flying || !link) return IDLE;
    const run = new KosRun(plan, link);
    return run.covers.size > 0 ? run : IDLE;
  },
};
