import { getActiveTelemetryClient } from "@ksp-gonogo/sitrep-sdk";
import type { PlaneAnswer, PlaneRequest } from "./scanEnd.js";
import type { HeightAnswer, HeightRequest } from "./terrain.js";
import { CoverageGrid } from "./scanModel.js";

/** Seconds a read of a body's coverage waits for the mod's answer before the run is stopped. */
const ANSWER_SECONDS = 10;

/** The percentage each body's coverage last read for a prediction stood at, by `<body>|<type bit>`. */
const readAt = new Map<string, number>();

/** The coverage of a body by one scan type as the last prediction read it, in %, or `undefined` before one has. */
export const coverageRead = (body: string, bit: number): number | undefined =>
  readAt.get(`${body}|${bit}`);

/** Notes the percentage of a body's coverage by one scan type that a prediction read. */
export const rememberCoverage = (body: string, bit: number, percent: number): void => {
  readAt.set(`${body}|${bit}`, percent);
};

/** Forgets every reading, so a test starts with none. */
export const clearCoverageReads = (): void => readAt.clear();

/**
 * Reads the packed cells of a body's coverage by one scan type from the mod's
 * `scansat.mask.<body>.<bit>` Topic, which the mod publishes for any body a
 * client watches. Rejects when no stream is connected or no plane comes.
 */
function readPlane(body: string, bit: number): Promise<PlaneAnswer> {
  const client = getActiveTelemetryClient();
  if (!client) return Promise.reject(new Error("No game is connected"));
  return new Promise((resolve, reject) => {
    let stop: (() => void) | undefined;
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      stop?.();
      settle();
    };
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(new Error(`SCANsat has published no coverage of ${body}`)),
        ),
      ANSWER_SECONDS * 1000,
    );
    stop = client.subscribe(`scansat.mask.${body}.${bit}`, (payload) => {
      const plane = payload as { bits?: unknown } | null;
      if (typeof plane?.bits !== "string") return;
      const bits = plane.bits;
      finish(() => resolve({ bits }));
    });
  });
}

/** Reads a body's terrain heights from the mod's `scansat.height.<body>` Topic. Rejects when no stream is connected or no grid comes. */
function readHeights(body: string): Promise<HeightAnswer> {
  const client = getActiveTelemetryClient();
  if (!client) return Promise.reject(new Error("No game is connected"));
  return new Promise((resolve, reject) => {
    let stop: (() => void) | undefined;
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      stop?.();
      settle();
    };
    const timer = setTimeout(
      () => finish(() => reject(new Error(`SCANsat has published no terrain of ${body}`))),
      ANSWER_SECONDS * 1000,
    );
    stop = client.subscribe(`scansat.height.${body}`, (payload) => {
      const grid = payload as Partial<HeightAnswer> | null;
      if (typeof grid?.heights !== "string" || typeof grid.width !== "number" || typeof grid.height !== "number") return;
      const answer = { width: grid.width, height: grid.height, heights: grid.heights };
      finish(() => resolve(answer));
    });
  });
}

/**
 * Answers what a run of the scan step's end rule sends: a request for a body's
 * coverage by one scan type. Notes the percentage it read for the step's card.
 */
export async function relay(message: unknown): Promise<unknown> {
  const request = message as (Partial<PlaneRequest> & Partial<HeightRequest>) | null;
  if (request?.height) return readHeights(request.height.body);
  const plane = request?.plane;
  if (!plane) throw new Error("The scan rule sent a request this relay does not know");
  const answer = await readPlane(plane.body, plane.type);
  const decoded = atob(answer.bits);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  rememberCoverage(plane.body, plane.type, CoverageGrid.fromBits(bytes).percent());
  return answer;
}
