/*
 * A small flight and a stand-in for the game's kOS, for measuring what a
 * predicted run costs in reviews and how near it flies to its scripts. The
 * flight asks its run the way the prediction does: every tick, opening a
 * window on an answer that may be flown ahead, and going back to the window's
 * start when the review says the answer held for fewer ticks than were asked.
 * The stand-in reviews as the game does: it steps the script through the
 * states and stops at the first tick where the script turns or its command
 * leaves the held one by more than the tolerance.
 */
import type { PilotCommand, PilotLink, PilotRun, PilotState } from "@ksp-gonogo/sitrep-sdk";
import type { WireCommand, WireEvent, WireRate } from "../Planning/pilot/kosRun.js";

/** Seconds in one tick of the flight. */
export const TICK = 0.02;

type Vec = [number, number, number];

/** What a script reads of the craft at a tick. */
export interface Seen {
  t: number;
  altitude: number;
  surfaceSpeed: number;
  verticalSpeed: number;
}

/** A script: asked once for every tick in order, it answers its command and what it did at that tick. */
export type Script = (s: Seen) => { command: WireCommand; events: WireEvent[] };

/** The command of a script holding `throttle` and a heading and pitch. */
export const holding = (throttle: number, heading: number, pitch: number, stage = 0): WireCommand => ({
  throttle,
  holdsThrottle: true,
  holdsSteering: true,
  steering: { kind: "heading", frame: "orbit", heading, pitch },
  stage,
});

/** The command of a script holding nothing. */
export const RELEASED: WireCommand = { throttle: 0, holdsThrottle: false, holdsSteering: false, steering: null };

export const event = (t: number, kind: string, text = ""): WireEvent =>
  ({ t, kind, text, cpu: "flight", file: "1:/fly.ks", line: 1 }) as WireEvent;

const TURNS = new Set(["stage", "lock", "unlock", "start", "end", "idle", "waits", "waiting", "parked", "keeps", "error", "conflict"]);

/** The degrees from heading `from` to heading `to` the short way round. */
export const turnOf = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

function moved(c: WireCommand, rate: WireRate, t: number): WireCommand {
  const dt = t - rate.from;
  const s = c.steering;
  return {
    ...c,
    throttle: Math.min(1, Math.max(0, c.throttle + rate.throttle * dt)),
    steering:
      s?.kind === "heading"
        ? {
            ...s,
            heading: (((s.heading + rate.heading * dt) % 360) + 360) % 360,
            pitch: Math.min(90, Math.max(-90, s.pitch + rate.pitch * dt)),
          }
        : s,
  };
}

function departs(c: WireCommand, held: WireCommand, throttle: number, degrees: number): boolean {
  if (c.stage || c.parachutes || c.actionGroups?.length) return true;
  if (c.holdsThrottle !== held.holdsThrottle || c.holdsSteering !== held.holdsSteering) return true;
  if ((c.willStage === true) !== (held.willStage === true)) return true;
  if (c.holdsThrottle && Math.abs(c.throttle - held.throttle) > throttle) return true;
  if (!c.holdsSteering || !c.steering) return false;
  const [a, b] = [c.steering, held.steering];
  if (!b || a.kind !== b.kind || a.frame !== b.frame) return true;
  return Math.abs(turnOf(a.heading, b.heading)) > degrees || Math.abs(a.pitch - b.pitch) > degrees;
}

/** A stand-in for the game's kOS running `script`, which reviews a moving held command only when `rates` is set. */
export function answerer(script: Script, rates: boolean) {
  const count = { reviews: 0, wentBack: 0, ticks: 0, moving: 0 };
  let last = Number.NEGATIVE_INFINITY;
  const link: PilotLink = {
    async send(message) {
      const m = message as {
        op: string;
        states?: Seen[];
        held?: WireCommand;
        rate?: WireRate;
        throttleTolerance?: number;
        steeringDegrees?: number;
      };
      if (m.op === "open") return { session: 1, ...(rates ? { rates: true } : {}) };
      if (m.op !== "review" || !m.states || !m.held) return {};
      count.reviews++;
      if (m.rate && !rates) throw new Error("a rate was sent to a simulation that reads none");
      if (m.rate) count.moving++;
      const events: WireEvent[] = [];
      for (let i = 0; i < m.states.length; i++) {
        const s = m.states[i];
        if (!(s.t > last)) throw new Error(`tick ${s.t} was shown after ${last}`);
        last = s.t;
        count.ticks++;
        const did = script(s);
        events.push(...did.events);
        const flown = m.rate ? moved(m.held, m.rate, s.t) : m.held;
        if (
          did.events.some((e) => TURNS.has(e.kind)) ||
          departs(did.command, flown, m.throttleTolerance ?? 0.01, m.steeringDegrees ?? 0.5)
        ) {
          count.wentBack++;
          return { held: i, command: did.command, events, running: [] };
        }
      }
      return { held: m.states.length, command: null, events, running: [] };
    },
  };
  return { link, count };
}

interface Craft {
  t: number;
  position: Vec;
  velocity: Vec;
  mass: number;
  lit: boolean;
  flown: boolean;
}

const DRY = 4000;
const THRUST = 200_000;
const EXHAUST = 2800;
const GRAVITY = 9.81;

const craft = (): Craft => ({ t: 0, position: [0, 0, 0], velocity: [0, 0, 0], mass: 10_000, lit: false, flown: false });

const seen = (c: Craft): Seen => ({
  t: c.t,
  altitude: c.position[2],
  surfaceSpeed: Math.hypot(...c.velocity),
  verticalSpeed: c.velocity[2],
});

/** What the craft is flown on at a tick: a throttle, a heading and pitch in degrees, and whether it stages. */
export interface Flown {
  throttle: number;
  heading: number;
  pitch: number;
  stage: boolean;
}

function advance(c: Craft, f: Flown): void {
  if (f.stage) c.lit = true;
  const burning = c.lit && c.mass > DRY ? f.throttle : 0;
  const [h, p] = [(f.heading * Math.PI) / 180, (f.pitch * Math.PI) / 180];
  const thrust = (THRUST * burning) / c.mass;
  const speed = Math.hypot(...c.velocity);
  const drag = (0.5 * 1.2 * Math.exp(-c.position[2] / 5600) * speed * 1) / c.mass;
  const a: Vec = [
    thrust * Math.sin(h) * Math.cos(p) - drag * c.velocity[0],
    thrust * Math.cos(h) * Math.cos(p) - drag * c.velocity[1],
    thrust * Math.sin(p) - drag * c.velocity[2] - GRAVITY,
  ];
  if (!c.flown && a[2] <= 0) a[0] = a[1] = a[2] = 0;
  else c.flown = true;
  for (let i = 0; i < 3; i++) {
    c.velocity[i] += a[i] * TICK;
    c.position[i] += c.velocity[i] * TICK;
  }
  c.mass = Math.max(DRY, c.mass - ((THRUST * burning) / EXHAUST) * TICK);
  c.t = Math.round((c.t + TICK) / TICK) * TICK;
}

const landed = (c: Craft) => c.flown && c.position[2] <= 0;

/** A flight's path: the position and velocity at every tick, what a script reads of the craft there and what the craft was flown on, and where and when it came down, if it did. */
export interface Path {
  positions: Vec[];
  velocities: Vec[];
  seen: Seen[];
  flown: Flown[];
  landing?: { t: number; position: Vec };
}

const ofPilot = (c: PilotCommand): Flown => {
  const a = c.attitude as { kind?: string; heading?: number; pitch?: number } | undefined;
  return {
    throttle: c.throttle ?? 0,
    heading: a?.kind === "heading" ? (a.heading ?? 0) : 0,
    pitch: a?.kind === "heading" ? (a.pitch ?? 90) : 90,
    stage: (c.stage ?? 0) > 0,
  };
};

/** What a script's command flies the craft on. */
export const ofWire = (c: WireCommand): Flown => ({
  throttle: c.holdsThrottle ? c.throttle : 0,
  heading: c.holdsSteering && c.steering ? c.steering.heading : 0,
  pitch: c.holdsSteering && c.steering ? c.steering.pitch : 90,
  stage: (c.stage ?? 0) > 0,
});

/** The flight with its script asked at every tick and flown on exactly what it answers. */
export function reference(script: Script, seconds: number): Path {
  const c = craft();
  const path: Path = { positions: [], velocities: [], seen: [], flown: [] };
  while (c.t < seconds && !landed(c)) {
    path.positions.push([...c.position]);
    path.velocities.push([...c.velocity]);
    path.seen.push(seen(c));
    path.flown.push(ofWire(script(seen(c)).command));
    advance(c, path.flown[path.flown.length - 1]);
  }
  if (landed(c)) path.landing = { t: c.t, position: [...c.position] };
  return path;
}

/** The flight flown by `run`, asked and reviewed as the prediction does it. */
export async function fly(run: PilotRun, seconds: number, step: string): Promise<Path> {
  let c = craft();
  const path: Path = { positions: [], velocities: [], seen: [], flown: [] };
  let window: { saved: Craft; ticks: number; until: number; asks: number } | undefined;
  let ahead = 0;
  const rewound = async (): Promise<boolean> => {
    const open = window;
    window = undefined;
    if (!open || !run.review) return false;
    const { held } = await run.review();
    if (held >= open.asks) return false;
    c = open.saved;
    path.positions.length = path.velocities.length = path.seen.length = path.flown.length = open.ticks;
    ahead = 0;
    return true;
  };
  for (;;) {
    if (c.t >= seconds || landed(c)) {
      if (await rewound()) continue;
      break;
    }
    if (window && c.t >= window.until && (await rewound())) continue;
    if (!window && ahead > 0)
      window = {
        saved: { ...c, position: [...c.position], velocity: [...c.velocity] },
        ticks: path.positions.length,
        until: c.t + ahead,
        asks: 0,
      };
    const command = await run.step({ ...seen(c), step, status: "flying", stage: 1, stageResources: {} } as unknown as PilotState);
    if (window) window.asks++;
    ahead = run.review ? (command.ahead ?? 0) : 0;
    path.positions.push([...c.position]);
    path.velocities.push([...c.velocity]);
    path.seen.push(seen(c));
    path.flown.push(ofPilot(command));
    advance(c, path.flown[path.flown.length - 1]);
  }
  if (landed(c)) path.landing = { t: c.t, position: [...c.position] };
  return path;
}

/** The largest distance between two paths' positions and between their velocities at the same tick, and between where they came down. */
export function apart(a: Path, b: Path): { position: number; velocity: number; landing: number; landingSeconds: number } {
  const far = (x: Vec, y: Vec) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  let position = 0;
  let velocity = 0;
  for (let i = 0; i < Math.min(a.positions.length, b.positions.length); i++) {
    position = Math.max(position, far(a.positions[i], b.positions[i]));
    velocity = Math.max(velocity, far(a.velocities[i], b.velocities[i]));
  }
  const both = a.landing && b.landing;
  return {
    position,
    velocity,
    landing: both ? far(a.landing!.position, b.landing!.position) : (a.landing ?? b.landing) ? Number.POSITIVE_INFINITY : 0,
    landingSeconds: both ? Math.abs(a.landing!.t - b.landing!.t) : 0,
  };
}
