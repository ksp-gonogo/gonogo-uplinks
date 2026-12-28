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
import { pack } from "./pack.js";

/** The Flight Plan step for one CPU's boot file, pinned at the head of the plan. */
export const BOOT_FILE_STEP = "kos.boot-file";
/** The Flight Plan step for the boot files of several CPUs, pinned at the head of the plan. */
export const BOOT_FILES_STEP = "kos.boot-files";
/** The Flight Plan step that runs a file on a CPU when the predicted flight reaches it. */
export const SCRIPT_STEP = "kos.script";
/** The Flight Plan step that holds the plan until a file run on a CPU has ended. */
export const WAIT_SCRIPT_STEP = "kos.wait-script";
/** Core's Flight Plan step that fires an action group, which a script waiting on that group waits for. */
export const ACTION_GROUP_STEP = "action-group";

/** Core's Flight Plan steps that stage the craft or fly it off the ground, which a script standing at a wait for either waits for. */
export const STAGING_STEPS: ReadonlySet<string> = new Set(["launch", "take-off", "stage"]);

/** Seconds the first look-ahead covers, and the most any covers. */
export const AHEAD_FIRST = 1;
export const AHEAD_MOST = 60;
/** How many times longer each look ahead is than the stretch the command last held for. */
export const AHEAD_GROWTH = 2;
/** How far a script's throttle and steering may drift before the prediction asks kOS again. */
export const THROTTLE_TOLERANCE = 0.01;
export const STEERING_DEGREES = 0.5;
/** How many tolerances a script's answer may sit from the command flown at that look and still be read as a steady change: a tick of a steady change passes a tolerance by less than one more, and a step by any amount. */
export const STEADY_WITHIN = 2;
/** Seconds a script may sit at a wait the plan has already given before the wait counts as one it never leaves: a script is told of it at its next look. */
export const GIVEN_WITHIN = 0.5;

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
  /** How many times the scripts have locked the steering, which starts afresh at each lock. */
  steeringLocks?: number;
  willStage?: boolean;
  stage?: number;
  parachutes?: boolean;
  actionGroups?: number[];
}

/**
 * How fast a held command moves between looks: its throttle in parts of full
 * throttle a second, and its heading and pitch in degrees a second, counted
 * from the run second `from`.
 */
export interface WireRate {
  from: number;
  throttle: number;
  heading: number;
  pitch: number;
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
  /** For an error: true when the file the CPU was booted from or given would not compile, so none of it ran. */
  unrun?: boolean;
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
  ...(c.steeringLocks !== undefined ? { steeringLocks: c.steeringLocks } : {}),
  willStage: c.willStage === true,
});

/** The degrees from heading `from` to heading `to` the short way round, clockwise positive. */
const turnOf = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

/** The part of `c` that carries over, as it stands at the run second `t`, moved on at `rate`: the throttle stops at closed and full, the pitch at straight down and up, and the heading turns through north. */
export function movedTo(c: WireCommand, rate: WireRate, t: number): WireCommand {
  const dt = t - rate.from;
  const s = c.steering;
  return {
    throttle: Math.min(1, Math.max(0, c.throttle + rate.throttle * dt)),
    holdsThrottle: c.holdsThrottle,
    holdsSteering: c.holdsSteering,
    steering:
      s?.kind === "heading"
        ? {
            kind: s.kind,
            frame: s.frame,
            heading: (((s.heading + rate.heading * dt) % 360) + 360) % 360,
            pitch: Math.min(90, Math.max(-90, s.pitch + rate.pitch * dt)),
          }
        : s,
    ...(c.steeringLocks !== undefined ? { steeringLocks: c.steeringLocks } : {}),
    willStage: c.willStage === true,
  };
}

/** The events at which a script changes what it does at once, as the simulation stops a review at them. */
const TURNS: ReadonlySet<string> = new Set(["stage", "lock", "unlock", "start", "end", "idle", "waits", "waiting", "parked", "keeps", "stands", "error", "conflict"]);

const STATUS = {
  prelaunch: "PRELAUNCH",
  flying: "FLYING",
  "sub-orbital": "SUB_ORBITAL",
  orbiting: "ORBITING",
} as const;

/*
 * The figures a script reads off the whole craft. Named here as well as on
 * PilotState so the run builds against an sdk without them, and sends each
 * only where the prediction gave it.
 */
type CraftFigures = {
  craftResources?: Readonly<Record<string, number>>;
  thrust?: number;
  dryMass?: number;
  heightAboveGround?: number;
  wetMass?: number;
  orbit?: {
    sma: number;
    ecc: number;
    inc: number;
    lan: number;
    argPe: number;
    trueAnomaly: number;
    meanAnomaly: number;
    period?: number;
  };
  stageDeltaV?: readonly {
    stage: number;
    vacuum: number;
    current: number;
    seaLevel: number;
    duration: number;
  }[];
  parts?: readonly {
    id: string;
    name: string;
    title: string;
    parentId?: string;
    stage: number;
    decoupledIn: number;
    mass: number;
    dryMass: number;
    wetMass: number;
    resources: Readonly<Record<string, { amount: number; capacity: number }>>;
    engine?: {
      state: string;
      thrust: number;
      availableThrust: number;
      maxThrust: number;
      massFlow: number;
      isp: number;
      ispVacuum: number;
      ispSeaLevel: number;
    };
  }[];
};

type Part = NonNullable<CraftFigures["parts"]>[number];

/* What stays the same about a part from one tick to the next, which the packing sends again only when it changes. */
type PartShape = {
  id: string;
  name: string;
  title: string;
  parentId?: string;
  stage: number;
  decoupledIn: number;
  dryMass: number;
  wetMass: number;
  capacity: Record<string, number>;
  engine?: string;
  ispVacuum?: number;
  ispSeaLevel?: number;
};

function partShape(p: Part): PartShape {
  const shape: PartShape = {
    id: p.id,
    name: p.name,
    title: p.title,
    stage: p.stage,
    decoupledIn: p.decoupledIn,
    dryMass: p.dryMass,
    wetMass: p.wetMass,
    capacity: Object.fromEntries(Object.entries(p.resources).map(([name, r]) => [name, r.capacity])),
  };
  if (p.parentId !== undefined) shape.parentId = p.parentId;
  if (p.engine) {
    shape.engine = p.engine.state;
    shape.ispVacuum = p.engine.ispVacuum;
    shape.ispSeaLevel = p.engine.ispSeaLevel;
  }
  return shape;
}

/*
 * What moves on a part as the craft flies, in the order its shape lists them:
 * its mass, the amount of each resource it holds, and an engine's thrust,
 * available thrust, most thrust, mass flow and specific impulse. One flat list
 * of numbers for the whole craft goes as a column, where the parts themselves
 * would go again in every key.
 */
function partFigures(p: Part): number[] {
  const held = Object.values(p.resources).map((r) => r.amount);
  const e = p.engine;
  return e ? [p.mass, ...held, e.thrust, e.availableThrust, e.maxThrust, e.massFlow, e.isp] : [p.mass, ...held];
}

/** The predicted craft at one step, as the kOS simulation reads it. */
function wireState(s: PilotState & CraftFigures) {
  /* Built as one object with its optional fields added after, since the prediction keeps one for every look until it is reviewed. */
  const wire: {
    t: number;
    body: string;
    bodyMu: number;
    bodyRadius: number;
    rotationPeriod: number | null;
    altitude: number;
    apoapsis: number;
    periapsis: number;
    timeToApoapsis: number | null;
    timeToPeriapsis: number | null;
    verticalSpeed: number;
    surfaceSpeed: number;
    orbitalSpeed: number;
    latitude: number;
    longitude: number;
    mass: number;
    availableThrust: number;
    pressure: number;
    dynamicPressure: number;
    heading: number;
    pitch: number;
    stage: number;
    stageResources: PilotState["stageResources"];
    craftResources?: Readonly<Record<string, number>>;
    thrust?: number;
    dryMass?: number;
    radar?: number;
    atmosphereDepth: number;
    wetMass?: number;
    orbit?: CraftFigures["orbit"];
    stageDeltaV?: number[];
    parts?: PartShape[];
    partFigures?: number[];
    status: (typeof STATUS)[keyof typeof STATUS];
    actionGroups?: number[];
    position: PilotState["position"];
    velocity: PilotState["velocity"];
    surfaceVelocity: PilotState["surfaceVelocity"];
    target?: {
      name: string;
      kind: string;
      position: unknown;
      velocity: unknown;
      orbit?: unknown;
    };
    nodes?: {
      id: string;
      at: number;
      burnVector: unknown;
      prograde: number;
      normal: number;
      radial: number;
    }[];
    start?: { cpu: string; file: string; args: (string | number)[] };
    planGroups?: number[];
  } = {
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
    atmosphereDepth: s.atmosphereDepth,
    status: STATUS[s.status],
    position: s.position,
    velocity: s.velocity,
    surfaceVelocity: s.surfaceVelocity,
  };
  if (s.craftResources) wire.craftResources = s.craftResources;
  if (s.thrust !== undefined) wire.thrust = s.thrust;
  if (s.dryMass !== undefined) wire.dryMass = s.dryMass;
  if (s.heightAboveGround !== undefined) wire.radar = s.heightAboveGround;
  if (s.wetMass !== undefined) wire.wetMass = s.wetMass;
  if (s.orbit) wire.orbit = s.orbit;
  /* Each of these is worked out by the prediction only when it is read, here. */
  const stageDeltaV = s.stageDeltaV;
  if (stageDeltaV) wire.stageDeltaV = stageDeltaV.flatMap((r) => [r.stage, r.vacuum, r.current, r.seaLevel, r.duration]);
  const parts = s.parts;
  if (parts) {
    wire.parts = parts.map(partShape);
    wire.partFigures = parts.flatMap(partFigures);
  }
  if (s.actionGroups) wire.actionGroups = [...s.actionGroups];
  if (s.target) {
    wire.target = {
      name: s.target.name,
      kind: s.target.kind,
      position: s.target.position,
      velocity: s.target.velocity,
    };
    if (s.target.orbit) wire.target.orbit = s.target.orbit;
  }
  if (s.nodes)
    wire.nodes = s.nodes.map((n) => ({
      id: n.id,
      at: n.at,
      burnVector: n.burnVector,
      prograde: n.prograde,
      normal: n.normal,
      radial: n.radial,
    }));
  return wire;
}

type WireState = ReturnType<typeof wireState>;

/** A script's command as the prediction's pilot command: what it holds, and the controls it leaves to the plan. */
function toPilot(c: WireCommand, ahead?: number): PilotCommand {
  const leaves: ("throttle" | "attitude")[] = [];
  if (!c.holdsThrottle) leaves.push("throttle");
  if (!c.holdsSteering) leaves.push("attitude");
  const s = c.steering;
  const command: PilotCommand & { steeringSet?: number } = {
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
  if (c.willStage) command.willStage = true;
  if (c.holdsSteering && c.steeringLocks !== undefined) command.steeringSet = c.steeringLocks;
  return command;
}

/** The file a kOS event names, as the player wrote it: without the drive kOS puts before it. */
const fileOf = (path: string) => path.replace(/^(\d+:)?\//, "");

/* What the mark of a script at a wait that never ends says between its file and its CPU. */
const NEVER_ENDS = " waits for nothing on ";

/** True for the mark of a script at a wait that never ends. */
export const neverEnds = (mark: PilotEvent): boolean => mark.kind === "note" && mark.text.includes(NEVER_ENDS);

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
      return { t: e.t, kind: "note", text: `${file} runs on ${e.cpu}`, source: file };
    case "idle":
      return { t: e.t, kind: "note", text: `${file} runs, holding nothing` };
    case "end":
      return { t: e.t, kind: "note", text: `${file} ends on ${e.cpu}` };
    /* A timed wait and its end say nothing on the Timeline, and give the CPUs tab what the script is doing. */
    case "sleeps":
      return { t: e.t, kind: "note", text: `${file} waits for time`, waits: "time", source: file };
    case "wakes":
      return { t: e.t, kind: "note", text: `${file} goes on`, source: file };
    /* At a wait that never ends, holding nothing or holding a control for good. */
    case "parked":
    case "keeps":
      return { t: e.t, kind: "note", text: `${file}${NEVER_ENDS}${e.cpu}`, source: file };
    case "conflict":
      return {
        t: e.t,
        kind: "note",
        text: `${e.cpu.split(",").join(" and ")} both hold the ${e.text}`,
      };
    case "error":
      /* A value the prediction does not carry stops it with nothing wrong in the script, so what it would do is not known. */
      return { t: e.t, kind: "error", text: stopText(e), ...(e.line > 0 ? { line: e.line } : {}), ...(e.gap ? { unknown: true as const } : {}) };
    case "waiting": {
      const on = waitedOn(e.text);
      return { t: e.t, kind: "note", text: stopText({ ...e, text: `waiting for ${spoken(on)}` }), waits: on, source: file };
    }
    case "waits": {
      const on = waitedOn(e.text);
      return {
        t: e.t,
        kind: "action",
        text: `${file} waits for ${spoken(on)}`,
        waits: on,
        source: file,
      };
    }
    /* An event of the script's that says nothing on the Timeline, and ends its wait. */
    case "resumes":
      return { t: e.t, kind: "note", text: `${file} goes on from ${spoken(waitedOn(e.text))}`, source: file };
    default:
      return undefined;
  }
}

/** The events after which a script does nothing more. */
const ENDS: ReadonlySet<string> = new Set(["end", "error", "waiting", "parked"]);

/** What a script waits on, from the simulation's word for it: "maneuver node", "target" or "action group 1". */
const waitedOn = (what: string) => {
  const group = groupOf(what);
  if (group !== undefined) return `action group ${group}`;
  return what === "node" ? "maneuver node" : "target";
};

/** {@link waitedOn} as it reads in a sentence. */
const spoken = (on: string) => (on.startsWith("action group") ? on : `a ${on}`);

/** The number of the action group the simulation names as "AG1", or `undefined` for anything else. */
function groupOf(what: string): number | undefined {
  const m = /^AG(\d+)$/.exec(what);
  return m ? Number(m[1]) : undefined;
}

/** Why a script stopped, with the file and line it stopped at. */
export const stopText = (e: WireEvent) =>
  e.line > 0
    ? `${fileOf(e.file)}, line ${e.line}: ${e.text}`
    : `${fileOf(e.file) || e.cpu}: ${e.text}`;

/**
 * What a kOS run begins with: the name tags of the CPUs on the craft in the
 * VAB or SPH, or null while they are not known.
 */
export interface KosPilotSettings {
  tags: readonly string[] | null;
  /** The content hash of each Archive file the CPUs carry, by path, null for one the Archive does not list. The run reads none of it; a change here makes the prediction fly again. */
  files: Readonly<Record<string, string | null>>;
}

/** What a boot step writes for a CPU with no name tag. */
export const NO_TAG = "No name tag";

/** Why a script step cannot run, in the words the kOS simulation stops a script with. */
export const noCpuText = (tag: string) => `No CPU with the name tag ${tag} on this craft`;

/** A file of a plan step, on a CPU, with the step's place in the plan. */
interface FileStep {
  id: string;
  index: number;
  cpu: string;
  file: string;
}

interface ScriptStep extends FileStep {
  args: (string | number)[];
}

/** The program a CPU runs. */
interface Program {
  file: string;
  /* The place in the plan of the step that started it, or -1 when no step is known to have. */
  from: number;
  /* The id of that step, when known. */
  step?: string;
  /* What it waits on that the plan could give, and since when. */
  waits?: { on: string; t: number };
  /* The wait on the pad only a stage or a launch can end, where it is at one, with the stage the craft was at. */
  stands?: { on: string; stage: number; e: WireEvent; said?: true };
  /* True once it can never end. */
  never?: true;
}

const keyOf = (cpu: string, file: string) => `${cpu}\n${file}`;

/** The CPUs a boot step names, each with the file it boots, from its `boots` input. */
function bootsOf(boots: PilotPlanStep["inputs"][string] | undefined): [cpu: string, file: string][] {
  if (typeof boots !== "string") return [];
  return (JSON.parse(boots) as [string, string][]).map(([cpu, file]) => [cpu, fileOf(file)]);
}

/**
 * One predicted run flown by the craft's own kOS scripts, decided by the
 * player's kOS in the game and reached through `link`. The run answers each
 * step at once from the command it holds, and has the scripts look over the
 * steps flown since at each review: where a script changed what it does, the
 * prediction goes back to that step and flies it again with the new command.
 *
 * A boot or script step is reached as its script starts, and holds nothing
 * after that. A "Wait for script" step holds the plan until its script ends,
 * and says the plan stalls on it once that script can no longer end.
 */
export class KosRun implements PilotRun {
  readonly covers = new Set<string>();
  readonly reached = new Map<string, number>();
  readonly events: PilotEvent[] = [];
  private gap: string | undefined;
  private ended = false;
  /* Set when nothing on the plan can run on the craft's CPUs, so the simulation in the game is never opened. */
  private readonly idle: boolean = false;

  private session: number | undefined;
  /* Names this run's open to the relay, so the simulation can be closed before the game has said which it is. */
  private readonly key = crypto.randomUUID();
  private opened = false;
  private closed = false;
  /* Set when the simulation takes packed reviews, with the last key state sent to it. */
  private packs = false;
  /* Set when the simulation takes the numbers of a packed review as columns. */
  private columns = false;
  /* The power of two the simulation asks numbers to be rounded to, when it takes them rounded. */
  private rounding: number | undefined;
  private lastKey: Record<string, unknown> | undefined;
  /* Set when the simulation reviews a held command that moves at a rate. */
  private rates = false;
  /* Set when the simulation takes a packed review whose first key state is whole. */
  private wholes = false;
  /* The command the scripts last answered and the run second they answered it for, with the rate it is flown on at from there. */
  private held: WireCommand = NONE;
  private heldAt = 0;
  private rate: WireRate | undefined;
  private window: WireState[] = [];
  /* The step of the window where a program start was sent, so a review that goes back before it sends it again. */
  private startAt: { index: number; id: string } | undefined;
  private replay = 0;
  private next: WireCommand | undefined;
  /* What a review found at the step the run goes back to, applied once the steps before it are flown again. */
  private pending: WireEvent[] = [];
  private ahead = AHEAD_FIRST;
  private running: string[] = [];

  private readonly boots: { id: string; index: number }[] = [];
  private readonly bootFiles = new Map<string, string>();
  private readonly booted = new Set<string>();
  private readonly scripts: ScriptStep[] = [];
  private readonly waits: FileStep[] = [];
  /* The plan's steps that give a script something it can wait for, by the simulation's word for it. */
  private readonly givers: { id: string; index: number; what: string }[] = [];
  /* The action groups the plan's steps fire, by number, sent to the simulation so a script waiting on one waits for its step. */
  private readonly planGroups: number[] = [];
  private readonly started = new Set<string>();
  /* The controls each script holds now, by file, so each of its events can say what it holds from there. */
  private readonly holding = new Map<string, Set<"throttle" | "attitude">>();
  private readonly programs = new Map<string, Program>();
  /* The files that have ended on a CPU and not been started on it again. */
  private readonly done = new Set<string>();
  /* The files left holding a control for good. */
  private readonly keeping = new Set<string>();
  /* The CPUs whose program stopped on an error and have not been given another. */
  private readonly failed = new Set<string>();
  /* The files that stopped on an error on a CPU and have not been started on it again. */
  private readonly errored = new Set<string>();
  /* Set once a script stops on an error while holding a control: nobody flies the craft from then. */
  private abandoned = false;
  /* The CPUs whose program never ends, so nothing else can be run on them. */
  private readonly taken = new Set<string>();
  /* The craft at the last look: the stage it is at while it stands on the pad with no engine lit, or undefined once it does not. */
  private standsAt: number | undefined;
  private readonly stagings: number[] = [];
  /* The step of this pilot's the plan was in at the last look, and when it came to the Wait it is at. */
  private at: string | undefined;
  private since: { id: string; t: number } | undefined;
  private readonly stalls = new Set<string>();

  constructor(
    plan: readonly PilotPlanStep[],
    private readonly link: PilotLink,
    tags: readonly string[] | null = null,
  ) {
    for (const [index, s] of plan.entries()) {
      const file = { id: s.id, index, cpu: String(s.inputs.cpu ?? ""), file: fileOf(String(s.inputs.file ?? "")) };
      if (s.kind === BOOT_FILE_STEP || s.kind === BOOT_FILES_STEP) {
        this.covers.add(s.id);
        this.boots.push({ id: s.id, index });
        for (const [cpu, boot] of bootsOf(s.inputs.boots)) this.bootFiles.set(cpu, boot);
      }
      if (s.kind === "target") this.givers.push({ id: s.id, index, what: "target" });
      if (s.kind === "burn") this.givers.push({ id: s.id, index, what: "node" });
      if (STAGING_STEPS.has(s.kind)) this.stagings.push(index);
      if (s.kind === ACTION_GROUP_STEP) {
        /* Read as core reads the step: a whole group number, 1 when it holds none. */
        const g = typeof s.inputs.group === "number" && Number.isFinite(s.inputs.group) ? s.inputs.group : 1;
        const group = Math.max(1, Math.round(g));
        if (!this.planGroups.includes(group)) this.planGroups.push(group);
        this.givers.push({ id: s.id, index, what: `AG${group}` });
      }
      if (s.kind === WAIT_SCRIPT_STEP) {
        this.covers.add(s.id);
        this.waits.push(file);
      }
      if (s.kind === SCRIPT_STEP) {
        this.covers.add(s.id);
        this.scripts.push({
          ...file,
          file: String(s.inputs.file ?? ""),
          args: String(s.inputs.args ?? "")
            .split(",")
            .map((a) => a.trim())
            .filter((a) => a !== "")
            .map((a) => (Number.isFinite(Number(a)) ? Number(a) : a)),
        });
      }
    }
    /*
     * With the craft's CPUs known and none to run a step on, nothing would
     * come of opening the simulation in the game but its traffic. Each step is
     * left unreached with its fault, so the plan's card says why it is not met.
     */
    if (tags === null || this.boots.length > 0 || this.waits.length > 0) return;
    const cpus = new Set(tags);
    if (this.scripts.some((s) => cpus.has(s.cpu))) return;
    this.idle = true;
    this.ended = true;
    /* A step whose CPU is not chosen yet names no CPU to be missing. */
    for (const s of this.scripts)
      if (s.cpu !== "") this.events.push({ t: 0, kind: "error", text: noCpuText(s.cpu), step: s.id });
  }

  /* Until the steps before a change are flown again, the run is as it was then. */
  private get settled(): boolean {
    return this.replay === 0 && !this.next;
  }

  /* A fault in a script stops that script as in the game, and the run flies on. */
  get error(): string | undefined {
    return undefined;
  }

  /* The same words as `notPredicted`, which an app that reads only this one ends the run on. */
  get cannotFollow(): string | undefined {
    return this.notPredicted;
  }

  /* Where a script read what the prediction does not carry: the run ends there, flown up to it, with what comes after not known. */
  get notPredicted(): string | undefined {
    return this.settled ? this.gap : undefined;
  }

  get finished(): boolean {
    return this.settled && this.ended && !this.abandoned;
  }

  /*
   * Stalled at a Wait for a script that can no longer end, or at a script step
   * whose CPU never ends what it runs. Between its own steps, stalled while a
   * script holds a control for good, which keeps the plan's pilot from a step
   * that needs it, and once nobody is to fly the craft. Stalled anywhere while
   * every script still running stands on the pad waiting for it to stage or leave.
   */
  get stalled(): boolean {
    if (!this.settled) return false;
    if (this.standing) return true;
    if (this.at === undefined) return this.abandoned || this.keeping.size > 0;
    if (this.stalls.has(this.at)) return true;
    return this.scripts.some((s) => s.id === this.at && this.started.has(s.id) && !this.reached.has(s.id) && this.taken.has(s.cpu));
  }

  /* Whether no script can do anything until the craft stages or leaves the pad: one at least waits for that, and any other still running can never act. */
  private get standing(): boolean {
    if (this.standsAt === undefined) return false;
    let waits = false;
    for (const cpu of this.running) {
      const program = this.programs.get(cpu);
      if (program?.never) continue;
      if (program?.stands?.stage !== this.standsAt) return false;
      waits = true;
    }
    return waits;
  }

  step(state: PilotState): PilotCommand | Promise<PilotCommand> {
    if (this.idle) return toPilot(NONE);
    this.standsAt = state.status === "prelaunch" && !(state.availableThrust > 0) ? state.stage : undefined;
    this.at = state.step;
    if (this.replay > 0) {
      this.replay--;
      return this.command(this.flown(state.t));
    }
    if (this.next) {
      const c = this.next;
      this.next = undefined;
      this.rate = this.rateTo(c, state.t);
      this.held = c;
      this.heldAt = state.t;
      this.take(this.pending, state.t);
      this.pending = [];
      this.arrive(state);
      return this.command(c, this.ahead);
    }
    this.arrive(state);
    /* A step whose CPU is not chosen yet runs nothing, and its step is left unreached. */
    const script = this.scripts.find(
      (s) => s.id === state.step && !this.started.has(s.id) && s.cpu !== "",
    );
    if (script) this.started.add(script.id);
    const wire = wireState(state);
    if (script)
      wire.start = { cpu: script.cpu, file: script.file, args: script.args };
    if (this.planGroups.length > 0) wire.planGroups = this.planGroups;
    if (this.session === undefined) return this.open(wire);
    if (script) this.startAt = { index: this.window.length, id: script.id };
    this.window.push(wire);
    return this.command(this.flown(state.t), this.ahead);
  }

  /* The part of the held command that carries over, as it is flown at the run second `t`. */
  private flown(t: number): WireCommand {
    return this.rate ? movedTo(this.held, this.rate, t) : carried(this.held);
  }

  /*
   * The rate the scripts' new answer `c`, for the run second `t`, shows the
   * command moving at since their last. A control is read as moving only
   * where the answer sits near the command flown at that look: one further
   * off is a step, and what the script did before a step says nothing of
   * what it does after. Nothing is read across an event that turns the run
   * or a change in what the scripts hold.
   */
  private rateTo(c: WireCommand, t: number): WireRate | undefined {
    const was = this.held;
    const dt = t - this.heldAt;
    if (!this.rates || !(dt > 0)) return undefined;
    if (this.pending.some((e) => TURNS.has(e.kind))) return undefined;
    if (c.stage || c.parachutes || c.actionGroups?.length) return undefined;
    if (c.holdsThrottle !== was.holdsThrottle || c.holdsSteering !== was.holdsSteering) return undefined;
    if ((c.willStage === true) !== (was.willStage === true)) return undefined;
    const flown = this.flown(t);
    const rate: WireRate = { from: t, throttle: 0, heading: 0, pitch: 0 };
    if (c.holdsThrottle && Math.abs(c.throttle - flown.throttle) <= STEADY_WITHIN * THROTTLE_TOLERANCE)
      rate.throttle = (c.throttle - was.throttle) / dt;
    const [to, from, at] = [c.steering, was.steering, flown.steering];
    if (c.holdsSteering && to?.kind === "heading" && from?.kind === "heading" && at?.kind === "heading") {
      const turn = turnOf(at.heading, to.heading);
      const within = STEADY_WITHIN * STEERING_DEGREES;
      if (Math.abs(turn) <= within && Math.abs(to.pitch - at.pitch) <= within) {
        /* The heading is counted from the one flown, which may have turned through north since the last answer. */
        rate.heading = (this.rate?.heading ?? 0) + turn / dt;
        rate.pitch = (to.pitch - from.pitch) / dt;
      }
    }
    return rate.throttle !== 0 || rate.heading !== 0 || rate.pitch !== 0 ? rate : undefined;
  }

  /*
   * What the craft is asked. Once nobody is to fly it, every control is kept
   * from the plan's pilot: what another script still holds stands, and the
   * rest is let alone with the throttle closed.
   */
  private command(c: WireCommand, ahead?: number): PilotCommand {
    const command = toPilot(c, ahead);
    if (!this.abandoned) return command;
    command.leaves = [];
    command.abandoned = true;
    delete command.willStage;
    return command;
  }

  /* The plan come to a Wait: reached at once where its script has already ended, or where no CPU and File are chosen yet for it to wait on. */
  private arrive(state: PilotState): void {
    /* Asked at every look, so it is looked for without a function to allocate. */
    let wait: FileStep | undefined;
    for (let i = 0; i < this.waits.length && !wait; i++)
      if (this.waits[i].id === state.step) wait = this.waits[i];
    if (!wait || this.reached.has(wait.id)) return;
    if (this.since?.id !== wait.id) this.since = { id: wait.id, t: state.t };
    if (wait.cpu === "" || wait.file === "" || this.done.has(keyOf(wait.cpu, wait.file))) {
      this.reached.set(wait.id, state.t);
      this.settleEnd();
    }
  }

  private async open(first: WireState): Promise<PilotCommand> {
    let opened: { session?: number; packs?: boolean; columns?: boolean; rounding?: number; rates?: boolean; wholes?: boolean; error?: string };
    try {
      this.opened = true;
      opened = (await this.link.send({ op: "open", key: this.key })) as typeof opened;
    } catch (e) {
      opened = { error: e instanceof Error ? e.message : String(e) };
    }
    if (opened.error || opened.session === undefined) {
      this.gap = opened.error ?? "kOS did not open a simulation";
      return toPilot(NONE);
    }
    this.session = opened.session;
    this.packs = opened.packs === true;
    this.columns = opened.columns === true;
    this.rounding = Number.isInteger(opened.rounding) ? opened.rounding : undefined;
    this.rates = opened.rates === true;
    this.wholes = opened.wholes === true;
    const answer = await this.ask([first]);
    this.take(answer.events, first.t);
    if (answer.command) this.held = answer.command;
    this.heldAt = first.t;
    return this.command(answer.command ?? carried(this.held), this.ahead);
  }

  private async ask(states: WireState[]): Promise<ReviewAnswer> {
    let sent: { states: unknown[] } & Record<string, unknown> = { states };
    if (this.packs) {
      /* A first key written against nothing is said to be whole, so the simulation need not read the keys it never stepped to. */
      const whole = this.wholes && this.lastKey === undefined;
      const { packed, last } = pack(states, this.lastKey, this.columns, this.rounding);
      this.lastKey = last;
      sent = whole ? { ...packed, whole } : { ...packed };
    }
    const answer = (await this.link.send({
      op: "review",
      session: this.session,
      ...sent,
      held: carried(this.held),
      ...(this.rate ? { rate: this.rate } : {}),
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
    /* The scripts stopped short of the last key sent, so the next review's first key is written whole. */
    if (this.wholes && answer.held < states.length) this.lastKey = undefined;
    if (answer.held < states.length && answer.command) {
      /* A program start the scripts never reached is sent again when the plan comes back to it. */
      if (startAt !== undefined && answer.held < startAt.index)
        this.started.delete(startAt.id);
      this.replay = answer.held;
      this.next = answer.command;
      this.pending = answer.events;
      /* A command that drifted is looked at again about as far on as it last held, and one a script turned from the start. */
      const drifted = !answer.events.some((e) => TURNS.has(e.kind));
      const lasted = states[answer.held].t - this.heldAt;
      this.ahead = drifted ? Math.min(AHEAD_MOST, Math.max(AHEAD_FIRST, AHEAD_GROWTH * lasted)) : AHEAD_FIRST;
      return { held: answer.held };
    }
    this.take(answer.events, states[states.length - 1].t);
    this.ahead = Math.min(AHEAD_MOST, this.ahead * AHEAD_GROWTH);
    return { held: states.length };
  }

  /* Applies what the scripts did up to the run second `now`, then says what the plan's steps have come to. */
  private take(events: readonly WireEvent[], now: number): void {
    for (const e of events) this.apply(e);
    this.sayStanding();
    this.judgeWait(now);
    this.settleEnd();
  }

  private apply(e: WireEvent): void {
    const file = fileOf(e.file);
    /* kOS releases a stopped program's locks after saying why it stopped, which is no sign of it running. */
    if (this.failed.has(e.cpu) && e.kind !== "start") return;
    if (e.kind === "start") {
      this.failed.delete(e.cpu);
      this.errored.delete(keyOf(e.cpu, file));
      const step = this.scripts.find((s) => this.started.has(s.id) && !this.reached.has(s.id) && s.cpu === e.cpu && fileOf(s.file) === file);
      if (step) this.reached.set(step.id, e.t);
      this.programs.set(e.cpu, { file, from: step?.index ?? -1, step: step?.id });
      this.done.delete(keyOf(e.cpu, file));
    }
    this.boot(e);
    const program = this.programs.get(e.cpu);
    /* An event from a file the program runs is the program's: it is what the CPU was given to run, and what a step names. */
    const source = program?.file ?? file;
    /* Read before the error's own mark, which lets go of everything the script held. */
    if (e.kind === "error" && !e.gap && this.holding.get(source)?.size) this.abandoned = true;
    const mark = markOf(e);
    if (mark) {
      const never = e.kind === "error" && !e.gap ? this.neverRan(e, file, program) : undefined;
      this.events.push(this.marked(e, never === undefined ? mark : { ...mark, step: never }, source, program));
    }
    if (e.kind === "error" && e.gap) {
      this.gap ??= stopText(e);
      return;
    }
    if (e.kind === "keeps") this.keeping.add(source);
    if (e.kind === "keeps" || e.kind === "parked" || e.kind === "waiting") this.taken.add(e.cpu);
    if (e.kind === "error") {
      this.failed.add(e.cpu);
      /* A start the CPU refused, or whose file would not compile, ran its step. */
      const step = this.scripts.find((s) => this.started.has(s.id) && !this.reached.has(s.id) && s.cpu === e.cpu && fileOf(s.file) === file);
      if (step) this.reached.set(step.id, e.t);
    }
    if (e.kind === "error") {
      this.programs.delete(e.cpu);
      this.fails(e, source);
      return;
    }
    if (e.kind === "end") {
      this.done.add(keyOf(e.cpu, source));
      this.programs.delete(e.cpu);
      const wait = this.waits.find((w) => w.id === this.since?.id);
      if (wait && this.since && !this.reached.has(wait.id) && this.done.has(keyOf(wait.cpu, wait.file)))
        this.reached.set(wait.id, Math.max(e.t, this.since.t));
      return;
    }
    if (!program) return;
    if (e.kind === "stands" && this.standsAt !== undefined)
      program.stands = { on: e.text === "stage" ? "staging" : "launch", stage: this.standsAt, e };
    if (e.kind === "waits") program.waits = { on: waitedOn(e.text), t: e.t };
    if (e.kind === "resumes") program.waits = undefined;
    if (e.kind === "waiting") program.waits = { on: waitedOn(e.text), t: e.t };
    if (e.kind === "keeps" || e.kind === "parked") program.waits = undefined;
    if (e.kind === "keeps" || e.kind === "parked" || e.kind === "waiting") program.never = true;
  }

  /* Says what each script that stands on the pad waits for, once, where no step of the plan after it stages the craft or flies it off. */
  private sayStanding(): void {
    if (!this.standing) return;
    for (const program of this.programs.values()) {
      const stands = program.stands;
      if (!stands || stands.said || this.stagings.some((i) => i > program.from)) continue;
      stands.said = true;
      this.events.push({
        t: stands.e.t,
        kind: "action",
        text: `${program.file} waits for ${stands.on}`,
        waits: stands.on,
        source: program.file,
        runner: stands.e.cpu,
        ...(program.step !== undefined ? { startedBy: program.step } : {}),
      });
    }
  }

  /*
   * The step whose file the error stopped before any of it ran: one the CPU
   * refused, one that would not compile, or one kOS's interpreter stopped on
   * a step after the start.
   */
  private neverRan(e: WireEvent, file: string, program: Program | undefined): string | undefined {
    const refused = this.scripts.find((s) => this.started.has(s.id) && !this.reached.has(s.id) && s.cpu === e.cpu && fileOf(s.file) === file);
    if (refused) return refused.id;
    return e.unrun || file === "" || file.startsWith("[") ? program?.step : undefined;
  }

  /* A script stopped on an error never ends, so each Wait the plan has for it stalls from here. */
  private fails(e: WireEvent, source: string): void {
    this.errored.add(keyOf(e.cpu, source));
    for (const wait of this.waits)
      if (wait.cpu === e.cpu && wait.file === source && !this.reached.has(wait.id)) this.stallAt(wait, e.t);
  }

  private stallAt(wait: FileStep, t: number, waits?: string): void {
    if (this.stalls.has(wait.id)) return;
    this.stalls.add(wait.id);
    this.events.push({
      t,
      kind: "note",
      text: `${wait.file}: stalls`,
      step: wait.id,
      stalls: true,
      source: wait.file,
      runner: wait.cpu,
      ...(waits ? { waits } : {}),
    });
  }

  /*
   * The boot step is reached once every CPU it names has been heard from: a
   * boot file is started with the simulation, and says nothing of its start
   * but the first thing it does.
   */
  private boot(e: WireEvent): void {
    const file = this.bootFiles.get(e.cpu);
    if (file === undefined || this.booted.has(e.cpu) || e.kind === "conflict") return;
    this.booted.add(e.cpu);
    const step = this.boots[0];
    if (!this.programs.has(e.cpu)) this.programs.set(e.cpu, { file, from: step?.index ?? -1, step: step?.id });
    if (this.booted.size < this.bootFiles.size) return;
    for (const b of this.boots) if (!this.reached.has(b.id)) this.reached.set(b.id, e.t);
  }

  /* A mark with whose it is and the step that started it, what its script holds from then on, and the step that gives what it waits for. */
  private marked(e: WireEvent, mark: PilotEvent, source: string, program: Program | undefined): PilotEvent {
    if (e.kind === "conflict") return mark;
    const whose = {
      ...mark,
      ...(mark.source !== undefined ? { source } : {}),
      runner: e.cpu,
      /* A parked script holds nothing from here and never goes on, which is not an end of what its step started. */
      ...(program?.step !== undefined && e.kind !== "parked" ? { startedBy: program.step } : {}),
    };
    const given = e.kind === "waits" ? this.giver(e.cpu, program, e.text) : undefined;
    return this.withHolds(e, source, given === undefined ? whose : { ...whose, givenBy: given });
  }

  /* The first step after the one that started the program that gives `what`, ahead of any Wait for that program, which nothing after it can release. */
  private giver(cpu: string, program: Program | undefined, what: string): string | undefined {
    if (!program) return undefined;
    const wait = this.waits.find((w) => w.index > program.from && w.cpu === cpu && w.file === program.file);
    return this.givers.find((g) => g.what === what && g.index > program.from && g.index < (wait?.index ?? Number.POSITIVE_INFINITY))?.id;
  }

  /*
   * The plan stalls on a Wait once nothing still to come before it can let its
   * script end: the script can never end, waits for something the plan is not
   * about to give, or was never started.
   */
  private judgeWait(now: number): void {
    const since = this.since;
    const wait = this.waits.find((w) => w.id === since?.id);
    if (!since || !wait || this.reached.has(wait.id) || this.errored.has(keyOf(wait.cpu, wait.file))) return;
    const found = this.programs.get(wait.cpu);
    const program = found?.file === wait.file ? found : undefined;
    const late = (t: number) => now - Math.max(t, since.t) > GIVEN_WITHIN;
    const stalled = program
      ? this.standing || program.never === true || (program.waits !== undefined && late(program.waits.t))
      : late(since.t);
    if (!stalled) {
      this.stalls.delete(wait.id);
      return;
    }
    this.stallAt(wait, now, program?.waits?.on ?? (this.standing ? program?.stands?.on : undefined));
  }

  private settleEnd(): void {
    this.ended = this.running.length === 0 && [...this.covers].every((id) => this.reached.has(id));
  }

  /* An event with what its script holds from then on, for the events that change it. */
  private withHolds(e: WireEvent, source: string, mark: PilotEvent): PilotEvent {
    if (!source) return mark;
    const control = e.text === "throttle" ? "throttle" : "attitude";
    const holds = this.holding.get(source) ?? new Set();
    if (e.kind === "lock") holds.add(control);
    else if (e.kind === "unlock") holds.delete(control);
    else if (ENDS.has(e.kind)) holds.clear();
    else if (e.kind !== "idle") return mark;
    this.holding.set(source, holds);
    const ends = ENDS.has(e.kind);
    return { ...mark, holds: [...holds], source, ...(ends ? { ends: true } : {}) };
  }

  snapshot(): PilotRun {
    return this;
  }

  /** Ends the simulation of this run in the game, one still being opened included. */
  close(): void {
    if (this.closed || !this.opened) return;
    this.closed = true;
    const close = { op: "close", key: this.key, ...(this.session === undefined ? {} : { session: this.session }) };
    /* Nothing is done with the answer, and after a cancel the link gives none. */
    this.link.send(close).catch(() => {});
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

/** What the plan says beside each kOS step of a prediction made in flight, where no script is predicted. */
export const NOT_IN_FLIGHT = "Not known: scripts are not predicted in flight yet";

const KOS_STEPS: ReadonlySet<string> = new Set([BOOT_FILE_STEP, BOOT_FILES_STEP, SCRIPT_STEP, WAIT_SCRIPT_STEP]);

/** The run of a plan flown in flight: covers nothing, and says on each kOS step why it is not known. */
function notInFlight(plan: readonly PilotPlanStep[]): PilotRun {
  const events: PilotEvent[] = plan
    .filter((s) => KOS_STEPS.has(s.kind))
    .map((s) => ({ t: 0, kind: "note", text: NOT_IN_FLIGHT, step: s.id, tone: "caution" }));
  return events.length === 0 ? IDLE : { ...IDLE, events };
}

/**
 * The craft's own kOS scripts as a pilot for predicted runs: its boot files
 * from the pad, and each "kOS script" step's file when the flight reaches it,
 * all on the player's own kOS in the game. It flies beside the plan's own
 * pilot, taking only the controls a script holds.
 */
export const kosPilot: Pilot = {
  id: "kos",
  alongside: true,
  begin(plan, _hand, flying, settings, link?: PilotLink): PilotRun {
    if (flying) return notInFlight(plan);
    if (!link) return IDLE;
    const tags = (settings as Partial<KosPilotSettings> | undefined)?.tags;
    const run = new KosRun(plan, link, Array.isArray(tags) ? tags : null);
    return run.covers.size > 0 ? run : IDLE;
  },
};
