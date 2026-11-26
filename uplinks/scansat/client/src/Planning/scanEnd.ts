import type {
  PilotState,
  WaitEnd,
  WaitEndAnswer,
  WaitEndCoast,
  WaitEndContext,
} from "@ksp-gonogo/sitrep-sdk";
import {
  CoverageGrid,
  footprintAt,
  type ScannerFigures,
  surfaceScaleOf,
  lonCell,
  latCell,
  READOUT_CAP,
} from "./scanModel.js";
import { scanTypeOfKind } from "./scanTypes.js";
import { type HeightAnswer, type HeightRequest, TerrainGrid } from "./terrain.js";

type Vec3 = readonly [number, number, number];
type CoastPoints = Extract<WaitEndCoast, { kind: "path" }>["points"];

/** The place at run second `t` between the provider's points, by the cubic through their places and velocities. */
function placeOn(points: CoastPoints, t: number): Vec3 {
  let hi = points.findIndex((p) => p.t >= t);
  if (hi < 0) hi = points.length - 1;
  if (hi === 0) return points[0].position;
  const a = points[hi - 1];
  const b = points[hi];
  const h = b.t - a.t;
  const u = (t - a.t) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  const at = (i: 0 | 1 | 2) =>
    (2 * u3 - 3 * u2 + 1) * a.position[i] +
    (u3 - 2 * u2 + u) * h * a.velocity[i] +
    (-2 * u3 + 3 * u2) * b.position[i] +
    (u3 - u2) * h * b.velocity[i];
  return [at(0), at(1), at(2)];
}

/** The velocity at run second `t` between the provider's points, the slope of the cubic {@link placeOn} draws. */
function velocityOn(points: CoastPoints, t: number): Vec3 {
  let hi = points.findIndex((p) => p.t >= t);
  if (hi < 0) hi = points.length - 1;
  if (hi === 0) return points[0].velocity;
  const a = points[hi - 1];
  const b = points[hi];
  const h = b.t - a.t;
  const u = (t - a.t) / h;
  const u2 = u * u;
  const at = (i: 0 | 1 | 2) =>
    ((6 * u2 - 6 * u) * a.position[i]) / h +
    (3 * u2 - 4 * u + 1) * a.velocity[i] +
    ((-6 * u2 + 6 * u) * b.position[i]) / h +
    (3 * u2 - 2 * u) * b.velocity[i];
  return [at(0), at(1), at(2)];
}

const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A scanner of the craft as the page hands it to the worker. */
export interface ScannerRow extends ScannerFigures {
  /** The sum of the SCANsat type bits the scanner takes. */
  types: number;
}

/** A scanner of the craft with the id of the prediction's switch that turns it on and off. */
export interface ScanEndScanner extends ScannerRow {
  device: string;
}

/** What a run of the rule begins with: the craft's scanners. */
export interface ScanEndSettings {
  scanners: readonly ScanEndScanner[];
  /** True while SCANsat's daylight check is on. With it off a scanner that needs light takes data at night. */
  daylightCheck: boolean;
  /** The home body's radius in metres, which a body's footprint is widened against. */
  homeRadius: number;
}

/** What the page's relay answers to a request for a body's coverage of one type. */
export interface PlaneAnswer {
  /** Base64 of the packed bits, one a cell, most significant first. */
  bits: string;
}

/** What a run sends the page to read a body's current coverage of one scan type. */
export interface PlaneRequest {
  plane: { body: string; type: number };
}

/** Seconds the rule lets the craft coast between two asks, by how near the target is. */
const FAR = 60;
const NEAR = 15;
const CLOSE = 5;
/** Shares of the target, in %, under which the rule asks more often. */
const NEAR_BELOW = 2;
const CLOSE_BELOW = 0.5;
/** How far ahead a path is asked for, in seconds, so the stretches the run asks about can share it. */
const AHEAD = 3_600;
/** How near the path a craft must be, in metres and in m/s, for the path asked earlier to stand for its coast. */
const ON_PATH = 1;
const ON_PATH_SPEED = 0.1;

/** The most seconds between two samples along the path, and the least. */
const SAMPLE_MOST = 20;
const SAMPLE_LEAST = 0.25;
/** Degrees of longitude a sample may be from the last, as half a cell. */
const HALF_CELL = Math.PI / 360;
/** Percentages a note is made at on the way to the target. */
const MILESTONES = [25, 50, 75, 90];

const decode = (text: string): Uint8Array => {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

const planes = new WeakMap<object, Map<string, Promise<CoverageGrid>>>();

/** The body's coverage of the type as the save holds it, read once for each link and shared by every run that asks. */
export async function savedCoverage(
  link: NonNullable<Parameters<WaitEnd["begin"]>[3]>,
  body: string,
  type: number,
): Promise<CoverageGrid> {
  let cache = planes.get(link);
  if (!cache) {
    cache = new Map();
    planes.set(link, cache);
  }
  const key = `${body}|${type}`;
  let held = cache.get(key);
  if (!held) {
    const request: PlaneRequest = { plane: { body, type } };
    held = link
      .send(request)
      .then((answer) => CoverageGrid.fromBits(decode((answer as PlaneAnswer).bits)));
    cache.set(key, held);
  }
  return held;
}

const terrains = new WeakMap<object, Map<string, Promise<TerrainGrid>>>();

/** The body's terrain heights, read once for each link and shared by every run that asks. */
export async function savedTerrain(
  link: NonNullable<Parameters<WaitEnd["begin"]>[3]>,
  body: string,
): Promise<TerrainGrid> {
  let cache = terrains.get(link);
  if (!cache) {
    cache = new Map();
    terrains.set(link, cache);
  }
  let held = cache.get(body);
  if (!held) {
    const request: HeightRequest = { height: { body } };
    held = link
      .send(request)
      .then((answer) => TerrainGrid.fromAnswer(answer as HeightAnswer));
    cache.set(body, held);
  }
  return held;
}

/** The scanners whose device the craft has on at this state. One that is off, not known or not stated is left out. */
const switchedOn = <T extends ScanEndScanner>(scanners: readonly T[], s: PilotState): T[] =>
  scanners.filter((x) => s.devices?.some((d) => d.id === x.device && d.on === true));

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** How fast the craft turns about the body, in radians a second. */
const turnRate = (pos: Vec3, vel: Vec3) => {
  const r2 = dot(pos, pos);
  const cx = pos[1] * vel[2] - pos[2] * vel[1];
  const cy = pos[2] * vel[0] - pos[0] * vel[2];
  const cz = pos[0] * vel[1] - pos[1] * vel[0];
  return Math.sqrt(cx * cx + cy * cy + cz * cz) / r2;
};

/**
 * Ends a scan step when the body's coverage of the step's scan type reaches
 * the step's target, reckoned the way SCANsat accrues it: each scanner that
 * takes the type covers a box of one-degree cells around the point below the
 * craft while the craft is inside the scanner's heights (and in daylight, for
 * a scanner that needs it), the body turns under the path, and the readout is
 * the cosine-weighted share of uncovered cells. A scanner takes data only
 * while the prediction has its device on, never while it is off or not known,
 * and none does while the craft's `"no-scan"` effect holds.
 */
export const scanWaitEnd: WaitEnd = {
  begin(step, context, settings, link) {
    const type = scanTypeOfKind(step.kind);
    const asked = step.inputs.coverage;
    const target = typeof asked === "object" ? asked.magnitude : Number(asked);
    const body = typeof step.inputs.body === "string" ? step.inputs.body : "";
    const given = settings as ScanEndSettings | undefined;
    /* With the daylight check off no scanner needs light. */
    const scanners = (given?.scanners ?? [])
      .filter((x) => type !== undefined && (x.types & type.bit) !== 0)
      .map((x) => ({ ...x, requireLight: x.requireLight && given?.daylightCheck !== false }));
    let grid: CoverageGrid | undefined;
    let last: PilotState | undefined;
    let started = 0;
    let marked = 0;
    /* The cell and box each scanner last covered, so a sample that lands on the same ones is not worked again. */
    const lastBox = new Map<number, string>();

    /*
     * Covers what the scanners see along the path from `from` to run second `to`, noting each
     * milestone passed. Answers why it could not: `refused` in the provider's own words, or
     * `unknown` when a figure the coverage needs was not known along the way.
     */
    let terrain: TerrainGrid | undefined;
    /*
     * The run asks about a stretch of a few seconds at a time, and each path is a command to the
     * provider. One path asked an hour ahead serves every stretch that starts on it, until the
     * craft leaves it.
     */
    let ahead: CoastPoints | undefined;
    const coast = async (
      from: PilotState,
      to: number,
      ask: NonNullable<typeof context.coast>,
    ): Promise<WaitEndCoast> => {
      const end = ahead?.at(-1)?.t;
      if (ahead && end !== undefined && ahead[0].t <= from.t && end >= to) {
        const near =
          apart(placeOn(ahead, from.t), from.position) <= ON_PATH &&
          apart(velocityOn(ahead, from.t), from.velocity) <= ON_PATH_SPEED;
        if (near) return { kind: "path", points: ahead };
      }
      const until = Math.max(to, Math.min(from.t + AHEAD, context.horizon));
      let path = await ask(from, until);
      /* A provider that will not go as far as asked may still go as far as needed. */
      if (path.kind === "refused" && until > to) path = await ask(from, to);
      ahead = path.kind === "path" && path.points.length > 0 ? path.points : undefined;
      return path;
    };
    const scan = async (
      from: PilotState,
      active: typeof scanners,
      to: number,
      covered: CoverageGrid,
      notes: NonNullable<WaitEndAnswer["notes"]>[number][],
    ): Promise<{ refused?: string; unknown?: string } | undefined> => {
      if (!context.coast) return { refused: "No propagation provider can say where the craft goes" };
      const path = await coast(from, to, context.coast);
      if (path.kind === "refused") return { refused: path.refusal };
      const reached = path.points.at(-1)?.t ?? from.t;
      if (reached < to - 1e-6) return { refused: "The propagation provider's path ends before the scan does" };
      const figures = {
        soiRadius: context.soiRadius,
        surfaceScale: surfaceScaleOf(context.radius, given?.homeRadius ?? 0),
      };
      const h = Math.min(
        SAMPLE_MOST,
        Math.max(SAMPLE_LEAST, HALF_CELL / Math.max(turnRate(from.position, from.velocity), 1e-9)),
      );
      const start = Math.atan2(from.position[1], from.position[0]);
      const needsLight = active.some((x) => x.requireLight);
      for (let t = from.t; t < to; ) {
        t = Math.min(to, t + h);
        const pos = placeOn(path.points, t);
        const r = Math.hypot(pos[0], pos[1], pos[2]);
        const alt = Math.max(0, r - context.radius);
        const lat = (Math.asin(pos[2] / r) * 180) / Math.PI;
        const turned = ((Math.atan2(pos[1], pos[0]) - start) * 180) / Math.PI;
        const spin = context.rotationPeriod
          ? (360 * (t - from.t)) / context.rotationPeriod
          : 0;
        const lon = from.longitude + turned - spin;
        const row = latCell(lat);
        const column = lonCell(lon);
        const sun = needsLight ? context.sunDirection(t) : undefined;
        if (needsLight && sun === undefined) return { unknown: "The position of the star is not known" };
        const lit = sun !== undefined && dot(pos, sun) >= 0;
        scanners.forEach((scanner, i) => {
          if (!active.includes(scanner)) return;
          if (scanner.requireLight && !lit) return;
          /*
           * SCANsat scans the point under the craft at its height above the
           * terrain, and the points it interpolates to between two of its
           * passes at the height above the datum. Both cover cells, so a
           * scanner whose highest height lies between the two takes data
           * over rising ground.
           */
          const ground = terrain ? Math.max(0, terrain.heightAt(lat, lon)) : 0;
          const above = alt - ground;
          const boxes = [footprintAt(scanner, figures, alt, row)];
          if (ground > 0 && above >= 0)
            boxes.push(footprintAt(scanner, figures, above, row));
          const key = `${column}|${row}|${boxes.map((b) => (b ? `${b.down}.${b.up}.${b.west}.${b.east}` : "-")).join("|")}`;
          if (lastBox.get(i) === key) return;
          lastBox.set(i, key);
          for (const box of boxes) if (box) covered.mark(column, row, box);
        });
        const share = covered.percent();
        while (marked < MILESTONES.length && share >= MILESTONES[marked]) {
          const milestone = MILESTONES[marked];
          if (milestone > started && milestone < target)
            notes.push({
              t,
              text: `Scan reaches`,
              quantity: { magnitude: milestone, unit: "%" },
            });
          marked++;
        }
      }
      return undefined;
    };

    const ask = async (s: PilotState): Promise<WaitEndAnswer> => {
      if (!type) return { done: false, cannotEnd: "This is not a scan step" };
      if (Number.isNaN(target))
        return { done: false, cannotEnd: "The scan has no coverage to reach" };
      if (!given || !(given.homeRadius > 0))
        return { done: false, cannotEnd: "The home body's radius is not known", unknown: true };
      if (target > READOUT_CAP)
        return {
          done: false,
          cannotEnd:
            "The target is above what SCANsat shows until every cell is covered",
        };
      if (scanners.length === 0)
        return { done: false, cannotEnd: `No ${type.noun} scanner on this craft` };
      if (s.body !== body)
        return { done: false, cannotEnd: `The craft is about ${s.body}, not ${body}` };
      if (!Number.isFinite(s.apoapsis))
        return { done: false, cannotEnd: `The orbit of ${body} is not closed` };
      if (scanners.some((x) => x.requireLight) && context.sunDirection(s.t) === undefined)
        return { done: false, cannotEnd: "The position of the star is not known", unknown: true };
      const notes: NonNullable<WaitEndAnswer["notes"]>[number][] = [];
      if (!grid) {
        if (!link)
          return { done: false, cannotEnd: `No coverage of ${body} to start from`, unknown: true };
        try {
          grid = (await savedCoverage(link, body, type.bit)).clone();
        } catch (e) {
          return {
            done: false,
            cannotEnd:
              e instanceof Error ? e.message : `No coverage of ${body} to start from`,
            unknown: true,
          };
        }
        try {
          terrain = await savedTerrain(link, body);
        } catch {
          terrain = undefined;
          notes.push({
            t: s.t,
            text: "Terrain not known, scanner heights are taken from the datum",
          });
        }
        /*
         * An orbit that never comes inside any scanner's heights gains
         * nothing however long it is flown, so that is said now. Ground can
         * stand as high as the grid's highest point under the path.
         */
        const ground = terrain ? Math.max(0, terrain.highest()) : 0;
        const reaches = scanners.some(
          (x) =>
            s.apoapsis >=
              Math.max(0, Math.min(x.minAlt, context.soiRadius - 100_000)) &&
            s.periapsis - ground <= Math.min(x.maxAlt, context.soiRadius),
        );
        if (!reaches)
          return {
            done: false,
            cannotEnd: `The orbit of ${body} stays outside the heights of every ${type.noun} scanner`,
          };
        started = grid.percent();
        marked = MILESTONES.findIndex((m) => m > started);
        if (marked < 0) marked = MILESTONES.length;
        last = s;
      }
      /* What was switched off or out of power at the start of the stretch took nothing over it. */
      const active =
        last && !last.effects.includes("no-scan") ? switchedOn(scanners, last) : [];
      if (last && s.t > last.t && active.length > 0) {
        const stopped = await scan(last, active, s.t, grid, notes);
        if (stopped?.unknown !== undefined)
          return { done: false, cannotEnd: stopped.unknown, unknown: true, notes };
        const refused = stopped?.refused;
        if (refused !== undefined) {
          /* `refused` is the host's word that the provider would not give the path; one that does not know the field ends the run on `cannotEnd`. */
          const answer = { done: false, refused, cannotEnd: refused, unknown: true as const, notes };
          return answer;
        }
      }
      const off = s.effects.includes("no-scan");
      if (last && off !== last.effects.includes("no-scan"))
        notes.push({
          t: s.t,
          text: off ? "Scanners stop, no charge" : "Scanners restart",
        });
      last = s;
      /* With no coverage asked for the step ends at the first cell the save does not hold. */
      if (target <= 0)
        return grid.gained > 0
          ? { done: true, notes }
          : { done: false, holdFor: NEAR, notes };
      const share = grid.percent();
      if (share >= target - 1e-9) return { done: true, notes };
      const left = target - share;
      return {
        done: false,
        holdFor: left < CLOSE_BELOW ? CLOSE : left < NEAR_BELOW ? NEAR : FAR,
        notes,
      };
    };

    return { step: ask };
  },
};
